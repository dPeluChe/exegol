# App platform, data and diagnostics

> Architecture reference, moved out of `CLAUDE.md` on 2026-12-18 so sessions load it only when they need it.
> Index: [CLAUDE.md](../../CLAUDE.md#architecture). Keep it current in the PR that changes the subsystem.

## Rust native module

- `processing/strip_ansi.rs` — ANSI stripper with memchr fast path
- `processing/status_parser.rs` — `AgentOutputStream` class, zero-alloc case-insensitive matching
- `processing/osc_notify.rs`, `status_matchers.rs`: OSC-777 signal parsing, status matchers
- `search/`: fuzzy file finder + grep
- `git/` — worktree, diff, oplog, repo info via git2
- `tasks.rs`: `*Async` variants (napi `AsyncTask`, libuv pool) of the git and search calls the main process polls
- 72 `#[test]` functions. `rust-toolchain.toml` pins the compiler for every machine and CI (rustup installs it by itself); `rust-version` in `Cargo.toml` is the oldest that builds. CI runs `cargo fmt --check` and clippy with warnings as errors
- `revert_to_snapshot` checks that the index is free and locks the branch before the first file, and moves the branch last: a repository in use is refused with nothing changed

## tRPC over IPC

43 routers in main process (`ipc/router.ts`), renderer calls via `window.api.trpc.invoke` (`lib/trpc-client.ts`: errors come back without Electron's "Error invoking remote method" prefix and with the tRPC `code`, carried in the error name)

## Push-first

`broadcastAgentStatus()` IPC events, polling reduced to 30s fallback. `syncFromDb` keeps unchanged agent objects (and the state); read a slice with `useProjectAgents` or a `useShallow` selector, not the whole `agents` map; app-wide hooks live in `AppEffects` (`App.tsx`), not in App

## Structured errors

(T80): `ExegolError` → `TransientError` / `PermanentError` / `TimeoutError` hierarchy with `cause` chain. `isTransient()` type guard. `withRetry()` helper retries only on transient errors with exponential backoff (1s base, max 3). MCP disconnect and scoring API errors classified as transient.

## Paths

main uses `node:path`; what handles a path as text, or two spellings of one folder (a shell's `C:/x`, the app's `C:\x`), uses `packages/shared/src/lib/paths.ts` (`pathBase`, `pathParent`, `samePath`, `isUnderPath`, `pathBelow`), never `split("/")` or `startsWith("/")`

## Usage ledger

`tokens/usage-import.ts` (`scheduleUsageImport`, 90 s after start then every 30 min) imports Claude Code and Codex logs into `token_usage` with cache tokens and `cost_source`; an unknown model is `unpriced` with null cost (`priceFor` returns null), an unknown version of a Claude family takes its newest listed price. `claudeCost` prices a usage block (5 min and 1 h cache writes, the read share per model, Haiku 5.5's long prompt price); `<session>/subagents/*.jsonl` is read too. `tokenUsage.usage` aggregates by project, session, CLI and model (`tokens/usage-aggregation.ts`). What one agent spent (History, the parallel-run comparator, Scoring's average, `pipelineRunCost`) comes from `usageByAgent` (`db/queries/session-usage.ts`), joined when read: `token_usage.session_id` is the CLI's session, a resume is a new `agents` row on that same session, so a record belongs to the last run started before it and counts once; records from before the first run are left out. Claude's `/clear` moves a running agent to a new session: the trigger `trg_agents_past_session` keeps the one it left in `agent_past_sessions`, for every writer of `claude_session_id`. Codex stores one running total per session, so a resumed one shows it all on its last run. The comparator imports first when the last import is over a minute old (`refreshUsage`; never before the first one); the rest wait for the next one. An import or scan that wrote rows runs `onUsageChanged`: `checkAllBudgets` and `checkUsageLimits` (monthly USD per CLI in settings, `tokens/usage-limits.ts`) notify at 80% and 100% (`limitThreshold`), and `tokenUsage:updated` refreshes the Usage page, which does not poll

## Release notes

`system/release-notes.ts` reads the public GitHub releases (cached 10 min, silent offline); `updates` router: `notes` (running → found version, skipped ones included), `whatsNew` once after an install (`lastSeenVersion` setting; a fresh install shows nothing), `markSeen`. The update button opens them by itself only after a manual check

## Bug reports

(T196): title-bar bug button (also Help > Report a Bug… on macOS and the tray menu, `menu:report-bug`, beside Open Logs Folder) → `diagnostics` router (`system/diagnostics.ts`). Collected once per dialog and shown for review (the issue is public): versions, Doctor, agent counts, this session's log, previous sessions' warnings/errors, `sidecar.log`. Exegol's own log lines never carry prompts or agent output (spawns log `commandShape`, status lines drop the step); `redact()` handles third-party text: keys/tokens, URLs, emails, IPs, and paths made generic. Files via `gh issue create` or a prefilled issue URL + clipboard. Main crashes, renderer errors (`log:renderer-error`, deduped and capped) and child-process deaths all go through `logger`.

## App location

files that outlive a launch name the app (MCP configs, per-agent hook settings, the codex block, the CLI link); a packaged launch from another bundle root than the last (`~/.exegol/app-location.json`) rewrites Exegol's entries in them (`system/app-relocation.ts`, pure parts in `app-location.ts`, `[ExecPath] moved`), and one off a DMG or translocated offers the move to Applications. Every command that runs a bundled script as Node (sidecar spawn, MCP configs, claim guard) comes from `system/node-launch.ts`: on an AppImage it is `$APPIMAGE -e <code>`, which mounts the image again, so it outlives this launch's `/tmp/.mount_*`; the AppImage's root for relocation is the `.AppImage` file

## Process reads

Every `ps` of the app (`src/`) is in `system/process-table.ts`, with its Windows counterpart where there is one: the whole table (`readProcessTable`), owners, parents and ages (`readProcessSummaries`), command lines by pid (`readCommandLines`), start time, CPU and memory. An error never carries the command's output, which holds other processes' arguments. `apps/desktop/scripts/portable-code.test.ts` fails on a direct `ps` launch anywhere else, and `apps/desktop/scripts/file-size.test.ts` on a source file over 500 lines

## Data folder

(T241, `lib/data-dir.ts`): every `~/.exegol` path is `EXEGOL_HOME`; `EXEGOL_DATA_DIR` moves it and `userData` for a side instance, which leaves global CLI hooks and configs, `exegol://` and app relocation to the installed app (`OWNS_USER_CONFIG`). Guide: `docs/GUIDES/SIDE_INSTANCE.md`

## Settings row and the person's config files

- `getAppSettings` throws when the database does not answer, so `saveAppSettings` never writes defaults over the person's values; only startup uses `getAppSettingsOrDefaults`. A row that does not parse gives defaults, is logged once without its content, and the next save first keeps it under `app_settings_unreadable`; `getAppSettings` then gives `KEEP_ALL_SETTINGS`, the defaults with every limit that deletes, closes or restarts something at its most careful value, and that is what the next change saves
- Files of other programs (`~/.codex/config.toml`, each CLI's MCP JSON) go through `writeConfigAtomicSync` (`lib/atomic-write.ts`): temp file and rename, same mode, a link's target is written, a read-only file is refused. What a write that died left beside the file (a copy, keys included) goes with the next write once older than a day; in Exegol's own folders the daily cleanup removes it

## Startup instrumentation

`[Startup] dbInit`, `criticalPath`, `windowCreated`, `firstPaint` log lines (single-log guarded); `[Reattach]` + `[Recovery]` per-agent decisions for diagnosing recovery issues

## Render monitor

(T237, `renderer/lib/perf-monitor.ts`, Command Palette > Start Render Monitor, localStorage): `PerfRegion` (React `Profiler`) wraps the title bar, sidebar, tabs, Agents area, sections, Dashboard modes and panes by type; with pushes (`counted` in `agent-status-push.ts`), long animation frames and terminal deliveries it sends `perf:report` every 30 s (`"start"`/`"stop"` open and close that window's sampler in main), and main (`system/perf-log.ts`: broadcasts by channel and event-loop delay per monitoring window, only while one monitors; labels outside `PERF_*_LABEL` in shared are dropped, reports under 20 s apart ignored) logs one `[Perf]` line. Always on: `lib/main-stalls.ts` logs `[Stall] main blocked Xms | ran: ... | waiting: ...` when its 50 ms tick comes 100 ms late or a `trackTask` stretch runs 100 ms: the synchronous stretches that overlap the block, measured, apart from async tasks only waiting (tRPC procedures, every IPC handler by channel via `system/ipc-tracking.ts`, MCP calls, sidecar socket reads, startup phases, the periodic sweeps); nothing between `powerMonitor`'s suspend and resume is logged or counted (a sleeping Mac wakes for moments with no event; the monotonic clock goes on in sleep there, so clocks cannot tell); `~/.exegol/profile-startup` asks for one CPU profile of main's first 15 s (`system/startup-profile.ts`, `logs/startup.cpuprofile`) Region times need React's profiling bundle: `package:local` builds with `EXEGOL_REACT_PROFILING=1`, release builds do not
