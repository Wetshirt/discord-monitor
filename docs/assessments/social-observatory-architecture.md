# Discord Social Observatory：Architecture Assessment

- 日期：2026-12-01
- 範圍：唯讀盤點。沒有讀取正式 Sheet 的資料、沒有碰正式環境、沒有執行任何回填。
- 證據來源：本 repository 的程式碼與 Git 歷史（引用檔案與 commit）。**沒有證據的項目一律標「未知」。**

狀態圖例：✅ 已支援（有程式證據）　🟡 小改動就能支援　🔶 受 Discord 限制　⬜ 尚未實作　❓ 未知，需要驗證

---

## 摘要（先看這裡）

1. **8 項研究裡，大多數不需要訊息內容。** 網絡、回覆率、回覆時間、邀約時序、活動生命週期，需要的是「誰、何時、哪個頻道、回覆誰、提到誰」，這些是**詮釋資料**，不是聊天內容。建議把資料分成兩層：詮釋資料可以進分析程式與（去識別化後）給 AI；**原文只留在本機**。這是風險最小、也最符合 ADR 0004 的做法。
2. **2026/05/10 的語音紀錄變化已找到原因，而且不是紀錄品質變差，是格式改變。** commit `2a09fb3`（2026-05-10 00:28 +0800）第一次加入在記憶體裡算時長，並把離開事件的文字從 `leave channel` 改成 `leave channel (Duration: …)`；算不出來就寫 `N/A`。所以 **05/10 之前根本沒有時長可比較**，`N/A` 是 bot 一重啟（記憶體清空）就會出現的結果。
3. **2026/11/29 之前的歷史資料有結構性缺陷，原因有證據：** 當時沒有重啟補建、沒有關機收尾，而且寫入 Sheet 預設會在同時寫入時互相覆蓋、**靜默少一列**（實測同時寫 6 列只留 2 到 3 列，見 `CLAUDE.md`）。這解釋了離開事件缺失、加入重複、區間無法配對。**這是機制上的推論，沒有讀實際資料驗證。**
4. **現有專案沒有資料庫**，Sheet 是唯一儲存（ADR 0003）。要不要引入資料庫，建議到第 3 階段再看，目前的資料量用不到。
5. **你的構想有幾處和已定的決定衝突，需要你裁決**（第 G 節）：網站與 Notion 的託管、對成員公開的 Community Dashboard（ADR 0004 決定結果只有維護者看）。

---

## A. Current State

### A.1 模組

| 層 | 位置 | 做什麼 |
|---|---|---|
| 進入點 | `index.js` | 建立 client、註冊事件、`ready` 時補建語音 session 與同步成員、SIGTERM 收尾；每個事件用 `onlyMonitored` 過濾伺服器（`lib/common/monitoredGuild.js`，#57） |
| 事件 | `events/*.js` | `voiceStateUpdate`、`messageCreate`、`messageDelete`、`messageReactionAdd`、`guildMemberUpdate/Add/Remove`、`interactionCreate` |
| 寫入 | `lib/event-log/logEvent.js`、`logSession.js`、`members.js`、`roster.js` | 事件 log、`sessions`、`members`；一律不丟例外 |
| 儲存 | `lib/google-sheet/googleSheet.js` | Google Sheets（`sheetsByIndex[0]` 連線時間、`[1]` 事件 log）。寫入一律用插入（`INSERT_ROWS`） |
| 語音狀態 | `lib/utils/VoiceSessionManager.js`、`restoreVoiceSessions.js`、`closeVoiceSessions.js` | session 只存在記憶體；重啟補建、關機收尾 |
| 輸出 | `commands/*.js`、`scripts/build-dashboard.js` | 斜線指令（`/voice-hours`、`/who-is-online`…）與 Sheet 儀表板 |
| 歷史回填（新） | `scripts/pull-history.js`、`lib/history/*` | 在維護者電腦上拉歷史訊息（#59，**已寫好、已測試、尚未對真實伺服器執行**） |

### A.2 儲存

- **只有 Google Sheets。** `package.json` 沒有任何資料庫套件（相依只有 axios、discord.js、dotenv、google-auth-library、google-spreadsheet）。ADR 0003 明確決定延後資料庫。
- 歷史訊息（#59）寫進本機 `data/history/messages/<頻道ID>.jsonl`，`data/` 在 `.gitignore`。

### A.3 事件類型（`docs/specs/event-log.md` 第 3 節）

`voice_join`、`voice_leave`、`voice_move`、`session_interrupted`、`session_restored`、`msg_create`、`reaction_add`、`msg_delete`、`msg_delete_image`、`nick_change`。成員加入離開寫入 `members` 分頁，不寫事件 log。

### A.4 目前即時收集的文字資料

`events/messageCreate.js` 只記 `message_id`、作者 ID、頻道 ID、時間。**沒有內容、沒有回覆對象、沒有提及、沒有編輯**；機器人的訊息直接略過。

### A.5 權限與設定

- `index.js` 要求的 intent 含 `MessageContent`、`GuildMembers`、`GuildPresences`、`DirectMessages`。
- **Message Content Intent 在開發者後台是否已開啟：❓ 無法從程式確認，但可以推論已開啟**——bot 在正式環境正常登入，而要求了未開啟的特權 intent 會被 Discord 拒絕連線。要用後台設定頁面確認。
- bot 在各頻道有沒有「讀取訊息歷史」：❓ 未知，由 #59 的第一次計數實測（沒權限的頻道會列出）。

---

## B. Capability Matrix

### B.1 對話資料（需求 §4）

「即時 bot」指現在記錄的事件 log；「拉取腳本」指 #59。

| 欄位 | 優先 | 即時 bot | 拉取腳本 (#59) | Discord API | 缺口與建議 |
|---|---|---|---|---|---|
| message_id | Required | ✅ `payload.message_id`（2026-11-29 起；之前 ⬜） | ✅ `id`（字串） | ✅ | 無 |
| guild_id | Required | ✅ `payload.guild_id`（2026-11-29 起） | 🟡 由 `MONITOR_GUILD_ID` 隱含，**每筆沒存** | ✅ | 每筆加上，成本很低 |
| channel_id | Required | ✅ `channel_id` 欄（2026-11-29 起，之前空白） | ✅ | ✅ | 無 |
| author_id | Required | ✅ `id` 欄 | ✅ | ✅ | 無 |
| content | 內容分析用 | ⬜ **刻意不記**（ADR 0004） | ✅ 存本機 | ✅（需 Message Content Intent） | 維持 |
| created_at | Required | ✅ `ts_utc`，但是 **bot 處理事件當下的時鐘**，不是 Discord 的訊息時間 | ✅ `ts_utc` 來自 Discord 的 `timestamp` | ✅ | 兩邊時間來源不同，跨來源比對要容許秒級誤差 |
| ingested_at | Required | ⬜（`ts_utc` 近似） | ⬜ | — | 拉取腳本加一個欄位即可 🟡 |
| is_bot | High | ⬜ 機器人訊息**不記錄** | ✅ `author_is_bot` | ✅ | 即時 bot 現況可接受 |
| reply_to_message_id | High | ⬜ | ✅ `reply_to_id` | ✅ `message_reference` | 即時 bot 沒有，用回填補 |
| mentioned_user_ids | High | ⬜ | ⬜（內容中有 `<@id>`，但**沒另存欄位**） | ✅ API 的 `mentions` 陣列 | 🟡 回填時一併存 |
| edited_at | Medium | ⬜（沒有 `messageUpdate` 處理器） | ⬜ | ✅ `edited_timestamp` | 🟡 回填可存；即時要新增處理器 |
| reactions | Medium | ✅ 個別使用者 `reaction_add`（含 emoji）；**⬜ 取消 reaction 沒記** | ⬜ | 🔶 訊息物件只有**每個表情的總數**；要知道「誰按的」得對每則訊息每個表情另外查，請求量大 | 見下 |
| attachment_metadata | Medium | 🟡 只有被刪除時記 `url`、`content_type` | ⬜ 只標 `has_attachments` | ✅ 檔名、大小、類型 | 🟡 回填可存 metadata（不存檔案本體） |
| thread_id | Medium | ⬜ | ⬜ **討論串與論壇這版不處理** | 🔶 討論串要用另一組 API 找（含已封存的） | 另開 issue |

**Reaction 聚合數量與個別事件的差異（需求 §4 要求釐清）：**
- 即時 bot 的 `reaction_add` 是**個別事件**（誰、哪則、哪個表情、何時）。但 bot 只有在線時才收得到，離線期間的 reaction 沒有；取消 reaction 完全沒記。
- 歷史回填從訊息物件只能拿到**聚合數量**。想補歷史的個別 reaction，要對每則訊息的每個表情呼叫另一個 API；**對上萬則訊息不划算**。建議：歷史只用聚合數量，個別事件只從 bot 啟用之後算。
- 實際可行的請求速率與限制：❓ **未驗證**（discord.js 的 REST 會依回應標頭自動等待，所以程式不需要自己處理，但總耗時要由 #59 的計數實測得知）。

### B.2 語音資料（需求 §5）

| 欄位／能力 | 現況 | 證據 |
|---|---|---|
| event_type | ✅ | `events/voiceStateUpdate.js` |
| guild_id | ✅ 2026-11-29 起，在 `payload.guild_id` | `lib/event-log/structuredFields.js` |
| user_id | ✅ `id` 欄（字串） | |
| channel_id | ✅ 2026-11-29 起 | |
| previous_channel_id | ✅ 僅 `voice_move`，在 `payload.from_channel_id` | `voiceStateUpdate.js` 換頻道分支 |
| occurred_at | ✅ `ts_utc`（bot 時鐘，UTC） | |
| event_id | ⬜ 事件沒有唯一識別碼；Sheet 的列號會因插入而變動，不能當 ID | |
| session_id | ⬜ `sessions` 每次停留一列，但**沒有 ID** | `lib/event-log/sessionRow.js` 的 `SESSION_COLUMNS` |
| ingested_at / bot_instance_id / schema_version | ⬜ 都沒有。目前用「`ts_utc` 是否為空」區分舊格式與新格式 | |
| session start/end、duration | ✅ `sessions` 分頁的 `start_utc`、`end_utc`、`hours` | |
| channel move | ✅ `voice_move` 事件與 `sessions.moves` | |
| interruption / restoration | ✅ `session_interrupted`、`session_restored` | |
| approximate 標記 | ✅ `payload.approx`、`sessions.approx` | |

**需求 §5 的具體問題：**

| 問題 | 答案 | 證據 |
|---|---|---|
| 重啟後如何重建在線狀態 | 啟動時掃描目前在語音裡的人，建立近似 session，並寫 `session_restored` | `lib/utils/restoreVoiceSessions.js`（2026-11-29，#31、#50） |
| 缺失的離開事件 | **半解決。** 沒有 session 的人離開 → 寫 `voice_leave` 且 `Duration: N/A`，**不寫 `sessions`**。反過來，**一個人在已有 session 時又收到加入**，`VoiceSessionManager.onJoin` 會**直接覆蓋**舊 session，**沒有任何紀錄**（程式碼證據，沒測過這種情境） | `lib/utils/VoiceSessionManager.js` |
| 重複事件 | **沒有去重。** 靠 Discord 只在狀態轉換時送事件 | `voiceStateUpdate.js`（只處理加入、離開、換頻道，其餘狀態變化略過） |
| 換頻道 vs 真正離開 | ✅ 區分：`voice_move` 不結束 session | 2026-11-29，#37 |
| bot 離線期間 | ⬜ **沒有明確的「離線區間」紀錄**。只能從 `session_interrupted` 到下一個 `session_restored` 之間推論 | `docs/specs/voice-session.md` 第 5 節 |
| 精確 vs 推估時長 | ✅ `approx` 旗標；歷史（2026-11-29 之前）沒有 | |
| 資料品質與來源資訊 | 🟡 有 `approx`；沒有 `schema_version`、`bot_instance_id` | |

### B.3 05/10 的原因（需求 §5 最後一項）

```
2a09fb3  2026-05-10 00:28 +0800  feat: Strengthen Unit Testing & Architecture Optimization (#11)
  events/voiceStateUpdate.js     +16  在記憶體算時長；離開事件文字改為 "leave channel (Duration: ${duration})"，算不出填 N/A
  lib/utils/VoiceSessionManager.js (新增)
```

這個提交**之前**，離開事件只有 `leave channel`。因此：

- `N/A` 的出現，是**新增的「時長」功能**遇到「記憶體裡沒有 session」（bot 重啟、或加入發生在 bot 啟動之前）的結果，不是離開事件變少。
- **05/10 之前的任何「時長」都不可能來自 bot**，必然是事後從加入與離開配對推算的。
- 實際從哪一刻起出現 `N/A`，取決於**那次部署的時間**（合併時間不等於部署時間，CD 是手動觸發）。確認方式：在事件 log 找第一筆含 `Duration:` 的列。❓ 未讀資料。

---

## C. Data Quality Assessment

### C.1 時間軸（依 Git 與規格）

| 期間 | 狀態 | 對資料的影響 |
|---|---|---|
| 2023-04 到 2025-06 | 初版，Replit | 此階段的資料是否還在 Sheet：❓ |
| 2025-06 之後 | Docker，新版 Sheets API；`messageDelete` 在 2025-06-21 加入 | 只有舊四欄，**沒有頻道、沒有 ts_utc、沒有 guild_id、沒有 message_id** |
| 2026-05-10 | 加入記憶體時長（`2a09fb3`） | 見 B.3 |
| 2026-11-29 | 結構化欄位、重啟補建、關機收尾、同時寫入不覆蓋、`sessions`／`members` | 之後的資料才有完整契約 |
| 2026-12-01 | 只記錄指定伺服器（#57） | 測試伺服器不再混入；**設定之前混入的不會被刪** |

### C.2 已知缺陷與推論的原因

| 缺陷 | 證據等級 | 說明 |
|---|---|---|
| 缺失的離開事件、重複加入 | **推論**（機制有證據，未讀資料驗證） | 2026-11-29 之前 bot 重啟或當機時沒有收尾；加上同時寫入預設會互相覆蓋（`CLAUDE.md`「寫入 Sheet 一律用插入」）。另外每次寫入曾因 DNS 逾時要花 15 秒以上（#39、#40），事件處理重疊的機率更高 |
| 頻道 ID 缺失 | **已確認** | 2026-11-29 之前根本沒有 `channel_id` 欄（`docs/specs/event-log.md` 第 5 節） |
| 語音區間無法配對 | **推論** | 第一個分頁（`連線時間`）每次加入與離開都新增一列，**無法分辨**是哪一種；但**第二個分頁的舊格式有 `enter channel`／`leave channel` 文字**，可以配對（用啟發式） |
| 測試伺服器的資料混入 | **已確認** | #57 之前沒有伺服器過濾；第一個分頁與 `sessions` 都**沒有伺服器欄位**，要用事件 log 的 `payload.guild_id`（2026-11-29 起）才能分辨 |
| 近似時長 | 已確認 | 重啟當下還在語音裡的人，時長是「至少這麼久」 |

### C.3 新版（2026-11-29 之後）怎麼驗證

**建議做一支唯讀腳本（Phase 0 的核心）**，只讀 Sheet、不寫入，輸出下列指標，並依週彙總：

| 指標 | 定義 | 看什麼 |
|---|---|---|
| 孤立離開率 | `voice_leave` 之前，同一人沒有任何未結束的 `voice_join`／`session_restored`／`voice_move` | 新版應接近 0，除非 bot 在使用者進入時離線 |
| 重複加入率 | 同一人連續兩個 `voice_join`，中間沒有 `voice_leave`／`session_interrupted` | 新版應為 0 |
| `N/A` 比例 | 離開事件中 `Duration: N/A` 的比例 | 應只出現在 bot 離線期間 |
| 近似比例 | `approx = true` 的 session 占比 | 對照部署與重啟次數 |
| 補建配對 | 每個 `session_interrupted` 之後，那個人是否有 `session_restored` 或 `voice_leave` | 檢查收尾與補建有沒有漏 |
| `sessions` 與事件的一致性 | 用事件重算 session，與 `sessions` 分頁逐列比對 | 即 #44 的「每日重算」的驗收基礎 |
| 測試伺服器混入 | 事件 log 中 `payload.guild_id` ≠ 正式伺服器的列數 | 量出 #57 之前混入多少 |

**資料集版本建議用「品質時期」切分**，每次分析都註明用的是哪一段：
1. 初版時期（沒有結構化欄位）：只能做粗略的活躍度。
2. 2026-05-10 之後、2026-11-29 之前：有 `Duration`，但缺漏多。
3. 2026-11-29 之後：有 `ts_utc`、`channel_id`、`guild_id`，且有 `approx` 旗標；#57 之後才排除測試伺服器。

---

## D. Gap Analysis

| 需求 | 現況 | 缺口 |
|---|---|---|
| 文字互動網絡（回覆、提及、reaction） | 回填腳本有 `reply_to_id`；提及可以由 API 的 `mentions` 取得但**沒存**；reaction 只有 bot 啟用後的個別事件 | 回填多存 `mentions`（小）；歷史 reaction 只有聚合數量（受 API 限制） |
| 對話動態（回覆率、回覆時間） | 有 `ts_utc`、`reply_to_id` | 沒有缺口，純詮釋資料即可 |
| 話題演變 | 回填有內容 | 需要 NLP／Embedding／LLM；**這是唯一必須碰內容的分析類型**，且牽涉外部服務（第 G 節） |
| 社群時間軸 | `nick_change`、`members.joined_utc`、bot 版本在 Git | 對話推論的事件需要「來源、可信度、人工確認」的結構，目前沒有 |
| 邀約分析 | 有語音事件與（回填後）訊息時間 | **辨識「邀約」需要讀內容**；時序關聯可以純用詮釋資料。建議在**本機**分類，只存標籤，不存原文 |
| 文化分析（詞彙、梗、暱稱歷史） | `nick_change` 有暱稱歷史；詞彙需要內容 | 詞頻可以全部在本機算 |
| 冪等寫入與去重 | JSONL 靠「每頻道最新 ID 游標」續拉，**不靠 ID 去重**（`lib/history/pullHistory.js`） | 讀取時再以 `id` 去重（小改動）；若游標檔案遺失重拉，會重複 |
| 已刪除訊息不得保留（需求 §7） | 回填腳本**會保留拉取後才被刪除的訊息** | **真缺口。** 即時 bot 會記 `msg_delete`（含 `message_id`），可據此從本機刪除；但 bot 離線期間的刪除看不到，需要定期重新比對（見 E.3） |
| 不擷取 DM | `messageCreate` 沒有檢查伺服器，intent 含 `DirectMessages` | **`MONITOR_GUILD_ID` 設定後 DM 會被丟棄**（`tests/monitoredGuild.test.js` 有測試）；沒設定時 DM 會被記錄（只有作者、頻道、訊息 ID，沒有內容）。正式環境已設定，**風險已消除**，但文件要寫明 |
| 排除、刪除、保留期限 | 排除清單與「刪除某人所有訊息」已有（#59） | 保留期限（自動過期）沒有 |
| 資料集版本、分析版本、Research ID | ⬜ | 屬分析引擎層（Phase 3） |
| 私人與公開的權限隔離 | Sheet 的分享設定 + 程式裡的 `USER_ID` 檢查 | 公開網站需要的真正隔離**目前不存在**，見第 G 節 |

---

## E. Proposed Architecture（最小必要變更）

### E.1 原則

1. **兩層資料，兩種待遇：**
   - **詮釋資料層**（誰、何時、哪個頻道、回覆誰、提到誰、有無附件、事件、session）：進分析程式、可去識別化後給 AI。
   - **內容層**（原文）：**只留在你的電腦**，分析在本機做，外送前一律過去識別化與預覽（#60、#61）。
2. **不新增基礎設施。** Sheet 繼續當即時事件的儲存；本機檔案當歷史訊息的儲存；分析程式在你的電腦跑。
3. **重用既有的東西。** 事件契約沿用 `docs/specs/event-log.md`，不另造一套；`sessions`、`members` 沿用。

### E.2 架構

```
Discord ──(gateway)──> bot（VPS）──> Google Sheet：事件 log、sessions、members   ← 即時，不含內容
   │
   └──(REST，維護者電腦手動)──> scripts/pull-history.js ──> data/history/*.jsonl   ← 含內容，只在本機
                                                                  │
                          ┌───────────────────────────────────────┘
                          ▼
                 analytics/（新，本機執行）
                   讀：Sheet 事件（唯讀）＋ JSONL
                   寫：results/<research-id>.json + 摘要到 Sheet 的結果分頁（無原文）
                          │
                          ├─ 統計、網絡、對話動態、邀約時序：只用詮釋資料
                          └─ 話題、邀約辨識、文化：在本機標註 → 只存標籤；要外送須過 #60 預覽與 #61 的上限
```

### E.3 要新增或調整的模組

| 變更 | 位置 | 大小 |
|---|---|---|
| 回填多存 `guild_id`、`ingested_at`、`mentioned_user_ids`、`edited_at`、附件 metadata | `lib/history/toRecord.js` | 小 |
| 讀取時以 `id` 去重 | `lib/history/messageStore.js` | 小 |
| **刪除比對**：用事件 log 的 `msg_delete.message_id` 清本機；另有定期重拉比對（本機有、Discord 已無的 → 刪除） | `lib/history/` | 中 |
| 討論串與論壇的回填 | `lib/history/pullHistory.js` | 中（另一組 API） |
| 唯讀資料品質腳本（C.3） | `scripts/check-voice-quality.js` | 中 |
| 分析引擎骨架：輸入資料集版本、輸出含 Research ID 與限制的結果檔 | `analytics/`（新） | 中 |
| 即時 bot：`messageUpdate`（編輯）、`reaction_remove` | `events/` | 小，**但不是必要**；歷史回填已有 `edited_timestamp` |

**刻意不做：** 事件 ID／session ID／`bot_instance_id`／`schema_version` 這些「候選欄位」。目前沒有任何分析因為缺它們而做不了；用 `(event_type, user_id, ts_utc, channel_id)` 當自然鍵即可。真的需要時再補，不為未來預先加。

### E.4 資料庫

**現有專案沒有資料庫，建議維持。** ADR 0003 的重新評估條件：量大到 Sheet 變慢、或需要 SQL 才能表達分析。回填的內容層不進 Sheet，所以資料量增加不會拖慢 Sheet。若分析引擎需要查詢，本機 SQLite 是自然的下一步（`docs/adr/0004` 已預留切換點），**不需要 PostgreSQL**。

### E.5 成本（有證據的部分）

| 項目 | 狀況 |
|---|---|
| Sheet 儲存 | 目前約 1 萬列，遠小於 Google 的單檔約 1000 萬格上限。內容不進 Sheet，所以不隨訊息量成長 |
| 同步成本 | 即時事件一列一個請求（已優化）；回填請求量 = 訊息數 ÷ 100 頁 |
| 回填耗時與訊息總量 | ❓ **未知**，由 #59 的計數量出，這是目前最大的不確定項 |
| 外部 LLM 費用 | ❓ **未知**，取決於訊息量、模型與是否分批摘要。#61 已要求單次上限與費用估算 |
| 付費服務 | 本評估**沒有建議任何新增付費服務**。Notion 與網站託管若要用，需要你決定（第 G 節） |

---

## F. Implementation Roadmap

與你的建議順序**調整了兩處**：把「資料品質」提前並縮小；把「統一事件資料契約」併入回填，不單獨成一階段（理由見 E.3）。

| 階段 | 內容 | 狀態 / 對應 | 驗收 |
|---|---|---|---|
| **0 資料品質** | 唯讀品質腳本（C.3）；量出 #57 之前混入測試伺服器的比例；定義三個「品質時期」 | ⬜ 新 issue | 有一份報告：每週的孤立離開率、重複加入率、`N/A` 率、近似率；新版（11/29 之後）的指標符合預期 |
| **1 歷史回填** | #59（已寫）→ 第一次計數 → 補欄位（guild_id、mentions、edited_at、ingested_at、附件 metadata）→ 讀取去重 → 刪除比對 | #59 進行中 | 計數結果；排除與刪除機制有測試；本機檔案不含作者名稱 |
| **2 分析引擎骨架** | `analytics/`：資料集版本、Research ID、輸出含樣本數、品質指標、限制；先做**不需要內容**的 3 項：活躍度趨勢、回覆網絡、對話動態 | ⬜ 新 issue | 同一資料集重跑結果相同；每份結果都標明品質時期 |
| **3 內容分析** | 話題、邀約辨識、文化詞彙：本機標註、只存標籤；外送須過 #60、#61 | #60、#61 | 外送內容有測試保證不含原始 ID；每次外送有上限 |
| **4 研究筆記與網站** | Notion 存研究結論（不放原始事件）；網站先以**本機產生的靜態報告**取代託管服務 | ⬜ 需先決策（G） | |
| **5 Discord Wrapped** | 對成員公開的統計與指令 | ⬜ 需先推翻 ADR 0004 的「結果只有維護者看」 | 新 ADR；成員同意 |

---

## G. Open Questions & Decisions

只列真正需要你決定的。已能從程式確認的都已寫在上面。

| # | 問題 | 我的建議 | 為什麼 |
|---|---|---|---|
| 1 | **網站要不要託管？** 你的構想有「Social Observatory (Web Dashboard)」與 Community Dashboard 的「真正權限隔離」。這與 ADR 0003「不自己架對外服務」衝突 | **先不要。** 先用本機產生的靜態 HTML／圖片報告 | 託管就要自己負責登入、更新、備份；VPS 只有 2 GB 記憶體、沒有 swap；你目前只有一位使用者 |
| 2 | **要不要對成員公開結果（Community Dashboard、`/wrapped`）？** ADR 0004 已決定**結果只有維護者看** | **先保持。** 做完第 2、3 階段，看過 AI 的結果夠不夠準、會不會冒犯人，再決定 | 收回已公開的內容做不到；個人層級的描述要讓當事人先知道 |
| 3 | **話題分析要不要把原文送外部 LLM？** | **先做不需要內容的分析（第 2 階段），內容分析優先用本機方法**（關鍵詞、本機的嵌入模型）；真的要外送，逐次批准 | 需求 §3.3 與 §7 已要求「不無限制傳送」。本機模型的可行性與硬體需求：❓ 未驗證 |
| 4 | **Notion 要保存什麼？** | 只放研究問題、方法、結論與圖表，**不放原始事件與原文** | 與你的需求 §6 一致；Notion 是外部服務 |
| 5 | **歷史 reaction 要補到什麼程度？** | **只用聚合數量**，個別事件從 bot 啟用之後算 | 補個別事件的請求量很大（見 B.1）；對網絡分析的增益有限 |
| 6 | **討論串與論壇要不要納入回填？** | 先看 #59 計數結果；若大多數對話在主頻道就先不做 | 需要另一組 API 與額外處理；❓ 你的伺服器有沒有用討論串，我不知道 |
| 7 | **本機原文的保留期限與刪除比對頻率？** | 刪除比對**每次回填時**做；是否設期限，等你看過資料量再定 | 需求 §7「不保留已刪除的私人訊息」要有實際機制，不能只靠宣告 |
| 8 | **舊的測試伺服器資料要不要清？** | 第 0 階段量出比例再決定；若影響你的出席天數明顯，再寫清理腳本（只預覽、`--apply` 才動手） | 清理是不可逆的資料修改，需要你明確同意 |

### 已知的未知（本評估沒有確認的事）

- 正式 Sheet 裡實際資料的品質（沒有讀取）。
- 開發者後台的 Message Content Intent 設定（程式無法確認；已推論為開啟）。
- bot 在各頻道的「讀取訊息歷史」權限。
- 訊息總量、回填耗時、LLM 費用。
- Discord API 的確切流量限制與可回溯的範圍（沒有查證官方文件；`discord.js` 的 REST 會依回應自動等待，#59 實測後就知道）。
- Discord 開發者政策的現行條文（上一輪查到的版本日期偏舊，**使用前請自己再讀一次**）。
- 2026/05/10 部署的實際時間。
- 討論串與論壇的使用狀況。
