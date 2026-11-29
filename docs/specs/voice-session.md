# Voice Session 規格

語音 session 的行為定義。目前只涵蓋「bot 重啟時當下已在語音的人」（issue #15），換頻道（#17）已補上，SIGTERM 收尾由 #16 補上，完整版由 #20 整理。

## 定義

- **session**：從使用者加入語音頻道，到離開語音頻道為止。
- session 只存在 bot 的記憶體中，bot 重啟後會消失。
- 時長由 session 開始與結束時間推算，是衍生資料，不屬於原始事件。

## 情境

| 情境 | 結果 |
|---|---|
| bot 運作期間加入，之後離開 | 精確時長，例如 `Duration: 1 小時 0 分鐘 0 秒` |
| 沒有 session 的人離開（例如 bot 啟動後才發現、或掃描時不在語音） | `Duration: N/A` |
| bot 啟動（`ready`）時已在語音頻道的人 | 以 **bot 啟動時間**為起點建立 session，標記為近似 |
| 近似 session 離開 | `Duration: 0 小時 12 分鐘 0 秒 (approx, bot restarted)`，`payload` 含 `approx: true` |
| 已經有 session 的人再被掃描到（例如重新連線後 `ready` 再次觸發） | 不覆蓋，保留真實的開始時間 |
| bot 收到 SIGTERM／SIGINT（部署、停止容器） | 對每個仍在語音頻道且有 session 的人寫入 `session_interrupted`（含已經過的時長與 `reason: "bot_shutdown"`），session 結束，然後關閉連線並結束程序 |
| 收尾超過 25 秒（容器以 `--stop-timeout 30` 啟動，Docker 在 30 秒後會強制終止） | 記錄錯誤、不再等待，直接結束，結束碼 1 |
| bot 重啟後，上述的人還在語音頻道裡 | 依上一列規則建立近似 session；重啟前那一段由 `session_interrupted` 記錄，**兩段分開計算**，中間 bot 離線的幾秒會遺失 |
| 近似 session 結束後，同一個人再加入並離開 | 精確時長，不帶近似標記 |
| 換頻道（從頻道 A 到頻道 B） | 寫入 `voice_move`，**同一個 session 繼續累計**，離開時的時長包含換頻道前的時間；近似 session 換頻道後仍然是近似 |
| 同一頻道內的狀態變化（靜音、開直播等） | 不產生事件，session 不受影響 |

## 近似值的語意

近似時長代表「**至少**這麼久」：真實的加入時間早於 bot 啟動時間，所以實際時長 ≥ 記錄值。分析時用 `payload.approx` 判斷，不要解析 `action` 文字。

## 掃描的資料來源

使用 `guild.voiceStates.cache`，以 `voiceState.id`（使用者 ID）為鍵，不依賴 `member`，因為啟動時成員不一定已在快取中。不特別排除其他機器人帳號，與加入、離開的處理一致。
