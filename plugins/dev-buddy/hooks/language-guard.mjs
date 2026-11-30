// @ 語言防漂移 hook：讓回覆在整輪中都維持繁體中文，且正常情況幾乎不花 token。
//
// 同一支腳本處理三種事件（依 stdin 的 hook_event_name 分流）：
//   PostToolUse：Skill、Agent、瀏覽器工具之後注入一句短提醒（同一對話 2 分鐘內最多一次）
//   PreToolUse ：檢查 wrap_up 的 recap、ask 與按鈕文字，不是中文就擋下要求重送
//   Stop       ：檢查最後一則回覆，明顯以英文為主就擋下一次要求重寫
// > 只有 Claude Code 適用；Antigravity 沒有 Stop 事件與 wrap_up 工具，所以沒有註冊。

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const REMINDER = '提醒：接下來的說明與回覆維持繁體中文。';
const REMINDER_INTERVAL_MS = 120_000;

// !! 門檻刻意偏保守：中文夾大量技術名詞時中文比例通常仍在 0.5 以上，只擋明顯以英文為主的內容
const STOP_MIN_UNITS = 40;
const STOP_MIN_RATIO = 0.3;
const WRAP_MIN_UNITS = 8;
const WRAP_MIN_RATIO = 0.3;

// - 純函式：中文比例判斷

// 去掉不該算進語言比例的內容：程式碼、網址、路徑、檔名與識別字。
export function stripNonProse(text) {
	return String(text ?? '')
		.replace(/```[\s\S]*?```/g, ' ')
		.replace(/`[^`\n]*`/g, ' ')
		.replace(/\]\([^)]*\)/g, ']')
		.replace(/https?:\/\/\S+/g, ' ')
		.replace(/[A-Za-z]:\\\S*/g, ' ')
		// > 含 / . _ - : # 的連續英數字，例如 src/a.ts、snake_case、issue-start、ccd:run、#12
		.replace(/[\w$@#]*[\\/._:#-][\w$@#\\/._:#-]*/g, (m) => (/[A-Za-z]/.test(m) && /[\\/._:#-]\w/.test(m) ? ' ' : m))
		// > camelCase 與 PascalCase 識別字
		.replace(/\b[a-z]+[A-Z]\w*\b|\b[A-Z][a-z]+[A-Z]\w*\b/g, ' ');
}

// 計算中文字數與英文單字數。英文單字以 2 個字母以上計算。
export function countUnits(text) {
	const prose = stripNonProse(text);
	const cjk = (prose.match(/[㐀-鿿豈-﫿]/g) ?? []).length;
	const words = (prose.match(/[A-Za-z]{2,}/g) ?? []).length;
	return { cjk, words };
}

// 內容量夠多、且中文比例低於門檻時回傳 true。
export function isMostlyNonChinese(text, minUnits, minRatio) {
	const { cjk, words } = countUnits(text);
	const total = cjk + words;
	if (total < minUnits) return false;
	return cjk / total < minRatio;
}

// - 純函式：各事件的判斷

// wrap_up：recap 與 ask 合併判斷比例；回覆按鈕（沒有 action 的）只要有英文單字又沒有中文就算漂移。
export function checkWrapUp(toolInput) {
	const input = toolInput ?? {};
	const prose = [input.recap, input.ask].filter(Boolean).join('\n');
	if (isMostlyNonChinese(prose, WRAP_MIN_UNITS, WRAP_MIN_RATIO)) {
		return 'wrap_up 的 recap／ask 不是繁體中文，請改用繁體中文重送（識別字與指令可保留原文）。';
	}
	const labels = (Array.isArray(input.actions) ? input.actions : [])
		.filter((a) => a && !a.action && a.label)
		.map((a) => String(a.label));
	const bad = labels.filter((label) => {
		const { cjk, words } = countUnits(label);
		return cjk === 0 && words > 0;
	});
	if (bad.length) {
		return `wrap_up 的按鈕文字不是繁體中文（${bad.join('、')}），請改用繁體中文重送。`;
	}
	return null;
}

// 從 transcript 的各行取出最後一則回覆：最後一個 tool_use 之後、同一輪的 assistant 文字。
export function lastReplyFromTranscript(lines) {
	const texts = [];
	for (let i = lines.length - 1; i >= 0; i--) {
		let entry;
		try {
			entry = JSON.parse(lines[i]);
		} catch {
			continue;
		}
		if (entry.isSidechain) continue;
		if (entry.type === 'user') break;
		if (entry.type !== 'assistant') continue;
		const content = entry.message?.content;
		if (typeof content === 'string') {
			texts.unshift(content);
			continue;
		}
		if (!Array.isArray(content)) continue;
		if (content.some((b) => b?.type === 'tool_use')) {
			// > 同一行可能先有文字再接 tool_use，只取 tool_use 之後的文字
			const after = content.slice(content.map((b) => b?.type).lastIndexOf('tool_use') + 1);
			texts.unshift(...after.filter((b) => b?.type === 'text').map((b) => b.text));
			break;
		}
		texts.unshift(...content.filter((b) => b?.type === 'text').map((b) => b.text));
	}
	return texts.join('\n');
}

export function checkStop(input, readLines) {
	// !! stop_hook_active 為 true 代表這次已經是被擋下後的重寫，必須放行，避免無限迴圈
	if (input?.stop_hook_active) return null;
	let reply = typeof input?.last_assistant_message === 'string' ? input.last_assistant_message : '';
	if (!reply && input?.transcript_path) reply = lastReplyFromTranscript(readLines(input.transcript_path));
	if (!isMostlyNonChinese(reply, STOP_MIN_UNITS, STOP_MIN_RATIO)) return null;
	return '剛才的回覆主要是英文。請用繁體中文重寫同樣的內容，保持精簡，不要加新內容；識別字、指令與檔名維持原文。';
}

// - 提醒的節流：同一對話 2 分鐘內最多注入一次，避免瀏覽器連續操作時重複累積

function shouldRemind(sessionId, now = Date.now()) {
	const safeId = String(sessionId ?? 'unknown').replace(/[^\w-]/g, '_');
	const file = join(tmpdir(), `dev-buddy-lang-${safeId}.txt`);
	try {
		const last = existsSync(file) ? Number(readFileSync(file, 'utf8')) : 0;
		if (now - last < REMINDER_INTERVAL_MS) return false;
		writeFileSync(file, String(now));
	} catch {
		// 狀態檔寫不進去時照樣提醒，只是少了節流
	}
	return true;
}

// - 主程式

function readTranscriptLines(path) {
	try {
		return readFileSync(path, 'utf8').trim().split('\n');
	} catch {
		return [];
	}
}

export function handle(input, { readLines = readTranscriptLines, remind = shouldRemind } = {}) {
	const event = input?.hook_event_name;
	if (event === 'PostToolUse') {
		if (!remind(input.session_id)) return null;
		return { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: REMINDER } };
	}
	if (event === 'PreToolUse' && input.tool_name === 'mcp__ccd_turn__wrap_up') {
		const reason = checkWrapUp(input.tool_input);
		if (!reason) return null;
		return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } };
	}
	if (event === 'Stop') {
		const reason = checkStop(input, readLines);
		return reason ? { decision: 'block', reason } : null;
	}
	return null;
}

async function main() {
	let output = null;
	try {
		const chunks = [];
		for await (const chunk of process.stdin) chunks.push(chunk);
		const raw = Buffer.concat(chunks).toString('utf8').trim();
		output = handle(raw ? JSON.parse(raw) : {});
	} catch {
		// > hook 自己出錯時一律放行，不影響正常工作
	}
	if (output) process.stdout.write(JSON.stringify(output));
	process.exit(0);
}

// 只有直接執行時才跑 main；被測試 import 時不會跑
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	main();
}
