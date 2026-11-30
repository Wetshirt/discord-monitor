# 系統架構

這份文件是**給人讀的**：bot 由哪些部分組成、一個事件怎麼走到 Sheet、啟動與停止時發生什麼事、怎麼部署。圖用 Mermaid 寫，在 GitHub 上會直接顯示成圖。

想知道**資料的確切格式**或**行為的細節**，看 [docs/specs/](specs/)；想知道**為什麼這樣設計**，看 [docs/adr/](adr/)；想知道**領域用語與路線圖**，看 [CONTEXT.md](../CONTEXT.md)。

## 目錄

1. [一句話說明](#1-一句話說明)
2. [系統全貌](#2-系統全貌)
3. [程式怎麼分層](#3-程式怎麼分層)
4. [流程一：一個事件從 Discord 到 Sheet](#4-流程一一個事件從-discord-到-sheet)
5. [流程二：bot 啟動](#5-流程二bot-啟動)
6. [流程三：bot 停止](#6-流程三bot-停止)
7. [流程四：暱稱監控](#7-流程四暱稱監控)
8. [流程五：部署](#8-流程五部署)
9. [資料放在哪裡](#9-資料放在哪裡)
10. [可靠性設計](#10-可靠性設計)
11. [已知限制與風險](#11-已知限制與風險)

---

## 1. 一句話說明

bot 一直連著 Discord，**每發生一件值得記錄的事（有人進出語音、發訊息、刪訊息、改暱稱…），就在 Google Sheet 加一列**。語音的停留時間靠 bot 記憶體裡的 session 計算。

## 2. 系統全貌

```mermaid
flowchart LR
    subgraph users["Discord 伺服器的成員"]
        U["成員<br/>語音、訊息、reaction、暱稱"]
    end

    subgraph discord["Discord"]
        GW["Gateway<br/>即時事件 WebSocket"]
        API["REST API"]
    end

    subgraph server["自己的伺服器（2 GB 記憶體）"]
        subgraph container["Docker 容器 monitor-service"]
            BOT["node index.js<br/>（容器的 PID 1）"]
        end
        HARBOR["Harbor<br/>映像倉庫"]
    end

    SHEET[("Google Sheet<br/>事件 log、最後連線、設定")]

    subgraph dev["開發與部署"]
        DEV["開發者"]
        GH["GitHub<br/>PR、CI、Actions"]
    end

    U --> GW
    GW -- "事件" --> BOT
    BOT -- "每個事件寫一列" --> SHEET
    BOT -. "改暱稱（使用者 token）" .-> API
    DEV --> GH
    GH -- "CD：建置並推送映像" --> HARBOR
    GH -- "SSH：拉取映像並重啟容器" --> container
    HARBOR -. "映像" .-> container
```

重點：
- bot 主要**主動寫**兩個地方：Google Sheet（記錄），以及 Discord API（改暱稱，虛線表示有風險，見[第 11 節](#11-已知限制與風險)）。另外，有人刪除圖片時，bot 會在原頻道貼一則提醒。
- 容器裡**沒有資料庫**。bot 停止後，記憶體中的語音 session 就消失，所以停止與啟動時要特別處理（第 5、6 節）。

## 3. 程式怎麼分層

```mermaid
flowchart TB
    IDX["index.js<br/>建立 client、註冊事件、啟動與關閉"]

    subgraph handlers["入口：對 Discord 的反應"]
        EV["events/<br/>voiceStateUpdate、messageCreate、messageDelete、<br/>messageReactionAdd、guildMemberUpdate、interactionCreate"]
        CMD["commands/<br/>ping、mnick、who-is-online、voice-hours"]
    end

    subgraph logic["邏輯"]
        VSM["lib/utils/VoiceSessionManager<br/>語音 session（記憶體）"]
        RES["lib/utils/restoreVoiceSessions<br/>啟動時補建 session"]
        CLS["lib/utils/closeVoiceSessions<br/>關機時收尾 session"]
        SHUT["lib/common/shutdown<br/>SIGTERM 流程與逾時"]
        NAME["lib/user-name/nameMonitor<br/>改暱稱"]
    end

    subgraph logging["寫 log"]
        LOGE["lib/event-log/logEvent<br/>永遠不丟例外"]
        SF["lib/event-log/structuredFields<br/>event_type、channel_id、ts_utc、payload"]
    end

    GS["lib/google-sheet/googleSheet<br/>唯一直接跟 Google Sheets 溝通的地方"]

    IDX --> EV
    IDX --> CMD
    IDX --> RES
    IDX --> SHUT
    EV --> VSM
    EV --> LOGE
    EV --> SF
    EV --> NAME
    CMD --> NAME
    RES --> VSM
    SHUT --> CLS
    CLS --> VSM
    CLS --> LOGE
    LOGE --> GS
    CMD --> GS
```

**一條規則：所有寫 log 的地方都透過 `logEvent`。** 它會把失敗吞掉並記錄，因為沒被處理的錯誤會讓整個 bot 崩潰，記憶體裡所有 session 一起消失。

目前每個 handler 都**直接依賴** `googleSheet.js`。未來要換成資料庫，會先把這一層抽成介面（M4，#22）。

## 4. 流程一：一個事件從 Discord 到 Sheet

以「有人加入語音頻道、之後離開」為例，這也是最複雜的一個事件。

```mermaid
sequenceDiagram
    autonumber
    participant D as Discord Gateway
    participant H as voiceStateUpdate
    participant S as VoiceSessionManager
    participant L as logEvent
    participant G as googleSheet
    participant T as Google Sheet

    Note over D,T: 加入
    D->>H: 使用者進入頻道 A
    H->>S: 開始 session（記下加入時間）
    H->>G: 更新「最後連線」分頁
    H->>L: voice_join（頻道 A、UTC 時間）
    L->>G: 寫入一列
    G->>T: 一個請求（資訊與表頭已快取）

    Note over D,T: 離開
    D->>H: 使用者離開頻道
    H->>S: 結束 session，取得時長
    S-->>H: 時長與是否為近似值
    H->>G: 更新「最後連線」分頁
    H->>L: voice_leave（含時長文字）
    L->>G: 寫入一列
    G->>T: 一個請求
```

每一列同時有**舊欄位**（給人看：名稱、本地時間、文字描述）和**新欄位**（給程式與分析：事件類型、頻道 ID、UTC 時間、JSON）。格式細節見 [event-log.md](specs/event-log.md)。

其他事件的路徑相同，只是沒有 session：

| 事件 | 結果 |
|---|---|
| 發訊息 | `msg_create`（不記錄內容） |
| 加 reaction | `reaction_add` |
| 刪訊息 | `msg_delete`，每張被刪的圖片另有 `msg_delete_image`，並在原頻道貼出提醒。不在快取的訊息（例如 bot 重啟前發的）仍會記錄，但作者與附件不明 |
| 換語音頻道 | `voice_move`，session 繼續累計 |
| 改暱稱 | `nick_change`（見第 7 節） |
| 靜音、開直播等 | 不記錄 |

## 5. 流程二：bot 啟動

```mermaid
sequenceDiagram
    autonumber
    participant C as docker run
    participant N as node index.js
    participant D as Discord
    participant T as Google Sheet

    C->>N: sh -c "node scripts/deploy-commands.js && exec node index.js"
    Note right of N: 先註冊斜線指令，exec 讓 node 成為 PID 1
    par 啟動健康檢查
        N->>T: 檢查環境變數與 Sheet 連線（唯讀）
        Note right of N: 失敗就直接結束程式
    and 登入
        N->>D: login
    end
    D-->>N: ready
    N->>N: restoreVoiceSessions
    Note right of N: 掃描現在在語音頻道的人，建立近似 session，並各寫一列 session_restored
    N->>T: 讀取 Config 分頁（NICKNAME）
    N->>D: 要整個伺服器的成員名單
    N->>T: 同步 members 分頁（沒有變動就不寫）
```

**為什麼要補建 session？** bot 剛啟動時記憶體是空的，但可能已經有人在語音裡。不補的話，他們離開時只能是 `Duration: N/A`。補建的 session 起點是 bot 啟動時間，所以時長只是「至少這麼久」，會標記為近似（`approx`）。詳見 [voice-session.md](specs/voice-session.md)。

## 6. 流程三：bot 停止

部署或 `docker stop` 時：

```mermaid
sequenceDiagram
    autonumber
    participant X as docker stop
    participant N as node index.js
    participant T as Google Sheet

    X->>N: SIGTERM（因為 node 是 PID 1，直接送達）
    N->>N: 開始關機，重複的信號會被忽略
    par 每個還在語音的人，並行寫入
        N->>T: session_interrupted（使用者 A）
    and
        N->>T: session_interrupted（使用者 B）
    end
    alt 25 秒內完成
        N->>N: 關閉 Discord 連線，結束碼 0
    else 超過 25 秒
        N->>N: 記錄錯誤，結束碼 1
    end
    Note over X,N: 容器以 stop-timeout 30 啟動，Docker 在 30 秒後才會強制終止
```

**為什麼要在關機時寫紀錄？** session 只存在記憶體，bot 一停就全部消失。收尾時把「已經過的時間」寫成 `session_interrupted`，這段停留才不會憑空消失。重啟後，還在語音的人會接上新的近似 session（見上一節），兩段分開計算。

**這個流程能運作有三個前提**，缺一個就會失效：
1. node 必須是容器的主程序（PID 1），否則 `docker stop` 的信號到不了它。
2. 每次寫入要夠快：快取讓每列只要一個請求，容器的 DNS 設定避免每個請求多等 5 秒。
3. 容器的停止寬限期要比程式內的逾時長。

## 7. 流程四：暱稱監控

```mermaid
flowchart TB
    A["任何成員的暱稱改變"] --> B["寫入 nick_change<br/>含舊值與新值"]
    B --> C{"bot 自己剛改的？<br/>pendingNickChange"}
    C -- "是" --> Z["結束，不再改回去"]
    C -- "否" --> D{"新暱稱已經是<br/>想要的暱稱？"}
    D -- "是" --> Z
    D -- "否" --> E{"是被監控的人？<br/>USER_ID"}
    E -- "否" --> Z
    E -- "是" --> F["用使用者 token 呼叫 Discord API<br/>把暱稱改回去"]

    G["/mnick 指令<br/>只有 USER_ID 能用"] --> H["更新 Config 分頁的 NICKNAME"]
    H --> I["改 Discord 上的暱稱"]
```

- **記錄**對所有成員進行；**改回去**只針對被監控的那一個人。
- 改回去用的是**使用者帳號的 token**，這違反 Discord 服務條款，有帳號風險（#34）。長期方案是改用 bot 權限，但需要伺服器管理員開「管理暱稱」。
- 這個功能曾經因為 token 結尾帶了換行字元而失效（#35）。

## 8. 流程五：部署

```mermaid
flowchart TB
    A["開發：從 develop 開分支"] --> B["PR 到 develop<br/>CI 跑 lint 與測試"]
    B --> C["合併到 develop"]
    C --> D["手動觸發 CD<br/>Actions: CD Build and Deploy<br/>Branch 選 develop，環境 PROD"]

    subgraph build["Build and Push"]
        D --> E["建置映像"]
        E --> F["登入 Harbor"]
        F --> G["推送映像"]
    end

    subgraph deploy["Deploy（SSH 到伺服器）"]
        G --> H["docker pull"]
        H --> I["docker stop 舊容器，再 docker rm"]
        I --> J["docker run monitor-service<br/>restart=always、stop-timeout 30、dns 8.8.8.8 / 1.1.1.1<br/>環境變數來自 GitHub Secrets"]
    end

    J --> K["驗證：docker logs、Sheet、必要時 ps"]
```

重點：
- **部署是手動的**，不是推到 `main` 自動觸發；目前 `main` 長期落後 `develop`。
- 舊容器是 `stop` 之後**立刻 `rm`**，所以正常部署的收尾 log 會消失，證據只能看 Sheet。要看 log 就手動 `docker stop`，先不要 `rm`。
- 部署會**重啟 bot**，進行中的語音 session 會經過收尾與恢復（第 5、6 節）。
- `--stop-timeout` 與 `--dns` 只對**新建立的容器**生效。

## 9. 資料放在哪裡

| 位置 | 內容 | 生命週期 |
|---|---|---|
| **Google Sheet 第 2 個分頁** | 事件 log，每個事件一列 | 永久，**這是主要的資料** |
| Google Sheet 的 `儀表板` 分頁 | **出席月曆與時數排行**，全是公式，由 `scripts/build-dashboard.js` 建立，可隨時刪掉重建（見 [dashboard.md](dashboard.md)）。**一定在最後面**，bot 靠位置讀前兩個分頁 | 永久，但沒有任何原始資料 |
| Google Sheet 的 `sessions`、`members` 分頁 | **衍生分頁**：每次語音停留一列、使用者 ID 對應最新名稱。bot 自動建立 | 永久，但**可隨時刪除並從事件重算**（見 [derived-tabs.md](specs/derived-tabs.md)） |
| Google Sheet 第 1 個分頁 | 每次進出語音的「最後連線」 | 永久 |
| Google Sheet 的 `Config` 分頁 | 想要的暱稱 | 永久 |
| bot 記憶體 | 語音 session | **bot 停止就消失** |
| GitHub Secrets | token、金鑰、Sheet ID | 由維護者管理 |

欄位與事件類型的完整定義在 [event-log.md](specs/event-log.md)，設計理由在 [ADR 0001](adr/0001-event-log-format.md)。

## 10. 可靠性設計

這些設計都是從實際發生過的問題學來的：

| 問題 | 做法 |
|---|---|
| 寫 Sheet 失敗會讓 bot 崩潰、session 全沒 | 所有寫入透過 `logEvent`，失敗只記錄 |
| 每寫一列要 3 個請求，每個請求又慢 | 試算表資訊與表頭檢查整個程序只做一次；容器改用可用的 DNS（5 秒降到 16 毫秒） |
| 重啟後語音 session 全部消失 | 啟動時掃描補建（近似）；關機時收尾 |
| `docker stop` 的信號到不了 bot | `exec node index.js`，讓 node 成為 PID 1 |
| 環境變數結尾帶換行讓請求送不出去 | 使用前 `.trim()` |

## 11. 已知限制與風險

| 項目 | 說明 | 追蹤 |
|---|---|---|
| 使用者 token 改暱稱 | 違反 Discord 服務條款，帳號有被停權風險 | #34 |
| 刪除未快取訊息資訊不全 | bot 重啟前發出的訊息被刪除時，只知道頻道與訊息 ID，作者與附件不明（Discord 不提供）；誰執行了刪除也不會記錄 | #32 |
| bot 離線期間的事 | 完全不會被記錄，也無法補記 | [voice-session.md](specs/voice-session.md) |
| 換頻道只有單元測試 | 伺服器只有一個語音頻道，無法實測 | #17 |
| 歷史資料沒有頻道 | 約 1 萬筆舊紀錄補不回來 | [event-log.md](specs/event-log.md) |
| 語音 session 在記憶體 | bot 被強制終止（SIGKILL、當機）時沒有收尾紀錄 | [voice-session.md](specs/voice-session.md) |
| 主機資源 | 2 GB 記憶體、沒有 swap，同機還有其他服務與 Harbor | — |

接下來的方向（儲存抽象、遷移到資料庫、視覺化與 AI 分析）見 [CONTEXT.md](../CONTEXT.md) 的路線圖。
