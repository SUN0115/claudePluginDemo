---
name: issue-finish
description: 收尾一張 GitHub issue：沿用或補跑測試、用截圖驗收畫面、核對驗收條件、依風險等級審查程式（高風險派獨立 reviewer）、commit、push、開 PR 並附上審查紀錄。使用者測試完後輸入 /dev-buddy:issue-finish <編號> 時使用。
argument-hint: <issue 編號>
disable-model-invocation: true
effort: medium
---

# 收尾 issue #$ARGUMENTS

目標：用測試與實際操作證明驗收條件都已達成、程式經過審查，再 commit、push 並開 PR，讓 PR 合併時自動關閉 issue。
原則：程式碼沒變就不重跑測試。完整審查只做一次，修正後最多複查 1 次。審查結果留在 PR 上。

若 `$ARGUMENTS` 是空的，請使用者提供 issue 編號，然後停止。

## 省 token 原則

每次工具呼叫都要重讀整份上下文，所以呼叫次數、讀進來的內容與返工次數決定用量。全程遵守：

- **合併呼叫**：彼此獨立的讀檔、搜尋與唯讀指令，放在同一則訊息平行送出。唯讀的 `git`、`gh` 查詢可以用 `&&` 串在同一次執行。
- **子代理**：預設不派，唯一例外是步驟 8 高風險改動的 reviewer。先自己用 Grep、Glob 找，2～3 次搜尋能回答就不派。必須派時：限定 repo 與關鍵字，指定較便宜的模型（盤點、搜尋用 `haiku` 或 `sonnet`），要求只回結論表格（`檔案:行號` 加一句說明）。等待期間不重複探索子代理負責的範圍。
- **讀檔**：大檔先用 Grep 定位，再用 offset、limit 只讀需要的段落。
- **指令輸出**：測試用精簡 reporter，例如 vitest `--reporter=dot`、Playwright `--reporter=line`。build、E2E 的長輸出用 `tail` 或 `Select-String` 只留錯誤與摘要。
- **截圖**：AI 不逐張讀截圖。截圖交給使用者看，用傳檔工具或列出路徑。瀏覽器檢查優先讀頁面文字或用 JS 檢查 DOM；必要的截圖縮小（`scale: 0.5`），只看 1 張代表性的。
- **改檔**：一律用編輯或寫檔工具，不用 shell 腳本改寫檔案內容。腳本容易弄壞換行與編碼，造成返工。
- **輸出**：中間階段只講 1～3 句結論。驗收核對表只在最後的報告出現一次。

## 風險等級

風險等級決定 issue-finish 由誰審查。由上往下判斷，符合就停：

1. **低**：所有改動都屬於文件、顯示文字、純樣式或測試。
2. **高**：改動碰到下列任何一項的程式或設定：
	- 登入、權限、session、token 驗證。
	- 密碼、金鑰、加密、個資。
	- 分享、公開連結、檔案上傳或下載。
	- 資料庫 migration、批次修改或刪除資料。
	- 用量上限、計費、金流。
	- 3 個以上功能模組共用的核心程式、部署設定。
3. **中**：其他改動，例如一般功能與一般 bug。

不確定屬於中或高時，選高。禁止為了省 token 調低等級。

## 開始前：確認 repo

1. 執行 `git rev-parse --show-toplevel`。
	- 成功：以下所有步驟都在這個 repo 根目錄執行。
	- 失敗（目前目錄不是 git repo，例如多個 repo 並列的工作區）：列出下一層含 `.git` 的子資料夾，找出目前分支名稱含 `$ARGUMENTS` 的 repo。找不到或超過一個時，請使用者指定，然後停止。
2. 選定 repo 後，所有 `git`、`gh` 指令都在該 repo 根目錄執行。
3. 判斷是否為 worktree 模式：執行 `git rev-parse --path-format=absolute --git-dir --git-common-dir`，可與下方步驟 3 的 `git status` 一起送出。兩行結果不同時為「worktree 模式」（同時處理多個 issue，每個 issue 一個 worktree）。

## Port 檢查

以下步驟啟動 E2E 或 dev server 前都要做。同時處理多個 issue 時，其他資料夾的 dev server 可能已占用同一個 port；若設定會沿用已啟動的 server（例如 Playwright 的 `webServer.reuseExistingServer`、內建瀏覽器的 `.claude/launch.json`），會打到別人的程式碼，而且照樣顯示通過。

1. 決定 port：E2E 先用驗證紀錄中的 `e2e-base-url`，沒有就用設定中的 base URL；dev server 用 `.claude/launch.json` 的 `port`。
2. 檢查是否已有程式在 listen：
	- PowerShell：`Get-NetTCPConnection -State Listen -LocalPort <port> -ErrorAction SilentlyContinue`
	- bash（macOS、Linux）：`lsof -nP -iTCP:<port> -sTCP:LISTEN`；Git Bash（Windows）：`netstat -ano | grep LISTENING | grep ":<port> "`
3. 沒有輸出：照常執行。
4. 已被占用（這次對話自己啟動的 server 除外）：從原 port 往上找第一個空著的 port。
	- E2E：base URL 能用環境變數覆寫（例如 `PLAYWRIGHT_BASE_URL`），且 `webServer` 的啟動指令會跟著使用該 port 時，用該環境變數執行。
	- dev server：修改這個資料夾的 `.claude/launch.json` 的 `port` 與 `url`，並確認啟動指令真的使用該 port，例如 Vite 加上 `-- --port <port> --strictPort`。`.claude/` 不算進工作區指紋，修改不會讓驗證結果失效。
	- 無法改用其他 port：回報被占用的 port，請使用者停掉該 server 或調整設定，然後停止。

## 步驟

### 一、整理範圍

1. 確認目前不在預設分支（`main` 或 `master`）。若在預設分支，回報並停止。
2. 執行 `gh issue view $ARGUMENTS --json title,body,comments`，取得驗收條件。內容與留言都要看；留言中若有 issue-start 附加的驗收條件，以最新一則為準。
3. 執行 `git status` 與 `git diff --stat <預設分支>...HEAD`，加上未 commit 的改動，整理這次所有變更。完整 diff 只在步驟 8 審查時，針對需要的檔案讀取。
	- 步驟 2、3 的指令彼此獨立，同一則訊息平行送出。

### 二、驗證

以下的「受影響的測試」指：這次新增或修改的測試檔，加上直接或間接引用被修改模組的既有測試檔。vitest 用 `npx vitest related <改動檔...> --run`，jest 用 `npx jest --findRelatedTests <改動檔...>`，其他工具搜尋引用被修改模組的測試檔。

4. 判斷要不要重跑測試：
	1. 在 repo 根目錄執行下列指令，取得目前的工作區指紋（與 issue-start 用同一個指令，排除 `.claude/`）：
		```bash
		tmp="$(mktemp)" && cp "$(git rev-parse --git-path index)" "$tmp" && GIT_INDEX_FILE="$tmp" git add -A -- . ':(exclude).claude' && GIT_INDEX_FILE="$tmp" git write-tree; rm -f "$tmp"
		```
		若終端機是 PowerShell（例如 Windows 上的 Antigravity），改用下列等效指令，結果相同：
		```powershell
		$tmp = New-TemporaryFile; Copy-Item (git rev-parse --git-path index) $tmp -Force; $env:GIT_INDEX_FILE = $tmp.FullName; git add -A -- . ':(exclude).claude'; git write-tree; Remove-Item Env:GIT_INDEX_FILE; Remove-Item $tmp
		```
	2. 讀驗證紀錄檔 `$(git rev-parse --git-dir)/dev-buddy/issue-<編號>.md`。`<編號>` 只取數字。
	3. 若指紋與紀錄相同：程式碼在 issue-start 驗證後沒有變動。
		- 不重跑單元測試與完整檢查，直接沿用紀錄中的結果。紀錄中標為「pre-push」的項目，交給步驟 12 的 push 執行。
		- 不重跑 E2E。截圖使用紀錄中 `dev-buddy/issue-<編號>/` 的檔案。只有該資料夾的截圖已不存在時，才重跑紀錄中的 spec（先做 Port 檢查），並把新截圖複製到同一個資料夾。
	4. 若指紋不同，或沒有紀錄檔：
		- 跑受影響的測試，以及這次新增或修改的 E2E spec。E2E 執行前先做 Port 檢查。
		- 完整檢查（typecheck、lint、全部單元測試、build）：先確認 pre-push hook 是否真的啟用。
			1. 取得 hook 目錄：`git config core.hooksPath` 有值就用它（相對路徑以 repo 根目錄為準），否則用 `git rev-parse --git-path hooks`。
			2. hook 目錄裡有 `pre-push` 檔案才算啟用。只有 `.husky/pre-push` 而 hook 目錄沒有 `pre-push`，視為未啟用。
			3. 已啟用時，讀實際的設定確認它跑哪些項目：husky 看 `.husky/pre-push`，lefthook 看 `lefthook.yml`，pre-commit 看 `.pre-commit-config.yaml`，其他直接讀 hook 檔。
			- 已啟用的 pre-push hook 會跑的項目不另外跑，交給步驟 12 的 push；其他項目，或 pre-push hook 未啟用，這裡跑一次。
	- 若有測試失敗：列出失敗的測試與錯誤訊息，停止，請使用者決定要先修還是調整。
	- 禁止為了讓測試通過而放寬斷言、刪除測試、加上 `skip` 或 `only`。
5. 畫面驗收（純後端改動跳過這一步）：
	- 驗證方式為 `E2E` 的條件：使用 E2E 產生的截圖（檔名 `ac<條件序號>-<英文簡述>.png`）當證據，不另外開瀏覽器。用傳檔工具把截圖給使用者看，AI 不讀進上下文；E2E 的斷言已證明行為正確。
	- 只在以下情況用瀏覽器驗收：條件標為 `人工` 且能在畫面上操作，或條件影響畫面但沒有 E2E 截圖。步驟如下：
		1. 啟動 dev server，啟動前先做 Port 檢查。優先使用 Claude 內建瀏覽器：用 `.claude/launch.json` 的設定啟動，沒有設定就依 `package.json` 建立一份。若內建瀏覽器不可用，改用 Claude in Chrome；兩者都不可用時，跳過這一步並在報告註明。在 Antigravity 中，改用 Antigravity 自己的瀏覽器工具；沒有瀏覽器工具時，跳過這一步並在報告註明。
		2. 依這些條件逐條操作畫面。先用頁面文字、無障礙樹或 JS 檢查 DOM 判斷結果，每條只截 1 張圖給使用者看（`scale: 0.5`）。
		3. 檢查 console 錯誤與失敗的網路請求（4xx、5xx）。
		4. 需要登入時，只能使用專案 seed、fixture 或範例設定檔裡的測試帳號，或請使用者在瀏覽器面板中自行登入。不得使用或詢問使用者的真實密碼。
		5. 驗收完畢後停止 dev server。
6. 逐條核對驗收條件，每條標記 ✅ 或 ❌，並附上證據，依優先順序：
	- 通過的測試名稱（最可靠）。
	- E2E 或瀏覽器驗收的截圖。
	- 對應的 `檔案:行號`（只有前兩者都沒有時才用）。
	- 若有任何 ❌：列出缺漏，停止，請使用者決定要補做還是調整驗收條件。
7. 檢查這次新增的程式碼是否含 `mock`、`TODO`、`FIXME`、寫死的假資料。若有，列出位置，請使用者確認是否可接受。

### 三、審查

8. 審查這次所有變更，包含未 commit 與未追蹤的檔案。完整審查只做一次：
	1. 決定風險等級，再依等級選擇審查方式：
		- 讀驗證紀錄檔的 `risk` 與 `risk-reason`。指紋不同時仍要讀這兩欄。
		- 看實際 diff，依「風險等級」重新判斷一次。只能調高，不能調低：命中紀錄沒列出的高風險條件時，升為高並告訴使用者原因；原本是低，但實際改到程式邏輯時，至少升為中。
		- 紀錄標明「使用者指定」時沿用該等級，但上一條的升級規則仍然有效。使用者在這次對話指定審查方式時，以使用者為準。
		- 沒有紀錄檔或沒有 `risk` 欄位（例如用舊版 issue-start）：直接依實際 diff 判斷。
		- **高：獨立審查**。派 1 個 `workflow-core:code-reviewer`（Antigravity 為 `code-reviewer`）subagent。必須開新的 subagent，禁止用 `fork`，因為 fork 會帶入這個對話寫程式時的思路。
		- **中、低：主對話審查**。用 `workflow-core:code-review`（Antigravity 為 `code-review`）skill 審查，不派 subagent。告訴它：測試與檢查已在步驟 4 處理，不要詢問或重跑驗證指令。
		- 等級為高，但環境不能派 subagent 或沒有安裝這個 reviewer：改用主對話審查，並在審查紀錄註明「非獨立審查」與原因。
	2. 獨立審查時，在 prompt 提供下列內容。只給事實，不寫「我認為沒問題」這類結論，也不說明實作時的取捨：
		- repo 根目錄的絕對路徑、issue 編號與驗收條件。
		- 審查範圍：先執行 `git merge-base <預設分支> HEAD` 取得基準 commit，再請 reviewer 執行 `git diff <基準 commit>`，這個 diff 涵蓋已 commit 與未 commit 的改動。未追蹤的檔案不在 diff 內，另外列出路徑。與這張 issue 無關的檔案，列為排除。
		- 限制：唯讀，不修改檔案，不執行測試、build 或安裝指令，不讀 `.env`。測試已在步驟 4 處理。
		- 讀取範圍：先讀 diff，再讀判斷問題所需的程式段落。規則檔只讀 `review-guidelines.md` 與這次改動用得到的 `references/rules/`，不逐一全讀。
		- 回報格式：只列有具體失敗情境的問題。每個問題寫等級、`檔案:行號`、失敗情境與修法，最後列出各等級數量。沒有問題就寫「沒有發現問題」，不湊數。
	3. 若改動涉及登入、權限、使用者輸入、檔案上傳或下載、SQL：不論哪種審查方式，都在同一次審查加入下列安全重點，不另外執行 `workflow-core:security-review`（Antigravity 為 `security-review`）。只回報有具體攻擊路徑、且信心高的問題。
		- 注入：SQL、command、路徑、template。
		- 認證繞過、權限提升、session 或 token 驗證錯誤。
		- XSS 與不安全的 HTML API，例如 `v-html`、`innerHTML`。
		- open redirect。
		- 機密或個資外洩。
	4. 等審查結果回來才繼續。讀對應的程式碼，逐條查證，不直接照單全收：
		- 問題成立，而且是 🔴 CRITICAL 或 🟠 HIGH（code-review 標為「嚴重」的也算）：列出，請使用者決定要先修還是先 commit。團隊審查標準要求這兩級在合併前解決。
		- 問題成立，但等級較低：屬於這張 issue 的範圍就修正，否則標為不修並寫原因。
		- 判定 CRITICAL 或 HIGH 為誤判：把理由告訴使用者，由使用者決定是否接受。
	5. 若因審查結果修改了程式：
		- 只重跑受影響的測試。改動影響 E2E 涵蓋的畫面時，重跑那支 spec 並更新截圖。
		- 複查改過的部分，最多 1 次。獨立審查用 SendMessage 請同一個 reviewer 複查；不能接續同一個 reviewer 時，在主對話複查並在審查紀錄註明。主對話審查則自行複查。
		- 複查後仍有 CRITICAL 或 HIGH：停止，請使用者決定。
	6. 用寫檔工具把審查紀錄寫到 `$(git rev-parse --git-dir)/dev-buddy/review-<編號>.md`（資料夾不存在就先建立）。沒有發現問題也要寫。內容格式：
		```
		## 審查紀錄（由 AI 產生）

		- 風險等級：<高／中／低，命中的條件與原因；有調高時寫出原等級>
		- 審查方式：<獨立審查（code-reviewer）／主對話審查／非獨立審查，原因>
		- 範圍：<檔案數與主要模組>
		- 發現：CRITICAL <n>、HIGH <n>、MEDIUM <n>、LOW <n>
		- 複查：<沒有修改，不需複查／已複查，結論>

		| 等級 | 位置 | 問題 | 處理 |
		|---|---|---|---|
		| <等級> | `<檔案:行號>` | <失敗情境> | <已修：做法／不修：原因／誤判：原因> |

		未處理的風險：<沒有，或逐條列出>
		```
		- 如實記錄。判為誤判或不修的問題也要列出，禁止刪除。
		- 禁止寫入密碼、金鑰、token 與個資。
		- 若 repo 為公開（`gh repo view --json visibility` 的結果是 `PUBLIC`）且有未修的安全問題：紀錄只寫「有 <n> 個未公開的安全問題」，細節只在對話中告訴使用者。

### 四、提交

9. 準備 commit：
	- 若所有改動都已 commit（`git status` 沒有任何改動）：不需要新的 commit，步驟 12 直接從 push 開始。
	- 否則列出要 stage 的檔案，只包含這張 issue 相關的改動（含新增的測試），不使用 `git add -A`。
	- commit message 依 `workflow-core:git-workflow`（Antigravity 為 `git-workflow`）格式：`<emoji> <type>(<scope>): <摘要>`，最後一行寫 `#$ARGUMENTS`。
10. 準備 PR：
	- 標題：與 commit 摘要相同。若沒有新 commit，用這次改動的摘要，格式相同。
	- 內容：改動摘要、驗收條件核對清單（含每條的證據）、測試結果、畫面驗收結果、審查摘要、需要人工確認的項目，最後一行寫 `Closes #$ARGUMENTS`。issue 在另一個 repo 時寫 `Closes <owner>/<repo>#$ARGUMENTS`。
	- 測試結果要寫出每項的來源：沿用 issue-start 的結果（程式碼未變動）、本次重跑，或交給 pre-push hook。
	- 審查摘要只寫一行：風險等級、審查方式、各等級數量、未處理的數量，並註明「細節見本 PR 的 Review」。
	- 用寫檔工具把 PR 內容直接寫到 `$(git rev-parse --git-dir)/dev-buddy/pr-<編號>.md`（資料夾不存在就先建立）。不要先在對話中貼一次完整內容再寫檔。
11. 一次給使用者看：要 stage 的檔案、commit message、PR 標題、PR 內容檔與審查紀錄檔的路徑、PR 內容的 3 行重點，以及審查紀錄的 3 行重點。說明審查紀錄會以 Review 貼到 PR。不在對話中重貼這兩個檔案的完整內容。等使用者確認，確認前不得 commit 或 push。若使用者要修改內容，直接編輯對應的檔案。
12. 使用者確認後，依序執行下列步驟。`git add`、`git commit`、`git push` 每個指令單獨執行，禁止用 `&&`、`;` 或換行串在同一次執行，因為 hook 要逐一檢查；唯讀指令不受這條限制。
	1. 執行 `git add <檔案>`。
	2. 建立審查標記。步驟 8 已完成審查，所以直接建立，不要先 commit 一次讓 hook 攔下：
		- 前提：步驟 8 審查後，staged 的檔案沒有再修改。若有修改，先只審查改過的部分，並更新審查紀錄檔。
		- bash：`touch "$(git rev-parse --git-path claude-review-done)"`
		- PowerShell：`New-Item -ItemType File -Force -Path (git rev-parse --git-path claude-review-done) | Out-Null`
		- 沒有安裝 workflow-core 時，這個標記沒有作用，也不會造成影響。
	3. 執行 `git commit`。
		- 若 workflow-core 的 hook 仍然攔下（例如偵測到 `debugger`）：依 hook 訊息處理，再從步驟 12.1 重來。
	4. 執行 `git push -u origin <目前分支>`。
		- 若 pre-push hook 失敗：列出失敗項目與錯誤訊息，停止，請使用者決定要先修還是調整。修完後用新的 commit 修正，不使用 `--amend`。
	5. 執行 `gh pr create --title "<標題>" --body-file <步驟 10 的 PR 內容檔>`。不要用 `--body` 傳多行內容，PowerShell 容易跳脫錯誤。
	6. 執行 `gh pr review <PR 編號> --comment --body-file <步驟 8.6 的審查紀錄檔>`，把審查紀錄貼成 PR 的 Review。
		- 只用 `--comment`。GitHub 不允許核准自己的 PR，禁止用 `--approve`。
		- 若失敗：保留審查紀錄檔，回報錯誤訊息與檔案路徑，不重開 PR。
	7. PR 建立後的 CI：
		- pre-push hook 已啟用（判斷方式同步驟 4）：lint、測試與 build 已由 pre-push 把關，GitHub Actions 的失敗屬已知狀況。不讀 CI 狀態、不提議 Auto-fix、不呼叫 PR 或 CI 監看工具。在報告中註明「CI 由 pre-push 把關」。
		- pre-push hook 未啟用：依環境的一般做法處理 CI。
13. 刪除驗證紀錄檔 `$(git rev-parse --git-dir)/dev-buddy/issue-<編號>.md` 與 PR 內容檔 `pr-<編號>.md`。步驟 12.6 成功時，一併刪除審查紀錄檔 `review-<編號>.md`。再回報 PR 網址與審查結果（各等級數量、未處理的風險）。
	- 保留截圖資料夾 `issue-<編號>/`，使用者要把截圖拖進 PR，merge 時才看得到畫面。有截圖時，報告列出這個資料夾的絕對路徑，並說明：請自行把截圖拖進 PR 的留言框，拖完可以刪除這個資料夾。不要自行打開資料夾或 PR 網頁。
	- 沒有截圖（例如純後端改動）：資料夾不存在，不用列出。
	- worktree 模式：提醒使用者 PR 合併後可以移除這個 worktree（`git worktree remove <路徑>`，或由 Claude 桌面 App 清理）。在 Windows 上，移除前要先停掉這個資料夾的 dev server 與 E2E，否則 `node_modules` 裡的檔案被鎖住，會刪不掉。不要自行移除 worktree。移除 worktree 時，截圖資料夾會一起刪掉。
