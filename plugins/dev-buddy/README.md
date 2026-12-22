# dev-buddy

GitHub issue 的開工與收尾工作流 plugin，搭配 fullstack-dev-kit 的 `workflow-core` 使用。

- **Skill** `issue-start`、`issue-finish`：只能由你輸入指令觸發。
	- `issue-start`：讀 issue、草擬驗收條件，與實作計畫一起確認一次；實作、寫測試，E2E 只在最後跑一次並在驗收點截圖；在 `.git/dev-buddy/` 記錄工作區指紋。
	- `issue-finish`：指紋沒變就沿用 issue-start 的測試結果與截圖；依風險等級審查，高風險派 1 個全新的 `workflow-core:code-reviewer`，中、低風險在主對話用 `workflow-core:code-review` 審查；commit message 依 `workflow-core:git-workflow` 格式；push 後開 PR，並把審查紀錄貼成 PR 的 Review。
	- 已啟用的 pre-push hook 會跑的檢查，不在 skill 內重跑。pre-push 已啟用時，開 PR 後不處理 GitHub Actions 的 CI 結果。
	- 目前目錄不是 git repo 時（多個 repo 並列的工作區），先選定 issue 所屬的子 repo。
	- `effort` 只作用在輸入指令的那一回合，Antigravity 會忽略這個欄位。
	- 兩個 skill 共用一段「省 token 原則」：合併工具呼叫、預設不派子代理（`issue-finish` 高風險改動的 reviewer 除外）、只讀需要的段落、過濾指令輸出、AI 不讀截圖、驗收表只出現一次。
	- 風險等級分為高、中、低，由 `issue-start` 依固定條件判斷並列在計畫中，你可以在確認計畫時修改。`issue-finish` 會依實際 diff 再判斷一次，只調高、不調低。判斷條件寫在兩個 skill 的「風險等級」，修改時兩邊要一致。
	- 工作區指紋排除 `.claude/`。E2E 截圖複製到 `.git/dev-buddy/issue-<編號>/`，Playwright 重跑時不會被清掉。
	- 支援在 git worktree 中執行，可以同時處理多個 issue。做法見「平行處理多個 issue」。
- **Hook**：
	- 開場注入兩條規則（繁體中文回答、改完說明）。
	- 語言防漂移（`hooks/language-guard.mjs`，只在 Claude Code 生效）：
		- 執行 Skill、Agent 與瀏覽器工具後，注入一句繁中提醒。同一對話 2 分鐘內最多注入 1 次。
		- `wrap_up` 的 recap、問題或按鈕文字不是中文時，擋下並要求重送。
		- 最後一則回覆以英文為主時，擋下 1 次並要求用繁中重寫。
		- 測試：`node --test plugins/dev-buddy/hooks/language-guard.test.mjs`。
	- 危險指令與機密的防護由 `workflow-core` 負責。

另附幾個零件範例：

- **Slash command** `/dev-buddy:explain <檔案>`：用白話解說指定檔案。
- **Subagent** `reviewer`：只能讀檔的審查員。需點名「dev-buddy reviewer」才使用，一般審查用 `workflow-core:code-reviewer`。
- **MCP server** `dev-tools`：提供 `uuid` 與 `taipei_time` 兩個工具。

需要 Node.js 18 以上，不需要安裝任何套件。安裝方式請看 repo 根目錄的 README。

## 平行處理多個 issue

一個資料夾同一時間只能在一個分支上。要同時處理多個 issue，必須讓每個 issue 使用一個 git worktree。

1. 為每個 issue 建立 worktree，擇一：
	- Claude 桌面 App：新 session 的資料夾選 repo 本身，並勾選 worktree。多個 repo 並列的上層資料夾不是 git repo，無法勾選。
	- 手動：在 repo 根目錄執行 `git worktree add ../<repo>-<編號> origin/main`，再到該資料夾開 session。
2. 在每個 worktree 執行 `/dev-buddy:issue-start <編號>`。

skill 偵測到 worktree 後，自動做以下調整：

- 開分支：不切到預設分支，改用 `git fetch` 加 `git switch -c <分支> origin/<預設分支>`。
- 環境準備：沒有 `node_modules` 時，計畫中列出安裝指令，確認後執行。
- Port 檢查：E2E 或 dev server 啟動前，檢查 port 是否被占用；被占用就改用空著的 port，避免測到其他 worktree 的程式碼。實際使用的 base URL 記在驗證紀錄的 `e2e-base-url`。

使用者必須自己處理：

- `.env`：skill 不讀也不建立 `.env`，請從主資料夾複製到每個 worktree。
- 後端共用資源：同一台機器的 docker container、資料庫與 migration 是共用的。禁止讓兩個 issue 同時修改同一個後端服務的 schema。
- 同時進行的數量：建議最多 3 個。每個 session 都會同時跑測試與 dev server，會占用 CPU 與 token 用量。
- 移除 worktree：PR 合併後執行 `git worktree remove <路徑>`。在 Windows 上，移除前必須先停掉該資料夾的 dev server 與 E2E，否則 `node_modules` 被鎖住，會刪不掉。

不處理：分支合併時的衝突。
