# Project Context: Discord Monitor

## Overview
`discord-monitor` is a Discord bot that records what happens on a server (voice activity, messages, reactions, deletions, nickname changes) into a Google Sheet, so the data can be viewed, analysed and, later, handed to an AI. It is maintained by one person and developed with AI assistance.

For how the pieces fit together see [docs/Architecture.md](docs/Architecture.md). For the exact data and behaviour contracts see [docs/specs/](docs/specs/). For why things are the way they are see [docs/adr/](docs/adr/).

## Core Purpose
- **Record**: every relevant Discord event becomes one row, with a stable ID-based identity and a UTC timestamp.
- **Understand**: answer questions such as "who was in which channel", "weekly voice hours per person", "which hours are busiest", "who changed their nickname", "what was deleted".
- **Keep the raw events**: durations and sessions are derived from events, never stored as facts.

## Tech Stack
- **Runtime**: Node.js 18 (the production image is `node:18.20.2`).
- **Discord**: `discord.js` v14.
- **Storage**: Google Sheets via `google-spreadsheet` v4 and `google-auth-library`. A database is deliberately deferred (see [ADR 0003](docs/adr/0003-sheet-first-analytics.md)).
- **Tests**: Jest. **Lint**: ESLint.
- **Deployment**: Docker image built by GitHub Actions, pushed to a self-hosted Harbor registry, run on one server.
- **Utilities**: `axios` (nickname change), `dotenv`.

## Project Structure
- `index.js`: entry point. Creates the client, registers event handlers, restores voice sessions on `ready`, handles SIGTERM/SIGINT.
- `events/`: one handler per Discord event (`voiceStateUpdate`, `messageCreate`, `messageDelete`, `messageReactionAdd`, `guildMemberUpdate`, `interactionCreate`).
- `commands/`: slash commands (`ping`, `mnick`, `who-is-online`, `voice-hours`). A command file holds its name, description, options and `execute`; the registration payload is generated from these files by `lib/common/commands.js`.
- `lib/event-log/`: `logEvent` (the only way to write a log row), `buildStructuredFields`, and the derived tabs: `logSession` / `buildSessionRow` (the `sessions` tab) and `trackMember` and the roster sync (the `members` tab, which lists everybody on the server). See `docs/specs/derived-tabs.md`.
- `lib/google-sheet/`: everything that talks to Google Sheets.
- `lib/utils/`: `VoiceSessionManager`, `restoreVoiceSessions`, `closeVoiceSessions`, `voiceHours` (period ranges, summing and formatting for `/voice-hours`), time utilities.
- `lib/common/`: date formatting, startup health check, graceful shutdown.
- `lib/user-name/`: changing a member's nickname through the Discord API.
- `scripts/`: registers slash commands; `pull-history.js` (pulls the chat history onto the maintainer's computer for analysis, see `docs/specs/history-pull.md`, not part of the bot); `run-analysis.js` (runs a repeatable analysis on the event log and keeps a private result file, see `docs/specs/analytics.md`); `check-voice-quality.js` (read-only check of how well the voice events hang together, see `docs/specs/voice-quality.md`); and the dashboard: `build-dashboard.js` (builds the `儀表板` tab) and `check-dashboard.js` (recomputes everything from the raw data and compares). See `docs/dashboard.md`.
- `logout.js`: helper that logs the bot in and straight out, for when it does not go offline by itself.
- `docs/`: `Architecture.md`, `specs/` (behaviour contracts), `adr/` (decisions).
- `tests/`: Jest tests.

## Domain Language
- **Event**: something that happened on Discord that we record (a join, a deleted message…). Each has an `event_type`.
- **Log row**: one row in the log sheet. Has the *legacy columns* (`id`, `username`, `online`, `action`) and the *structured fields*.
- **Structured fields**: `event_type`, `channel_id`, `ts_utc`, `payload`. Added next to the legacy columns; see ADR 0001.
- **Dual-write**: writing both the legacy columns and the structured fields for the same event, with the legacy columns unchanged.
- **Session**: one stay in a voice channel, from joining to leaving. Kept in memory, keyed by user ID. Moving between channels does not end it.
- **Approximate session**: a session that started at a bot restart instead of the real join time. Its duration means "at least this long" and is flagged with `approx`.
- **Interrupted session**: a session cut short because the bot is shutting down. Recorded as `session_interrupted`.
- **Monitor**: the bot listening to Discord events and recording them.
- **Monitored user**: the one account (`USER_ID`) whose nickname the bot changes back.
- **Slash command**: Discord's interaction model for controlling the bot.

## Guiding Principles
- **Raw events are the truth.** Derived values (durations, "who is where now") are computed from events, not stored.
- **Identify by ID, order by UTC.** Names and local time strings are for humans only.
- **Never lose the process.** A failed write is logged, never thrown; an unhandled rejection kills every in-memory session. All writes go through `logEvent`.
- **The bot does not collect message text.** (Analysing chat content is a separate local script, see ADR 0004.)
- **Data that is not collected today can never be recovered.** Prefer recording more structure early.
- **Behaviour changes update the spec in the same PR.**

## Roadmap
Tracked as GitHub milestones. Done: slash commands, nickname monitoring, dynamic config from the `Config` sheet, startup health check, structured event log (M1), voice session fixes (M2, in observation: #18).

Analysis stays in Google Sheets for now ([ADR 0003](docs/adr/0003-sheet-first-analytics.md)): the bot keeps a few derived tabs, and two outputs read them, Discord slash commands (private replies, maintainer only) and a Sheet dashboard.

| Milestone | Goal | Status |
|---|---|---|
| M1 Structured events | Structured fields on every event, dual-write | Done |
| M2 Voice session fixes | Restart recovery, shutdown wrap-up, moves | Done, observing (#18) |
| M3 Specs and process | Specs, ADRs, `CLAUDE.md`, architecture doc | Done |
| M4 Data foundation and commands | `session_restored` event, `sessions` and `members` tabs, then `/voice-hours`, `/who-is-online` and the other questions as commands | Next |
| M5 Sheet dashboard and AI access | Dropdown controls, formulas, charts created through the Sheets API; a de-identified read-only tab for AI | In progress: the dashboard (#26) is built, then #27 and #28 |
| M6 訊息內容分析 | 獨立腳本在維護者電腦上拉歷史訊息、換代號、送 AI 分析，結果只有維護者看得到；bot 本身仍不記錄文字（[ADR 0004](docs/adr/0004-message-content-analysis.md)） | 規劃中（#59、#60、#61、#63、#64） |
| M7 Social Observatory 分析基礎 | 可重複執行的分析：先做語音資料品質檢查，再做不需要內容的分析；結果分三層存取（[ADR 0005](docs/adr/0005-three-access-tiers.md)），目前只做私人層 | 規劃中（#65、#66、#67） |
| Deferred | Database, Grafana, storage abstraction (#22, #24, #25). Revisit when the triggers in ADR 0003 happen | Not planned |

Open risks and known gaps: #32 (a delete of an uncached message is logged, but without author or attachments), #34 (nickname changing uses a user-account token, which Discord's terms forbid).
