# Voice Session 規格

定義「一次語音停留」如何被追蹤、時長怎麼算、以及 bot 重啟或停止時會發生什麼。事件格式見 [event-log.md](event-log.md)。

## 1. 定義

- **session**：從使用者加入語音頻道，到離開語音頻道為止的一段停留。
- session 以**使用者 ID** 為鍵，存在 bot 的**記憶體**中。bot 停止後就消失。
- 一個使用者同一時間只會有一個 session。
- **時長是衍生資料**：由 session 的開始與結束時間推算，不屬於原始事件。

### 狀態

```mermaid
stateDiagram-v2
    [*] --> 未追蹤
    未追蹤 --> 追蹤中: 加入語音頻道
    未追蹤 --> 近似追蹤中: bot 啟動時已在語音頻道
    追蹤中 --> 追蹤中: 換頻道
    近似追蹤中 --> 近似追蹤中: 換頻道
    追蹤中 --> 未追蹤: 離開（精確時長）
    近似追蹤中 --> 未追蹤: 離開（近似時長）
    追蹤中 --> 未追蹤: bot 收到 SIGTERM（session_interrupted）
    近似追蹤中 --> 未追蹤: bot 收到 SIGTERM（session_interrupted）
```

「未追蹤」包含兩種：使用者不在語音頻道，或使用者在頻道但 bot 不知道他何時加入（見第 3 節）。

## 2. 正常運作期間

| 情境 | 結果 |
|---|---|
| 加入語音頻道 | 寫入 `voice_join`，開始 session |
| 離開語音頻道 | 寫入 `voice_leave`，**精確時長**，例如 `Duration: 1 小時 0 分鐘 0 秒`，session 結束 |
| 換頻道（A 到 B） | 寫入 `voice_move`，**同一個 session 繼續累計**。之後離開的時長包含換頻道前的時間 |
| 同一頻道內的狀態變化（靜音、關麥克風、開直播、開鏡頭） | 不產生事件，session 不受影響 |
| 沒有 session 的人離開 | 寫入 `voice_leave`，`Duration: N/A` |

換頻道不更新第一個分頁的「最後連線」，因為使用者一直是連線狀態。

## 3. bot 啟動（含重啟）

bot 剛啟動時記憶體是空的，但可能已經有人在語音頻道裡。

| 情境 | 結果 |
|---|---|
| `ready` 時，使用者已在語音頻道 | 以 **bot 啟動時間**為起點建立 session，標記為**近似**，並寫入一列 `session_restored`（含當下頻道），讓「現在誰在哪」在重啟後仍能從事件推算 |
| 近似 session 離開 | `Duration: 0 小時 12 分鐘 0 秒 (approx, bot restarted)`，`payload` 含 `approx: true` |
| 近似 session 換頻道後離開 | 仍然是近似 |
| 近似 session 結束後，同一個人再加入並離開 | 精確時長，**不帶**近似標記。近似只作用於那一次 session |
| 掃描時使用者已有 session（防禦性設計） | 不覆蓋，保留真實的開始時間，也**不寫** `session_restored` |
| 寫入 `session_restored` 失敗或很慢 | 只記錄錯誤。session 在寫入之前就已登記，不受影響 |

### 近似值的語意

近似時長代表「**至少**這麼久」：真實的加入時間早於 bot 啟動時間，所以實際時長 ≥ 記錄值。分析時用 `payload.approx` 判斷，**不要解析 `action` 文字**。

### 掃描的資料來源

使用 `guild.voiceStates.cache`，以 `voiceState.id`（使用者 ID）為鍵，**不依賴 `member`**，因為啟動時成員不一定已在快取中。不特別排除其他機器人帳號，與加入、離開的處理一致。

## 4. bot 停止（部署、停止容器）

| 情境 | 結果 |
|---|---|
| 收到 SIGTERM 或 SIGINT | 對每個仍在語音頻道且有 session 的人寫入 `session_interrupted`（含當下頻道、已經過的時長、`reason: "bot_shutdown"`），session 結束，然後關閉 Discord 連線並以 0 結束 |
| 各人的寫入 | **並行**送出 |
| 收尾超過 25 秒 | 記錄錯誤、不再等待，直接結束，結束碼 1 |
| 重複收到信號 | 只處理第一次 |
| 沒有人在語音 | 什麼都不寫，直接結束 |

容器以 `--stop-timeout 30` 啟動，Docker 在 30 秒後才會強制終止，所以程式內的 25 秒逾時要比它早。收尾能運作的前提是 node 是容器的主程序（PID 1），見 `Dockerfile` 的 `exec`。

### 重啟前後的兩段

bot 重啟後，仍在語音頻道的人會依第 3 節建立**新的近似 session**。所以一段實際的停留，在資料裡會是：

```
voice_join ──────────► session_interrupted      （重啟前，時長精確到關機那一刻）
                          （bot 離線的幾秒：遺失）
                       近似 session ──────────► voice_leave（approx）
```

兩段**分開計算**，中間 bot 離線的時間不會被補上。

## 5. bot 離線期間發生的變化

bot 沒有在運作時，Discord 的事件不會被記錄，也沒有辦法補記。

| 離線期間發生的事 | 結果 |
|---|---|
| 有人加入，bot 啟動時還在語音 | 依第 3 節建立近似 session，起點是 bot 啟動時間，**加入的真實時間不明** |
| 有人離開 | 沒有任何紀錄。重啟前的 session 若有正常收尾，已經有 `session_interrupted`；若是強制終止，這段時間完全遺失 |
| 有人加入又離開 | 完全看不到 |
| bot 被強制終止（SIGKILL、當機、主機斷電） | **沒有** `session_interrupted`。重啟後仍在語音的人走近似 session；已離開的人沒有紀錄 |

## 6. 未驗證的風險

- **Discord 連線在 bot 運作中短暫中斷。** discord.js 通常會自動重連並補送錯過的事件，但我們沒有實測過。如果期間錯過了某個人的離開事件，他的 session 會留在記憶體裡；下一次他加入時，會以新的加入時間覆蓋掉舊的 session，那次離開的紀錄與時長就遺失了。
- **換頻道**（`voice_move`）只有單元測試覆蓋。這個伺服器只有一個語音頻道，無法在正式環境實測，之後有機會時在 Sheet 找 `event_type = voice_move` 補驗。
