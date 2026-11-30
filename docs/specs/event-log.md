# Event Log 規格

bot 把 Discord 上發生的事記錄到 Google Sheet。這份文件是**資料契約**：任何讀取、分析、遷移這些資料的人（包含未來換成資料庫、接上 AI 分析），都以它為準。程式行為若與它不一致，視為其中一方有誤，要同步修正。

相關決策見 [ADR 0001](../adr/0001-event-log-format.md)。語音 session 如何計算時長見 [voice-session.md](voice-session.md)。

## 1. Sheet 的結構

| 分頁 | 用途 | 欄位 |
|---|---|---|
| 第 1 個（索引 0） | 「最後連線」紀錄。每次有人加入或離開語音，**新增一列**（程式裡函式名稱叫 `updateRow`，但實際是新增，不是更新） | `id`、`username`、`lastConnect` |
| 第 2 個（索引 1） | **事件 log**，本文件主要描述的對象。每個事件一列 | 見第 2 節 |
| 名為 `Config` | bot 的設定（目前只有 `NICKNAME`），一列一個設定 | `Key`、`Value` |
| 名為 `sessions`、`members` | **衍生分頁**，由 bot 自動建立與維護，可隨時重算，不是真相 | 見 [derived-tabs.md](derived-tabs.md) |

## 2. 事件 log 的欄位

舊欄位在整個雙寫期間**內容與格式都不變**；新欄位附加在其後。

| 欄位 | 類型 | 說明 |
|---|---|---|
| `id` | 舊 | 使用者 ID |
| `username` | 舊 | 給人看的名稱，**不作為識別**。語音事件用伺服器暱稱（沒有就用帳號名稱，再沒有是 `Unknown`）；訊息、reaction、刪除、暱稱變更用**帳號名稱**，所以同一個人在不同事件的這一欄可能不同 |
| `online` | 舊 | zh-TW 本地時間字串（Asia/Taipei），例如 `2026/11/29 下午6:36:11`。只給人看 |
| `action` | 舊 | 自由文字描述，格式見第 3 節 |
| `event_type` | 新 | 事件類型列舉值，見第 3 節 |
| `channel_id` | 新 | 事件發生的頻道 ID；不屬於頻道的事件為空 |
| `ts_utc` | 新 | 事件發生的時間，UTC ISO 8601，例如 `2026-11-29T10:36:11.926Z` |
| `payload` | 新 | JSON 字串，一律含 `guild_id`，其餘為各事件特有的資訊 |

### 規則

1. **識別使用者、頻道、伺服器一律用 ID**，名稱會改變。
2. **時間一律以 `ts_utc` 為準**。`online` 與 `ts_utc` 由同一個時間點產生，兩者必定對應同一瞬間，但 `online` 只供人閱讀。
3. 缺少新欄位時，bot 會自動把缺的欄位追加到表頭尾端；既有欄位的順序與內容不會被改動。
4. 若新欄位無法建立（例如 API 暫時失敗），仍會寫入舊格式的那一列，並在 console 記錄錯誤；下一列會再嘗試。雙寫不得影響舊紀錄。
5. **時長是衍生資料**，不放進 `payload`。它只出現在舊的 `action` 文字（給人看），要做分析時應從事件的 `ts_utc` 重新計算。這樣即使 session 的計算邏輯有 bug，原始事件還在，可以重算。
6. 近似值用 `payload.approx` 判斷，**不要解析 `action` 文字**。

## 3. 事件類型

`payload` 一律含 `guild_id`，下表只列各事件**額外**的欄位。

| `event_type` | 觸發 | `channel_id` | `payload` 額外欄位 | 舊的 `action` |
|---|---|---|---|---|
| `voice_join` | 使用者加入語音頻道 | 加入的頻道 | 無 | `enter channel` |
| `voice_leave` | 使用者離開語音頻道 | 離開的頻道 | `approx?: true` | `leave channel (Duration: …)` |
| `voice_move` | 使用者從一個語音頻道換到另一個 | **換過去的目標頻道** | `from_channel_id`（來源頻道） | `move channel`（新增，沒有對應的舊格式） |
| `session_interrupted` | bot 關閉（SIGTERM／SIGINT）時，每個仍在語音頻道且有 session 的人 | 他當下所在的頻道 | `reason: "bot_shutdown"`、`approx?: true` | `session interrupted: bot shutdown (Duration: …)` |
| `session_restored` | bot 啟動時，每個**新補建 session** 的人（還在語音頻道裡） | 他當下所在的頻道 | 無 | `session restored: bot restarted` |
| `msg_create` | 使用者發送訊息（機器人略過） | 訊息所在頻道 | `message_id` | `message` |
| `reaction_add` | 使用者加上 reaction（機器人略過） | 訊息所在頻道 | `message_id`、`emoji`、`emoji_id?`（自訂表情才有） | 表情名稱 |
| `msg_delete` | 訊息被刪除 | 訊息所在頻道 | `message_id`、`attachments: [{ url, content_type }]`、`partial?: true` | `Message deleted` |
| `msg_delete_image` | 被刪除訊息中的每一張圖片 | 訊息所在頻道 | `message_id`、`url` | `deleted image: <url>` |
| `nick_change` | 任何成員的伺服器暱稱改變 | 無（空白） | `old_nick?`、`new_nick` | `nickname change: <舊> -> <新>` |

說明：

- **「現在誰在哪個頻道」的推算規則：取每個人最新的一筆語音事件**，看它的 `event_type`：

  | 最新的語音事件 | 意思 |
  |---|---|
  | `voice_join`、`voice_move`、`session_restored` | **在線**，在該事件的 `channel_id` |
  | `voice_leave`、`session_interrupted` | **不在**（`session_interrupted` 是 bot 停止，之後若還在語音裡，bot 重啟會寫 `session_restored`） |

  這也是為什麼要有 `session_restored`：沒有它，bot 重啟後仍留在語音裡的人，最新的事件會停在重啟前的 `session_interrupted`，被誤判為不在線。
  這裡的「語音事件」指 `voice_join`、`voice_leave`、`voice_move`、`session_interrupted`、`session_restored` 這五種，不含訊息等其他事件。

  **限制**：bot 被強制終止（沒有收尾）、或離線期間有人離開時，最新事件會過時，要等 bot 重啟並補上 `session_restored`、或該成員之後有新的語音事件，才會修正。
- **`voice_move` 的 `channel_id` 放目標頻道**，來源放 `payload.from_channel_id`。這樣取每個人**最新一筆語音事件**的 `channel_id`，就能知道他現在在哪個頻道：加入是進入的頻道、換頻道是目標頻道、`voice_leave` 或 `session_interrupted` 則表示已不在（或不再被追蹤）。
- 同一個頻道內的狀態變化（靜音、關麥克風、開直播、開鏡頭）**不會產生事件**。
- 一則被刪除的訊息只會有**一列** `msg_delete`；每張圖片另外一列 `msg_delete_image`。統計「刪除幾則訊息」只數 `msg_delete`。
- **`partial: true` 表示這是資訊不全的刪除紀錄**：被刪的訊息不在 bot 的快取裡（例如 bot 重啟前發出的），Discord 只告知訊息、頻道、伺服器的 ID，所以 `id` 與 `username` 欄是 `Unknown`、`attachments` 是空的。這不代表那則訊息沒有附件，只是**不知道**。這種紀錄適合統計「某個頻道、某段時間刪了幾則」，不能回答「誰的訊息被刪」。誰執行了刪除，兩種情況都不會記錄。
- `nick_change` 是**新增的記錄**，沒有對應的舊格式事件。它對所有成員都記錄，包含程式自己把暱稱改回去的那一次。`old_nick` 為 `null` 表示原本沒有暱稱，**欄位不存在表示變更前的狀態沒有被快取，舊值未知**。`new_nick` 為 `null` 表示暱稱被移除。
- `session_interrupted` 表示「這個 session 因為 bot 停止而被截斷」，不是使用者離開。一段完整的停留可能是 `voice_join` → `session_interrupted`，bot 重啟後再接上一個近似 session（見 [voice-session.md](voice-session.md)）。

## 4. 相容性承諾

- **舊的四個欄位**（`id`、`username`、`online`、`action`）的內容與格式不會改變，直到儲存遷移完成並另有決議（見 [ADR 0001](../adr/0001-event-log-format.md)）。
- **新欄位只往後追加**，不會調整順序或刪除。
- **已發布的 `event_type` 值不會改名、不會改變語意。**
- 可以為既有事件的 `payload` **新增**欄位（讀取者要容忍不認識的欄位）；移除或改名既有的 `payload` 欄位，必須先寫 ADR。
- 新增 `event_type` 一定要同步更新這份文件。

## 5. 已知限制

- **只記錄指定的伺服器。** 設了 `MONITOR_GUILD_ID` 時，其他伺服器（例如測試用的）的語音、訊息、reaction、刪除、暱稱與成員加入離開**全部不記錄**，也不會寫進第一個分頁與 `sessions`、`members`；沒設時記錄 bot 所在的每個伺服器（舊行為）。bot 在其他伺服器照常在線，斜線指令也照常能用，只是不記錄。**這個設定只擋住之後的事件**，已經寫進去的測試伺服器紀錄不會被刪除。私訊沒有伺服器，設定後同樣不記錄。
- **歷史資料沒有結構化欄位，補不回來。** 約 1 萬筆在結構化欄位上線之前寫入的紀錄，只有舊的四個欄位，也沒有記錄頻道。要分析請以第一筆 `event_type` 非空的列為界。
- **在 Google Sheet 上看到的 `online` 不是 bot 寫入的原始字串。** Sheets 會把看起來像日期的字串自動重新格式化（例如補空格）。要看原始值，看 bot 的 console log；分析一律用 `ts_utc`。
- **刪除未快取訊息的紀錄資訊不全**：作者與附件不明，見第 3 節的 `partial: true`（#32）。bot 一重啟快取就清空，所以重啟前發出的訊息被刪除時都是這種紀錄。
- **bot 離線期間發生的事不會被記錄**，也無法補記（見 [voice-session.md](voice-session.md) 的離線情境）。
- 語音事件只記錄**狀態改變**，不記錄靜音、開直播等。

## 6. 寫入失敗與延遲

- 任何一列寫入 Sheet 失敗（配額、網路等）只會在 console 記錄錯誤，**不會丟出例外**，也不影響該事件 handler 的其他工作（例如改回暱稱、在頻道發出刪除通知）。未處理的例外會讓整個程序崩潰，連帶讓所有進行中的語音 session 消失。所有寫入一律透過 `logEvent`。
- 每寫一列只有**一個** API 請求：試算表資訊與表頭檢查在程序生命週期內只做一次（見 #39）。
- **所有寫入都是「插入新列」**，不是寫在「下一個空列」。後者在兩個寫入同一瞬間發生時會拿到同一列、互相覆蓋，**靜默地少一列**（在測試 Sheet 上實測：同時寫 6 列只留下 2 到 3 列；改成插入後 6 列都在）。
- 因此**列的順序不保證等於事件發生的順序**，同一瞬間的列可能前後對調。**排序與計算一律用 `ts_utc`，不要依賴列的位置。**

## 7. 隱私邊界

- **不記錄訊息文字內容。** 只記錄「誰、在哪個頻道、什麼時候發了一則訊息」與其 ID。
- 會記錄使用者 ID、顯示名稱、暱稱的新舊值、被刪除訊息的附件網址、頻道 ID。
- 提供給外部 AI 分析時，應使用 ID 或代號，不使用真實名稱，且只用於自己管理、成員知情的伺服器（見 #28）。
