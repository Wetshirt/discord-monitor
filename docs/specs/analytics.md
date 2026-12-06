# 分析引擎規格（`scripts/run-analysis.js`）

把一個分析寫成可重複執行的程式，輸出**結果檔**。決策見 [ADR 0005](../adr/0005-three-access-tiers.md)（三層存取）與[架構評估](../assessments/social-observatory-architecture.md)。目前只有一個分析：`activity-trend`。

## 怎麼用

```bash
node scripts/run-analysis.js activity-trend           # 只印摘要，不存檔
node scripts/run-analysis.js activity-trend --save    # 另外存到 data/analytics/（不進 git）
```

- 需要 `MONITOR_GUILD_ID` 與 Google 的環境變數；**只讀 Sheet**（與 [voice-quality.md](voice-quality.md) 相同的讀取層）。
- 印出的摘要只有數字與日期，**沒有任何 ID 或名稱**。成員（用 ID）只在存下來的結果檔裡。
- 結果檔放在 `data/analytics/`，被 `.gitignore` 擋住（有測試）。

## 結果檔

| 欄位 | 說明 |
|---|---|
| `research_id` | `<分析>-v<分析版本>-<資料版本>`，例如 `activity-trend-v1-c12c39e70447` |
| `dataset_version` | 12 個十六進位字元：用到的事件（類型、人、時間、頻道、伺服器）排序後的雜湊。資料變了版本就變；它是雜湊，看不出是誰 |
| `analysis_version` | 計算方式改變時要升 |
| `period` | 資料涵蓋的時間（UTC），第一筆到最後一筆事件 |
| `metric_definition` | 結果裡每個數字的意思 |
| `sample_size` | 事件數、加入數、訊息數、略過的其他伺服器的事件數 |
| `result` | 分析本身的結果 |
| `quality` | 各品質時期的判斷（見下） |
| `limitations` | 這份結果**不能**拿來做什麼 |
| `hypotheses` | 對人的推論。**一律標 `status: "hypothesis"`，必須有 `source` 與 `confidence`，缺了就拒絕產生結果** |
| `tier` | 一律 `private`（只有維護者看得到） |
| `generated_at_utc` | 產生時間，**由呼叫者給**；其他欄位不含時鐘或隨機，所以同樣的資料重跑結果完全相同 |

- 識別一律用 **ID**，不依賴名稱；時間一律 UTC，日期是台北時間（UTC+8，沒有日光節約）。
- **結果檔不含訊息內容。**

## 離開事件可不可信（`assessPeriods`）

時長、共同在線、同時在線、群體活動規模都依賴**離開**事件。每個品質時期（見 voice-quality.md）用**自己的數字**判斷，不寫死日期：

| 條件 | 判為不可信 |
|---|---|
| 離開 ÷ 加入 | 低於 90% |
| 重複加入 ÷ 加入 | 高於 5% |
| 加入少於 30 次 | 仍會判斷，但標「事件太少，只供參考」 |

- 理由：加入時這個人還在語音，代表中間的離開沒收到；每丟一個離開就多一個重複加入。
- 實測（正式資料）：2026-05-10 到 2026-11-29 那段被判為不可信（離開 548、加入 935、重複加入 41.4%），與根因分析一致，見 [voice-quality-findings-2026-12-01.md](../assessments/voice-quality-findings-2026-12-01.md)。
- **時長類分析必須排除被判為不可信的時期**，並在 `limitations` 寫明。加入與訊息不依賴離開，不受影響。

## `activity-trend`：活躍度趨勢

只用 `voice_join` 與 `msg_create`。**離開、中斷、補建、換頻道、reaction 都不使用**（有測試：加入這些事件，結果完全不變）。

| 欄位 | 定義 |
|---|---|
| `result.days[]` | 從第一天到最後一天**每一天都有**，沒有活動的日子是 0（讓安靜的一段看得出來是安靜） |
| `voiceJoins` | 當天的 `voice_join` 次數 |
| `voiceMembers` | 當天至少加入語音一次的不同成員數 |
| `messages` | 當天的 `msg_create` 次數（機器人的訊息不記錄） |
| `messageAuthors` | 當天至少發言一次的不同成員數 |
| `result.members[]` | 每個成員的 `voiceDays`（有加入語音的不同日數）與 `messageDays`（有發言的不同日數），依 `voiceDays`、`messageDays` 由多到少，同數時依 ID，順序固定 |

- 只算被監控伺服器（`MONITOR_GUILD_ID`）的事件；舊格式沒有伺服器資訊的列照算。其他伺服器的事件不算，並記在 `sample_size.otherServersLeftOut`。
- 時間讀不出來的列略過。

## 已知限制

- 事件 log 從 2025-06 才開始；更早的訊息只在 Discord，這個分析沒有涵蓋。
- 品質判斷的樣本小（例如新版期間）時只供參考。
- 結果是私人層；要給其他成員看的內容要另走 ADR 0005 的放行步驟，**目前沒有**。
