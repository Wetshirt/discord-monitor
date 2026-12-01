# CLAUDE.md

給在這個專案工作的 AI 看的規則。專案是什麼、領域用語、路線圖見 [CONTEXT.md](CONTEXT.md)；系統怎麼運作見 [docs/Architecture.md](docs/Architecture.md)。

## 開發流程

1. **開工前先有 issue。** 沒有就先建（可用 `/grill-me` 釐清、`/to-github` 拆解）。issue 要引用對應的 spec，驗收條件要可檢查。
2. **行為規格在 `docs/specs/`。** 改了行為，**同一個 PR** 更新對應的 spec；新增 `event_type` 一定要更新 [event-log.md](docs/specs/event-log.md)。
3. **有取捨的決策寫 ADR**（`docs/adr/`，格式見該目錄的 README）。推翻舊決策是新增 ADR，不要改寫舊的。
4. **用 TDD**（`/tdd`）：一次一個測試，先看它因為正確的原因失敗，再寫最少的程式讓它通過。測試驗證行為，不驗證內部結構。
5. **分支與 PR**：從 `develop` 開分支，命名 `feature/…`、`fix/…`、`docs/…`；PR 對 `develop`，說明裡寫 `Closes #N`。commit 與 PR 說明用繁體中文，commit 訊息用 `feat:`、`fix:`、`docs:` 開頭。
6. **合併到 `develop` 不會自動關 issue**（預設分支是 `main`）。驗證完成後手動關閉，並在 issue 留下證據。
7. **不要替使用者合併 PR、部署、刪除 secret。** 這些由使用者決定。

## 常用指令

```bash
npm test          # Jest；2 個 Google Sheet 整合測試在沒有測試用 Sheet 時會自動跳過
npm run lint      # ESLint；timeUtils.js 有一個既有的未使用變數警告，不要新增警告
npm start         # 本機執行（需要 .env）
```

## 程式規則與陷阱

- **寫 log 一律用 `logEvent`**（`lib/event-log/logEvent.js`），不要直接呼叫 `createLoggingInfo`。`logEvent` 失敗只記錄錯誤、不丟例外。沒有被處理的 rejection 會讓整個程序崩潰，記憶體中所有語音 session 一起消失。
- **衍生分頁（`sessions`、`members`）一律透過 `logSession`、`trackMember` 寫**，它們和 `logEvent` 一樣絕不丟例外。這兩張是衍生資料，**可以隨時從原始事件重算**，不要把它們當成真相，也不要在別處依賴它們的順序。
- **結構化欄位用 `buildStructuredFields`**，`online` 與 `ts_utc` 必須由**同一個 `Date`** 產生。
- **識別一律用 ID，時間一律用 `ts_utc`（UTC ISO 8601）。** 名稱與 `online` 只給人看。
- **bot 不記錄訊息文字內容**，測試也要斷言這一點。分析聊天內容的需求由**獨立腳本在維護者的電腦上**做（[ADR 0004](docs/adr/0004-message-content-analysis.md)，#59 到 #61）：原文只放本機、送外部 AI 前換成代號、結果只有維護者看得到。不要把文字加進 bot 的事件 log、Sheet 或 VPS。
- **時長是衍生資料**，不放進 `payload`。近似值用 `payload.approx` 判斷，不要解析 `action` 文字。
- `toLocaleString('zh-TW')` 的輸出是 `2026/11/29 下午6:36:11`，**「下午」後面沒有空格**。`parseDateTime` 兩種都要接受。測試資料請用真實格式。
- **環境變數與 secret 使用前要 `.trim()`**。貼進 GitHub Secrets 常會多一個換行，axios 會因此拒絕送出請求（`Invalid character in header content`）。
- **寫入 Sheet 一律用「插入」**（`addRows(rows, { insert: true })`，程式裡是 `INSERT_ROWS`），不要用預設。預設寫在「下一個空列」，同時發生的兩個寫入會互相覆蓋、**靜默地少一列**（實測同時寫 6 列只留下 2 到 3 列）。bot 重啟、停止時本來就會並行寫入。也因此列的順序不等於時間順序，排序用 `ts_utc`。
- Google Sheets 在這台伺服器上每個請求都要花時間：`loadInfo` 與表頭檢查已快取，不要在迴圈或每個事件裡重複載入。
- 在 Sheet 上看到的時間字串會被 Google Sheets 自動重新格式化，**不是 bot 寫入的原始值**。要看原始值看 bot 的 console log。
- 測試 Google 這一層時，只模擬 `google-spreadsheet` 這個外部邊界；handler 的測試模擬 `googleSheet.js`。用 `mockReset()` 而不是只靠 `clearAllMocks()`，後者不會清掉 `mockReturnValue`。

## 斜線指令

- **指令名稱用英文**（好打，例如 `who-is-online`），**說明與選項說明用繁體中文**；選項的選擇項顯示中文、內部值用英文。
- 指令的名稱、說明、選項與 `execute` 都放在 `commands/` 底下的同一個檔案。**不要在別處再寫一份定義**：註冊腳本（`scripts/deploy-commands.js`）從這些檔案自動產生。
- **定義有一個不合法，Discord 會整批拒絕註冊，而容器是先註冊再啟動 bot（`&&`），bot 會起不來。** `tests/commands.test.js` 會檢查每個指令的名稱與長度限制，新增指令後要確認它通過。
- 查詢類的指令一律 `ephemeral` 回覆，並檢查 `USER_ID`（沒設定時所有人都不允許）。回覆內容不能是空字串。

## 儀表板（Sheet 的 `儀表板` 分頁）

- **`儀表板` 與任何新分頁一定要加在最後面。** bot 用**位置**讀前兩個分頁（`sheetsByIndex[0]` 是連線時間、`[1]` 是事件 log），插在前面會讓 bot 開始寫到錯的分頁。`build-dashboard.js` 建立後會檢查這一點。
- 建立腳本**只會刪除並重建 `儀表板` 這一個分頁**，不要讓它去動別的分頁。預設只預覽，`--apply` 才會修改。
- 儀表板只有公式，**沒有任何原始資料**，壞了就重新建立。改版面改 `scripts/build-dashboard.js`，改完用 `check-dashboard.js` 驗證（它從原始資料重新算一遍再逐項比對），不要手動在 Sheet 上改公式。
- 驗證與測試 Sheet 的寫入**要用批次**（`appendRowsToTab`）：一列一個請求的寫入每分鐘上限約 60 次，灌測試資料很容易撞到額度（429）。

## 部署節奏

- **一個 issue 一個 PR**（小、好審查、出問題可以單獨 Revert），但**不是每個 PR 合併後都要部署**。部署是手動觸發的，合併到 `develop` 不會自動部署。
- 每次部署都會**重啟 bot**：進行中的語音 session 被截斷、之後變成近似時長，還要重新驗證，並承擔一次「容器起不來」的風險。所以把**有關聯的 PR 累積成一批**（最多 2、3 個），一次部署、一次驗證。
- 批次部署後，**逐個** PR 勾它說明裡的「部署後驗證」清單；出問題就對**單一 PR** Revert，再部署一次。
- **例外，單獨並立刻部署**：動到 `Dockerfile`、`cd.yaml`、環境設定的改動（失敗時要能立刻知道原因）；以及正在讓資料變錯的 bug。
- 建議使用者「現在可以部署了」之前，先確認這一批有哪些 PR 已合併、各自要驗證什麼。

## 部署與正式環境

- **部署是手動觸發 CD**：GitHub Actions 的 `CD (Build and Deploy)`，Branch 選 `develop`，環境 `PROD`。不是推到 `main` 自動觸發。
- 伺服器上的容器叫 **`monitor-service`**（看 log：`docker logs monitor-service`）。同一台主機上的 `discord-bot` 是另一個專案，不要搞混。
- 映像放在自架的 **Harbor**（80 埠）。CD 在 Harbor login 失敗，多半是 Harbor 的容器沒在跑（`nginx` 一直重啟、`harbor-core` 已停止），用 `docker start harbor-core harbor-jobservice` 啟動，不要 `down -v`。
- **node 必須是容器的 PID 1**（`Dockerfile` 用 `exec node index.js`），否則 `docker stop` 的 SIGTERM 到不了 bot，收尾不會執行。改 Dockerfile 的啟動指令要用 `docker exec monitor-service ps -e -o pid,ppid,args` 確認。
- 容器以 `--stop-timeout 30` 與 `--dns 8.8.8.8 --dns 1.1.1.1` 啟動；主機的第一個 DNS 伺服器會逾時 5 秒。
- **驗證收尾要手動 `docker stop`、先不要 `docker rm`**，不然 log 會消失。CD 正常部署時舊容器會立刻被移除。
- **只記錄一個伺服器。** bot 同時在正式伺服器與測試伺服器時，`MONITOR_GUILD_ID` 決定記錄哪一個（CD 從 Secret `GUILD_ID` 帶入）。新增的事件處理器**一定要用 `onlyMonitored` 包起來**，要走訪伺服器請用 `monitoredGuilds(client)`，不要直接 `client.guilds.cache`，否則測試伺服器的資料會混進來（#57）。沒設定時記錄全部，所以忘了設定不會讓資料消失，只是測試資料會進來。
- **只有一個語音頻道**，換頻道（`voice_move`）無法在正式環境實測，只有單元測試。
- 伺服器有 2 GB 記憶體、沒有 swap，同機還有其他服務。

## 已知風險

- `lib/user-name/nameMonitor.js` 用**使用者帳號的 token**（`USER_TOKEN`）改暱稱，違反 Discord 服務條款，帳號有被停權的風險（#34）。不要擴充這個功能，也不要教使用者如何取得 token。長期方案是改用 bot 權限，需要伺服器管理員配合。
- 刪除未快取訊息（例如 bot 重啟前發出的）會記錄，但作者與附件不明，標 `partial: true`（#32）。不要為它嘗試 `fetch()`，已刪除的訊息抓不回來。

## 隱私

- 只用 ID 或代號給外部 AI 分析，不給真實名稱；只用在自己管理、成員知情的伺服器。
- 不要讀取、輸出或提交 `.env`、金鑰、token。排錯時只印長度或狀態碼，不印內容。
