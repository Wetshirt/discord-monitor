# Event Log 規格

事件資料的長期資料契約。涵蓋語音事件（#12）與其餘事件（#13），完整版由 #19 整理。

## 雙寫期間的格式

log 分頁（Sheet 第二個分頁）每個事件一列。舊欄位保持不變，新欄位附加在其後：

| 欄位 | 類型 | 說明 |
|---|---|---|
| `id` | 舊 | 使用者 ID |
| `username` | 舊 | 顯示名稱（暱稱優先） |
| `online` | 舊 | zh-TW 本地時間字串（Asia/Taipei），僅供人閱讀 |
| `action` | 舊 | 自由文字描述，語音離開時含時長 |
| `event_type` | 新 | 事件類型列舉值，見下表 |
| `channel_id` | 新 | 事件發生的頻道 ID |
| `ts_utc` | 新 | 事件發生時間，UTC ISO 8601（例如 `2026-05-09T08:00:00.000Z`） |
| `payload` | 新 | JSON 字串，各事件特有資訊 |

規則：

- `online` 與 `ts_utc` 由同一個時間點產生，兩者必定對應同一瞬間。
- 識別使用者與頻道一律用 ID，名稱會改變，不作為識別。
- 缺少新欄位時，bot 會自動把缺的欄位追加到表頭尾端；既有欄位的順序與內容不會被改動。
- 若新欄位無法建立，仍會寫入舊格式的那一列，並在 console 記錄錯誤。雙寫不得影響舊紀錄。
- 時長屬於**衍生資料**，不放進 `payload`，只存在舊的 `action` 文字中，之後由事件重新計算。

## 事件類型

`payload` 一律含 `guild_id`，下表只列各事件額外的欄位。

| `event_type` | 觸發 | `channel_id` | `payload` 額外欄位 | 舊的 `action` |
|---|---|---|---|---|
| `voice_join` | 使用者加入語音頻道 | 加入的頻道 | 無 | `enter channel` |
| `voice_leave` | 使用者離開語音頻道 | 離開的頻道 | `approx?: true` | `leave channel (Duration: …)` |
| `voice_move` | 使用者從一個語音頻道換到另一個 | **換過去的目標頻道** | `from_channel_id`（來源頻道） | `move channel`（新增，沒有對應的舊格式） |
| `session_interrupted` | bot 關閉（SIGTERM／SIGINT）時，每個仍在語音頻道且有 session 的人 | 他當下所在的頻道 | `reason: "bot_shutdown"`、`approx?: true` | `session interrupted: bot shutdown (Duration: …)` |
| `msg_create` | 使用者發送訊息（機器人略過） | 訊息所在頻道 | `message_id` | `message` |
| `reaction_add` | 使用者加上 reaction（機器人略過） | 訊息所在頻道 | `message_id`、`emoji`、`emoji_id?`（自訂表情才有） | 表情名稱 |
| `msg_delete` | 訊息被刪除 | 訊息所在頻道 | `message_id`、`attachments: [{ url, content_type }]` | `Message deleted` |
| `msg_delete_image` | 被刪除訊息中的每一張圖片 | 訊息所在頻道 | `message_id`、`url` | `deleted image: <url>` |
| `nick_change` | 任何成員的伺服器暱稱改變 | 無（空白） | `old_nick?`、`new_nick` | `nickname change: <舊> -> <新>` |

說明：

- `approx: true` 只出現在 bot 重啟後才開始追蹤的 session 離開時，表示相關時長只是近似值（見 `voice-session.md`）。一般離開沒有這個欄位。
- 一則被刪除的訊息只會有**一列** `msg_delete`；每張圖片另外一列 `msg_delete_image`。統計「刪除幾則訊息」只數 `msg_delete`。
- `nick_change` 是新增的記錄，沒有對應的舊格式事件，對所有成員都記錄，包含程式自己把暱稱改回去的那一次。`old_nick` 為 `null` 表示原本沒有暱稱，**欄位不存在表示變更前的狀態沒有被快取，舊值未知**。`new_nick` 為 `null` 表示暱稱被移除。
- `voice_move` 的 `channel_id` 放**目標頻道**，來源放 `payload.from_channel_id`。這樣取每個人**最新一筆語音事件**的 `channel_id`，就能知道他現在在哪個頻道（加入是進入的頻道、換頻道是目標頻道、離開則表示已不在任何頻道）。
- 同一個頻道內的狀態變化（靜音、關麥克風、開直播、開鏡頭）不會產生事件。
- 刪除未快取訊息的缺口見 #32。

## 寫入失敗

任何一列寫入 Sheet 失敗（配額、網路等）只會在 console 記錄錯誤，不會丟出例外，也不影響該事件 handler 的其他工作（例如改回暱稱、在頻道發出刪除通知）。未處理的例外會讓整個程序崩潰，連帶讓所有進行中的語音 session 消失。

## 隱私邊界

不記錄訊息文字內容。
