# Discord Monitor

一個 Discord bot：把伺服器裡發生的事（語音進出、訊息、reaction、刪除、暱稱變更）**一件事一列**記錄到 Google Sheet，之後可以查看、分析，也預計接上 AI。

> A Discord bot that logs voice activity, messages, reactions, deletions and nickname changes to a Google Sheet, one structured row per event.

## 它記錄什麼

| 事件 | 記錄 |
|---|---|
| 加入、離開、換語音頻道 | 時間、頻道，離開時含停留時長 |
| bot 停止時還在語音的人 | 已經停留多久（不會憑空消失） |
| 發送訊息、加 reaction | 誰、哪個頻道、哪則訊息（**不記錄訊息內容**） |
| 刪除訊息與圖片 | 誰、哪個頻道、附件網址 |
| 暱稱變更 | 舊暱稱與新暱稱 |

每一列都有「給人看」的欄位（名稱、本地時間、文字描述）和「給程式看」的欄位（事件類型、頻道 ID、UTC 時間、JSON）。詳見[資料格式規格](docs/specs/event-log.md)。

斜線指令（名稱是英文、說明是中文，**回覆都只有下指令的人看得到**，除了 `/ping` 以外只有 `USER_ID` 那位能用）：

| 指令 | 用途 |
|---|---|
| `/ping` | 確認 bot 還活著 |
| `/who-is-online` | 查看現在誰在語音頻道、在哪個頻道、已停留多久 |
| `/voice-hours` | 語音時數排行。可選期間（本週、上週、近 30 天、全部，一週從週一算起、台灣時間）與某一位成員 |

另外，Google Sheet 裡有一個 **`儀表板`** 分頁：**出席月曆**（哪些人在哪幾天進過語音頻道，依出席天數排序，連從沒來過的人也列出）加上語音時數排行，用下拉選單換條件。怎麼建立見 [docs/dashboard.md](docs/dashboard.md)。
| `/mnick` | 設定想要的暱稱，被改掉時自動改回來 |

## 文件導覽

| 想知道 | 看這裡 |
|---|---|
| 系統怎麼運作（附圖：架構、事件流程、啟動、停止、部署） | [docs/Architecture.md](docs/Architecture.md) |
| 儀表板怎麼看、怎麼建立 | [docs/dashboard.md](docs/dashboard.md) |
| 資料的確切格式、每種事件的欄位 | [docs/specs/event-log.md](docs/specs/event-log.md) |
| 語音停留如何計算、重啟與停止時會發生什麼 | [docs/specs/voice-session.md](docs/specs/voice-session.md) |
| 為什麼這樣設計 | [docs/adr/](docs/adr/) |
| 專案是什麼、領域用語、路線圖 | [CONTEXT.md](CONTEXT.md) |
| 開發流程與注意事項（給 AI 與開發者） | [CLAUDE.md](CLAUDE.md) |

## 快速開始

需要 **Node.js 18 以上**（正式環境使用 `node:18.20.2`）。

```bash
npm install
cp .env.example .env     # 然後填入下面的值
npm start                # 啟動 bot
```

`npm run start:prod` 會先註冊斜線指令再啟動 bot（Docker 容器用的就是這個順序）。

### 環境變數（`.env`）

| 變數 | 必填 | 說明 |
|---|---|---|
| `DISCORD_TOKEN` | ✅ | bot 的 token |
| `CLIENT_ID` | ✅ | Discord 應用程式 ID（註冊斜線指令用） |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | ✅ | Google 服務帳號 email |
| `GOOGLE_PRIVATE_KEY` | ✅ | 服務帳號私鑰（換行寫成 `\n`） |
| `GOOGLE_SHEET_ID` | ✅ | 試算表 ID |
| `USER_ID` | ✅ | 被監控、可使用 `/mnick` 與 `/who-is-online` 的使用者 ID。**沒設定 bot 會在啟動檢查時直接結束** |
| `NICKNAME` | | 想要的暱稱（`Config` 分頁沒有時的備用值） |
| `MONITOR_GUILD_ID` | | 只記錄這一個伺服器的 ID。**沒設定就記錄 bot 所在的每個伺服器**。bot 同時在測試用伺服器時請設定。CD 會從 GitHub Secret `GUILD_ID` 帶進來；斜線指令的註冊腳本用的是另一個變數 `GUILD_ID`（兩者通常是同一個值） |
| `USER_TOKEN` | | 只有「暱稱被改掉時自動改回去」會用到。這是**使用者帳號**的 token，違反 Discord 服務條款、有帳號風險（見 [#34](https://github.com/Wetshirt/discord-monitor/issues/34)）。不設定這個功能就無法使用，其他功能不受影響 |

> ⚠️ 貼上 token 或金鑰時**不要帶換行或空白**。程式會 `trim`，但養成習慣可以少很多麻煩。

### Google Sheet 要準備好

把試算表分享給服務帳號 email（編輯者），並建立三個分頁：

| 分頁 | 表頭（第一列） |
|---|---|
| 第 1 個 | `id`、`username`、`lastConnect` |
| 第 2 個（事件 log） | `id`、`username`、`online`、`action`。結構化欄位（`event_type` 等）bot 會自動補在後面 |
| 名為 `Config` | `Key`、`Value` |

### 註冊斜線指令

```bash
node scripts/deploy-commands.js   # 全域指令，第一次或指令有變動時執行
```

## 開發

```bash
npm test          # Jest
npm run lint      # ESLint
```

流程：先有 issue → 從 `develop` 開分支 → TDD → PR 到 `develop`。規則與注意事項見 [CLAUDE.md](CLAUDE.md)。

## 部署

用 Docker 部署。映像由 GitHub Actions 建置並推到自架的 Harbor，再透過 SSH 在伺服器上啟動容器 `monitor-service`。部署是**手動觸發** `CD (Build and Deploy)`，分支選 `develop`。流程圖見 [docs/Architecture.md](docs/Architecture.md#8-流程五部署)。

自己用 Docker 跑：

```bash
docker build -t discord-monitor .
docker run -d --name monitor-service --restart=always --stop-timeout 30 \
  -e DISCORD_TOKEN=... -e CLIENT_ID=... \
  -e GOOGLE_SERVICE_ACCOUNT_EMAIL=... -e GOOGLE_PRIVATE_KEY=... -e GOOGLE_SHEET_ID=... \
  -e USER_ID=... \
  discord-monitor
```

`--stop-timeout 30` 讓 bot 有時間在停止前記錄還在語音裡的人。容器啟動時會先註冊斜線指令，再執行 bot。

## 疑難排解

| 狀況 | 做法 |
|---|---|
| 啟動就結束，log 說缺少環境變數 | 檢查上面表格的必填變數，特別是 `USER_ID` |
| bot 沒有下線 | `node logout.js` |
| 暱稱沒有被改回去 | 看 log 的 `[Nickname Monitor]`；`USER_TOKEN` 失效或沒設定都會這樣 |
| 想知道某次停止時有沒有收尾 | 手動 `docker stop monitor-service`，**先不要 `docker rm`**，再看 `docker logs monitor-service` |

## 路線圖

近期：資料層抽象 → 遷移到資料庫 → 視覺化圖表 → AI 分析。細節與進度見 [CONTEXT.md](CONTEXT.md) 與 GitHub 的 milestones。
