// 執行：node --test plugins/dev-buddy/hooks/language-guard.test.mjs

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkStop, checkWrapUp, handle, isMostlyNonChinese, lastReplyFromTranscript } from './language-guard.mjs';

const ENGLISH = 'I have finished the implementation and all tests pass. The share page now checks the permission gate before rendering, and the review found no further problems in the changed files. Next you can run the end to end tests yourself and then open the pull request when ready.';
const CHINESE_WITH_TERMS = '已修改 `src/pages/share.vue` 與 `useShareGate.ts`，分享頁在 render 前會先檢查權限。npx vitest related 跑了 12 個測試全部通過，E2E 的 ac1-share-page.png 截圖已存到 .git/dev-buddy/issue-12/。PR 尚未建立，等你自己測完再執行 issue-finish。';

test('純英文長段判定為漂移', () => {
	assert.equal(isMostlyNonChinese(ENGLISH, 40, 0.3), true);
});

test('中文夾檔名、指令與識別字不算漂移', () => {
	assert.equal(isMostlyNonChinese(CHINESE_WITH_TERMS, 40, 0.3), false);
});

test('短英文不到最低字數不擋', () => {
	assert.equal(isMostlyNonChinese('Done. All tests pass.', 40, 0.3), false);
});

test('程式碼區塊內的英文不計入', () => {
	const text = `已補上測試：\n\`\`\`ts\n${ENGLISH}\n\`\`\``;
	assert.equal(isMostlyNonChinese(text, 40, 0.3), false);
});

test('Stop：stop_hook_active 時一律放行', () => {
	assert.equal(checkStop({ stop_hook_active: true, last_assistant_message: ENGLISH }, () => []), null);
});

test('Stop：從 transcript 取最後一個 tool_use 之後的文字', () => {
	const lines = [
		{ type: 'user', message: { content: '幫我修 bug' } },
		{ type: 'assistant', message: { content: [{ type: 'text', text: '先讀檔。' }, { type: 'tool_use', name: 'Read' }] } },
		{ type: 'user', message: { content: [{ type: 'tool_result' }] } },
		{ type: 'assistant', message: { content: [{ type: 'text', text: ENGLISH }] } },
	].map((e) => JSON.stringify(e));
	assert.equal(lastReplyFromTranscript(lines), ENGLISH);
	assert.match(checkStop({ transcript_path: 'x' }, () => lines), /繁體中文/);
});

test('Stop：中文回覆放行', () => {
	assert.equal(checkStop({ last_assistant_message: CHINESE_WITH_TERMS }, () => []), null);
});

test('wrap_up：英文 recap 擋下', () => {
	assert.match(checkWrapUp({ recap: 'Added the language hook and tests. Nothing is committed yet.' }), /recap/);
});

test('wrap_up：英文回覆按鈕擋下，app action 的 label 不檢查', () => {
	assert.match(checkWrapUp({ recap: '已新增語言 hook 與測試，尚未 commit。', actions: [{ label: 'Yes, fix it' }] }), /按鈕/);
	assert.equal(checkWrapUp({ recap: '已新增語言 hook 與測試，尚未 commit。', actions: [{ action: 'commit', label: 'Commit' }, { label: '先不用' }] }), null);
});

test('PostToolUse：節流期間不注入', () => {
	assert.equal(handle({ hook_event_name: 'PostToolUse' }, { remind: () => false }), null);
	const out = handle({ hook_event_name: 'PostToolUse' }, { remind: () => true });
	assert.equal(out.hookSpecificOutput.hookEventName, 'PostToolUse');
});
