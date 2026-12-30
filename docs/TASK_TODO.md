# Exegol — Task Board

> Audience: current contributors planning the next implementation wave after the initial MVP.
> This board is the active backlog for product differentiation, operational confidence, and release readiness.
> **Pending tasks only** — completed work lives in [`TASK_COMPLETED/`](./TASK_COMPLETED/) (monthly files) and `CHANGELOG.md` (per release).

> **Quality gate before PR**
> - `bun run lint` (pinned Biome 2.4.7, fails on warnings) and `bun run typecheck`
> - `bun run test && bun run test:shared`; CI (`.github/workflows/ci.yml`) runs the same plus `cargo test` and `bun run build`
> - Max 400-500 LOC per file unless a refactor task explicitly says otherwise

---

## Priority Order

> Set by Antonio on 2026-12-01, after the post-0.6.0 cleanup and an independent review of the board
> (exegolreviewer). No release until blocks A and B are in.

**A. Quick fixes**
1. T232 question watch holding messages to an idle Codex: done
2. T212 find widget in the terminal file window
3. T213 fixes: the Skills switch and budgets (delete, `hardStop`): done
4. T211 browser cache with no cap: done
5. T142 GitHub token that nothing saves (was T216): done; agents still do not get it

**B. Before the next release**
6. Verify live on Windows and Linux (Rigo and Neptali, on a test build of A and B) and the opencode
   case across app quit
7. T142 worktree hygiene: done (2026-12-04, #644 and the size warning)
8. T200.1 run-command review (in T174): done
9. T173 per-session MCP identity: opencode and Gemini done; Devin, agy and the forgery fix left

Then the release (0.6.1 or 0.7.0, with sidecar 1.7.2).

**After, to decide** (Antonio, once A and B are moving):
- T213: hide Pipelines, Parallel Runs, QA Tests and Prompts by default, data and a way back kept
  (S), or remove them (M, dependencies and migrations); 0 rows on one DB is not proof of no use
- T226: Ollama and project search, wire or remove
- The next large feature. Reviewer's order (use is a guess, no telemetry): T228 Views phase 2 (notes
  on a capture to a session, M), T207 Docker (status, logs, ports, M), T208 database starting with
  read-only SQLite (M, L in full), T230 scheduler UI for the Commander (M), T203 Simulator as a
  limited prototype first (L, private API), T206 API client starting with `.http` files (L)
- From the Rex review (2026-12-04): T233 terminal tools for agents (M-L), T234 OSC 7577 resume for
  shells (M), T235 OSC 7501 details (S)

**C. Resources and performance** (exegolreviewer's proposals, 2026-12-01; estimates, not benchmarks)
- T185.10 git and PR polls: refresh on turn end, commit and push, share state per repo, PR every 2-5
  min, pause hidden panes and an unfocused window (M, medium-high with many panes)
- T227 C3: resume only what is on screen, pinned and the Commander (M, changes behaviour, Antonio decides)
- T247 performance review phase 2 (M per item)
- T227 D3: move third-party stdio MCP servers to the projects that use them (Edit project > MCP); they
  held 4.9 GB on 2026-11-12. A setting to review, then verify live
- T213 Company: `deskFacts` dirty by event instead of git, lsof and ps every 60 s; transcript parsing
  off the main thread; cap the chat history in the renderer (M-L, profile first)
- T185.8 replay of visible panes (up to 8 MB, ~285 ms each) or renderer-acked flow control (M-L)
- T252 a native bridge for Exegol's MCP: about 0.5 GB less at 30 sessions (measured 2026-12-22; HTTP not recommended)
- T256 what idle live sessions hold: decide the idle suspend default (5.3 GB in 17 sessions idle 6-24 h), show them, processes left behind
- T253 stdio MCP servers through npx: measure the start time, show them, Doctor offers the cheaper form
- T257 CLI updates notice: pick which CLIs to update and restart (S)
- T258 cost of context and messages between agents: MCP per project first, then batching, messages that do not wake, context per session
- T259 `browser_screenshot` gives no answer in 30 s (11 of 224 calls)
- Then: T181 retention, T175.4 claims (in T165), T183.2 background opt-in

**D. From the gentle-shell-gpui review** (Antonio, 2026-12-07, in this order; `RESEARCH/GENTLE_SHELL_GPUI_2026_12.md`)
- T237 render cost: animations on their own layer, batched pushes, then a review of what else to
  split (profile first, M-L)
- T238 CI and release hardening: pinned actions, zizmor, Dependabot cooldown, CODEOWNERS, tag vs
  version check, dry-run release, signed update metadata (M)
- T239 review per hunk before the agent writes (analysis first)
- T240 generative UI: redesigned after the first try, table kind added; Antonio tries it again
- T242 smaller ideas

> **Docs to review before Wave 3 design** (merged with PR #82, pending review, Antonio 2026-08-11):
> `docs/ARCHITECTURE/COUNCIL_BASE.md` (council mode, backs the parked T188/T189)
> + `docs/ARCHITECTURE/OWL_FLEET_WATCH.md` (fleet watch, backs the parked T153).

### Verify live
> One list for every check not yet done in the app (merged 2026-12-01 from the 0.5.15 list, the
> 2026-09-29/30 list, the 2026-05-22 and Wave 2 post-merge lists and the agent browser leftovers).
> Strike a line when it is checked; a failure becomes a task.

**Daily bug: opencode across app quit** (reported 2026-08-11, not reproduced on 2026-10-05; the
investigation and its live checklist are in `TASK_COMPLETED/2610.md`, 2026-10-05). If it happens
again, follow that checklist and read `exegol.log` for `[Reattach]`, `Killed orphan sidecar
session`, `Dead sidecar sessions` and `onExit: <id> (opencode)`.

**Agent browser**
- `browser_open("dev")` next to the agent's pane; snapshot/click/type on a local app; a login stops
  it (alert, hand back); Take over; Ask agent with a picked element; a host outside the allowlist
  is refused; `browser_eval` only with the project opt-in; screenshot image in Claude Code; cookie
  copy on first start; MCP plug states in the toolbar and Dashboard card
- A read-mode agent is refused a browser write tool (`browser_click`)
- A page focused at a project switch gets no more keys; browser design/QA reports reach live agents
- Floating browser: URL bar, DevTools, open in browser, Sizes still works; browser sizes: add and
  remove a size, float at a size, Sizes in the floating window, dock back on the floated page, an
  SPA's routes do not reload a new pane, typing in a terminal while a browser redirects
- Navigate, switch project and back: same page, no reload; device sizes (media queries, a narrow
  pane scrolls, design mode and QA recording click the right element)

**Terminals and sessions**
- Terminal links: URL click to the preview pane, Cmd+click system browser; file path click to the
  viewer at the line, Cmd+click IDE, Cmd+Shift+click Finder; paths outside the project and `~/.ssh`
  are not links
- Queue + Steer on a busy Claude session (a second Steer joins the first); Undo turn after a turn
  that changed files; answer a numbered permission prompt from the Dashboard card and the attention
  queue
- Wheel scroll in Claude after a project switch and after an app restart; multi-line paste stays
  one paste; terminal repaint after a hidden tab (no overlapped lines); WebGL back after a font change
- OSC 7 cwd badge on shell panes; OSC 133 jump to the previous prompt
- Startup CLI updates notice: once after load, Later remembers, Update and restart waits for the
  install and each turn, a failed update leaves the sessions queued
- Send to: only with a selection, agents only by project, paste without Enter, cursor lands there
- Sidecar flow (T202): a heavy command in one terminal, the others keep typing; the health watch stays
  quiet. Restart Terminals (#623) and the evicted ring sweep of sidecar 1.7.2 (#625): `sidecar.log`
  shows `removed N ring file(s)` and `~/.exegol/ring-evicted` holds only live sessions

**Workspace and UI**
- Status bar: agents per CLI with their working count, busy time growing every 30 s, hover detail,
  amber after 5 minutes; Codex 5h/weekly with reset; "Show plan usage" reads Claude's (no prompt)
- Sidebar: tree lists browser, launcher and shells, a `bun dev` shell pulses; Projects auto order and
  manual drag; attention card in two rows; project Cmd+n badge
- Project layouts: save a tab, New tab rebuilds it (sizes, shells, the agent with model and YOLO);
  Apply here keeps panes that show something
- Projects view: icons and colours, live counts, Cmd+n badge, group chip, Back and Esc
- Focus after Cmd+n and Cmd+Option+n; Ctrl+Tab and Cmd+] / Cmd+[ from a terminal; Esc closes
  Settings and floating windows (not from a field, select, dialog or focused floating terminal);
  Files peek Esc order (unsaved-edit prompt first)
- Welcome tour (new user), context menus near the window edges, Agents drop line, pane grip, tab
  drag and rename, sidebar rows, dashboard card clicks; Dashboard message thread on the agent card
- Attention Inbox: title bar queue, Cmd+J jump, unread badges
- Installed CLIs on a machine with few of them: quick launchers, "Not installed" group, Install in a
  terminal, Check again

**GitHub, schedules and usage**
- Watch PR: a failing check reaches the agent at its next turn
- Scheduled task: a cron run fires, a hung run times out after its limit
- Monitor: Scan Logs imports Claude usage (first scan re-imports 30 days); Resources: eviction drops
  RSS; a budget alert fires once per period

**Pipelines and runs** (0 rows in the real DB, 2026-10-27: check only if T213 keeps them)
- Evaluator gate: a template with a gate step persists, ship/retry routing works
- Oplog v2: Turn Snapshots lists per-step snapshots; restore refuses cross-worktree
- Race promote and clean: a dirty loser prompts, a live loser refuses cleanup
- Parallel agent comparator: 2-3 agents on one task, columns and promote button

**Linux and Windows** (Rigo and Neptali, `docs/GUIDES/CROSS_PLATFORM_CHECKS.md`)
- Linux (Fedora 44 + Kubuntu 26.04): agents and shells with bash 5.3; the AppImage in the app menu
  after its first launch; Settings > install CLI survives a restart; the .deb icon and Discover
  metadata
- AppImage launch form: the sidecar runs under its own `.AppImage` process and survives a quit; MCP
  tools and the claim guard after a restart; a second launch rewrites nothing; the Wayland global
  hotkey shows the portal confirmation
- Linux shortcuts in a terminal: Ctrl+Shift with N, T, W, D, B, J, K and P; Ctrl+Shift with 1 to 0,
  and with Alt and 1 to 9; Ctrl+Shift with C and V; Ctrl with C, D and W still reach the shell; the
  tour, the shortcuts list and the menus say Ctrl+Shift

### Platform and health tracks
- **Live checks on Windows and Linux** (2026-11-06): Rigo and Neptali run
  `docs/GUIDES/CROSS_PLATFORM_CHECKS.md` on the next full build
- **Windows CLI command**: `exegol` has no Windows form yet (POSIX script, no `.cmd` in the
  package), so the menu items are hidden there; ship a `.cmd` shim through `lib/win-launch.ts`
- **Windows runtime, unverified** (2026-10-20, `feat/windows-runtime`): written and unit-tested on
  macOS only. On Windows 11 check: pwsh and powershell.exe 5.1 plain terminals (profile.ps1
  marker, OSC 7 folder, no console window flash); a prompt with quotes, `$` and newlines reaching
  Claude through `-Command` (5.1's legacy native-arg passing drops embedded `"`; npm `.cmd` shims
  re-parse newlines); typed interactive CLIs submitted with CR and the pane ending with the CLI;
  cmd.exe fallback (`& exit` exit code, `%` in prompts); sidecar named pipe, detached sidecar
  surviving an app restart, replacement on a version bump (pipe released before the successor
  listens); MCP pipe for shim and claim guard; Claude hooks under Git Bash (`C:/` paths, `-x` on
  notify.sh, `$HOME/.exegol/events` = Exegol's folder); `code.cmd` via cmd.exe; Restart terminals
  and pane close through `Get-CimInstance`. Still off there: ports and dev servers, per-session CPU,
  shell promotion; renderer writes ending in `\n` (`spawn-shell`, CLI updates, launcher
  folder commands) may not submit in PowerShell
- **Windows install commands, unverified**: `CLI_SETUP` has a `win` command per CLI taken from
  each vendor's docs (2026-10-01); none has been run (the unsigned installer from `windows.yml`
  is untested). Run each on Windows 11 (PowerShell vs cmd: `runCommandInNewTab`
  types into the user's shell), confirm `commandOnPath` finds them (PATHEXT), and that Amp
  (WSL only) shows its guide
- **Linux leftovers** (from the 2026-09-29 audit, after the first Linux build): ports
  read with `lsof` only (use `ss -ltnp` when missing; cwds already come from
  `/proc/<pid>/cwd`, and idle auto-suspend skips agents without lsof); the tray is invisible
  on stock GNOME (make sure no feature depends on it)
- **React health score (react-doctor), keep raising it**: 54 → 70 so far (#204 Bugs, #205
  Security/Performance, #209 Maintainability, Accessibility 88 → 2). Score 70; 22 findings left,
  all in the known-and-kept list (TASK_COMPLETED/2609.md). Goal 90+. Measure with
  `cd apps/desktop && npx -y react-doctor@0.9.14 . --yes --score`; the full list with `--json`.
  CI job on PRs (changed scope): errors block, warnings are listed. Known limitation: a kept
  finding re-appears as new when its lines move.
  Rule: fix the root cause, never a disable, ignore or config entry to lift the number; a
  finding that is wrong for this app stays listed and is noted in the PR (the score counts it).
  - Known and kept (not bugs here): two `autoFocus` on editors the user just opened (rename,
    diff comment), sequential loops that must stay so (queue spawns, reattach
    order, Ollama indexer, auto-resume, the concurrency helper), Monaco already lazy, the PDF
    iframe without `sandbox` (Chromium blocks its viewer), Doctor only shows install commands,
    index keys where the position is the identity, two mutations with no cached data

---

---

## Active Backlog

### T260: Audit, 25 Dec 2026 `added: 2026-12-26`
**Priority**: P1 the first two, P2 the rest | **Effort**: XS-M each | **Source**: read-only audit of `8499c87d`; nothing was fixed, lines refer to that day

Paths are under `apps/desktop/src/main/` unless they start at the root.

#### Bugs
- [ ] **BUG-29: tokens and cost per session are always 0** (issue #732). History hides them, the parallel-run comparator
      shows a cost of zero in every column, which is where one decides which run was worth it, and Scoring
      says "Avg Tokens 0". The only writer (`db/queries/token-usage.ts:89`) stores `session_id` and never
      `agent_id`; the readers add up by `agent_id` (`db/queries/agent-history.ts:144`,
      `db/queries/parallel-runs.ts:161`, `agents/scoring.ts:159`, `getPipelineRunCost` in
      `token-usage.ts:60`). Broken since `274e611f` (4 Jul 2026) removed the per-agent writer as dead code.
      Fix: join `token_usage.session_id` with `agents.claude_session_id` and index the first; take the id
      out of the rollout name for Codex; compute the score when it is read, because the import may run
      later. A resumed session shares the id with the old row: split by dates or count it once.
      Done when: a test imports usage and History, the comparator and Scoring show its cost once.
- [ ] **P0-2: cleaning the dev build ends the live sessions of the installed app.** Root `package.json:21`
      (`kill:sidecar`) stops every process that matches the sidecar's script name, and `clean:dev`,
      `dev:fresh` and `dev:clean` call it. `CLAUDE.md` warns about `dev:fresh`, not about `clean:dev`. Latent: no
      recorded run of these scripts. Fix: limit it to the development Electron, as `scripts/kill-dev.sh`
      does, or read the pid file of the data dir and refuse when the binary is the installed one; take the
      call out of `clean:dev`. Done when: the three scripts run with the installed app open and its
      terminals stay alive.
- [ ] **Resuming a Claude session whose transcript is gone fails every time, with no explanation.** Claude
      Code deletes transcripts after 30 days by default (`cleanupPeriodDays`). `listResumable`
      (`ipc/procedures/agents-resume.ts:199`) offers them without looking, the new row inherits the dead id
      (`agents/agent-spawn-flow.ts:168`), and only "continue the last one" sets `blindResume` (`:213`). Found
      by reading, not run; 0 of 274 logged resumes ended in under 15 s. Fix: treat a resume by id the same way,
      with a message that says the transcript no longer exists; show the current `cleanupPeriodDays` in
      Settings or Doctor and never write it without permission. Done when: a test resumes a missing id and
      the person reads why and can start again.
- [ ] **The daily housekeeping skips days.** `system/housekeeping.ts:156` asks for 24 full hours since a
      stamp taken after the tick started, and the next tick arrives milliseconds early. Two days were
      missing in a log. Fix: compare with `DAY_MS` minus one hour. Done when: a test with ticks exactly
      24 h apart runs all of them.

#### Tests
- [ ] **Windows CI fails on races.** 16 of the 22 runs with a failure or a retry in 30 days failed only in
      `windows-tests`, and 5 passed on a retry of the same commit. The two logs read were
      `pty-scrollback.test.ts` (ENOENT) and `os-contract.test.ts` (timeout). Done when: both are fixed at
      the cause, not with a retry, and 20 runs in a row pass.
- [ ] **P2-14: two tests wait 400 real ms per action.** `browser/tool-outcome.ts:22` (`LOAD_SETTLE_MS`)
      makes `pane-ownership.test.ts` (8.0 s) and `tool-outcome.test.ts` (7.9 s) the slowest of a 72 s suite.
      Fix: let a test set that wait to 0. Done when: both finish in about 2 s together (estimated) with the
      same cases.

#### Performance and cost
- [ ] **P2-9: every active session rewrites its whole scrollback every 5 s** (issue #734). `terminal/pty-session-types.ts:51`
      and `terminal/pty-scrollback.ts:47-74`: 157 full rewrites and 15.5 MB per minute with 15 sessions, and
      154 ms of CPU per cycle, 3.1% of a core (measured outside the app). Fix: wait by size, 5 s for small
      ones and 30 to 60 s above about 100 KB; wrap it in `trackTask`; the mode without sidecar stays at 5 s.
      The price: a power cut can lose up to a minute of a big session, and `tailScrollback` sees an older
      tail. Done when: the same measure gives about 1.5 MB per minute (estimated).
- [ ] **P0-5: tests, cargo and turbo take almost every core.** No `maxWorkers` in
      `apps/desktop/vitest.config.ts:6` and `packages/shared/vitest.config.ts:4` (cores minus one), no
      `[build] jobs` in `packages/core-rust/.cargo/config.toml`, no `concurrency` in `turbo.json` (10).
      Fix: 3 and 2 workers outside CI, `jobs = 4`, `"concurrency": "2"`. Done when: a local run stays within
      them and CI takes the same as before.
- [ ] **Per-agent config files are never removed.** The sweep in `system/housekeeping.ts:48-56` compares
      `hooks`, `mcp` and `model-settings` with every agent id ever stored, and those rows are kept on
      purpose, so nothing qualifies: about 2,100 files on one machine. Some can hold MCP server settings a
      person chose for a project, so they should not outlive the session. Fix: keep only live ids, as
      `mcpTokenTarget` (`:133`) does, counting the sidecar sessions not reattached yet. Done when: a test
      removes the files of an ended session and keeps those of one waiting to be reattached.

### T255: Agents started without an interactive shell (capture the environment once) `added: 2026-12-16`
**Priority**: P3, to keep in mind (Antonio, 2026-12-16) | **Effort**: M | **Source**: zsh investigation 2026-12-16

Exegol starts every agent as `zsh -ic <cli>` (`agents/shell-dialect.ts` `oneShotArgs`) so the person's `.zshrc` loads. That costs ~0.4 s warm and ~2.5 s cold per spawn, and some prompt themes (powerlevel10k's worker) leave two childless zsh forks per session (113 on 2026-12-16, ~200 MB; they end with the session). The fix belongs in Exegol, never in the person's `.zshrc`: people run different shells, themes and systems.
- [ ] Capture the login environment once (as commit a0e5db48 already does for PATH) and refresh it when a shell rc file changes; start the CLI with that environment and no interactive shell
- [ ] Fall back to `-ic` when the command is not on PATH (an alias or a function of the person's)
- [ ] Plain terminals stay as they are; bash on Linux follows the same rule; Windows unchanged
- [ ] Verify live with every CLI and on Linux before switching the default

### T256: What sessions hold while nobody uses them `added: 2026-12-16`
**Priority**: P2 (Antonio, 2026-12-16: analyse before deciding) | **Effort**: S per item | **Source**: measured 2026-12-16 with `footprint` (phys_footprint), 60 live sessions

Measured: suspended, stopped, failed and crashed sessions hold no process (0 PTYs under the sidecar for 70 such rows). The memory sits in live sessions: 13.5 GB under the sidecar, and 17 sessions with no status change for 6 to 24 hours hold 5.3 GB of it. Idle suspend is 7 days by default, so none of them was a candidate. Per process: devin ~390 MB each, opencode ~420 MB, claude ~110 MB, Exegol's MCP bridge ~17 MB. Exegol itself: main ~450 MB, renderer ~230 MB, GPU ~310 MB, sidecar ~290 MB.
- [x] Idle suspend in hours, default 12 (Antonio, 2026-12-16: 12 hours so sessions left working at night are not all suspended). Left: a schedule (suspend only outside working hours) or a limit per CLI by weight, if 12 hours is not enough
- [ ] Show it: Monitor > Resources (or Company) lists the live sessions idle for hours with their memory, with Suspend on each and for all
- [ ] Processes a session leaves behind: a dev server reparented to launchd after its session ended, and opencode's shared `serve --service` (337 MB, Exegol starts opencode `--standalone`, so someone typed it). Detect processes with ppid 1 whose folder is in a project and offer to stop them; never stop by pattern
- [ ] Watch growth: read each CLI's memory against its session age, to tell a leak from a large conversation
- [ ] Zsh forks: covered by T255; stdio MCP servers: T252, T253

### T258: Cost of context and messages between agents `added: 2026-12-18`
**Priority**: P2 (Antonio, 2026-12-18: keep on record) | **Effort**: S to M per item | **Source**: `RESEARCH/AGENT_TOKEN_COST_2026_12.md`

Review rounds are not to be limited: the aim is that each one costs less. Amounts are per 14 days at API prices.
- [ ] MCP servers per project (S): 0 of 42 projects chose a list. Suggest one in Edit project > MCP from the servers its sessions really called; try it in one busy project first (~$50 for all)
- [ ] Show what a new session carries before its first word (instructions, MCP, skills), per project, so the heavy part is visible: each 10,000 tokens cost ~$110 (M)
- [ ] Deliver waiting messages together (M): `deliverPendingAgentMessages` gives one per turn on purpose, so replies interleave; 410 messages were already waiting when another agent's turn ended (up to $29)
- [ ] Messages that do not wake (M): `agent_send` with something like `wake: false`, held until the receiver's next turn. 356 of 886 messages with no reply expected led to no work (up to $32). Never the default: an approval that unblocks a merge must wake
- [ ] Context size and idle time per session in `agents_list` and `fleet_status` (M), from the last usage record of Claude's and Codex's transcripts, so a separate task goes to a fresh session
- [ ] Store `in_reply_to` on `messages` (S): today it only shows in the header, so messages per thread or review cannot be counted
- [ ] Price Codex's GPT-6 models in `tokens/pricing.ts` (S): their usage shows as unpriced. Warn once in the log when a model takes its family's price because its version is not listed, which is how Opus 5.5 was misread
- [ ] Compare two weeks later (see How to compare in the research note)

### T259: `browser_screenshot` gives no answer in 30 s `added: 2026-12-18`
**Priority**: P2 | **Effort**: S to find, fix unknown | **Source**: 21 days of transcripts

28 of 224 calls failed: 11 with no answer in 30 s, 5 with `UnknownVizError`, 2 with a page script timeout; the rest had no pane.
- [ ] Reproduce with the pane in a hidden tab or a kept hidden project, where Chromium may draw no frame
- [ ] Answer before the bridge's 30 s with a status the agent can act on, and retry once on `UnknownVizError`

### T257: CLI updates notice, pick which CLIs to update `added: 2026-12-17`
**Priority**: P3 (Antonio, 2026-12-17) | **Effort**: S | **Source**: the notice offering Antigravity 1.6.0 (3 sessions) and OpenCode 2.6.1 -> 2.6.3 (4 sessions) with one Update and restart for both

`CliUpdatesNotice` updates and restarts every CLI it lists at once. Some updates are better left for later (a CLI whose new version is not trusted yet, or whose sessions are mid-work), so each CLI should be pickable.

- [ ] A checkbox per CLI in the notice, all on by default; Update and restart runs only the picked ones, the rest stay offered next time
- [ ] Later stays as is; a CLI left out is not asked about again until a newer version than the one shown

### T252: A native bridge for Exegol's MCP `added: 2026-12-16`
**Priority**: P2 | **Effort**: M | **Source**: `RESEARCH/MCP_FOOTPRINT_AND_RESTART_LOAD_2026_11.md`, "Measured again" (option B; option A, HTTP, not recommended)

Every session starts its own stdio bridge to Exegol's MCP socket. Measured 2026-12-22: 30 bridges hold 511 MB of own memory (18 MB each) and answer first after 116 ms. A throwaway Rust pipe did the same trip with 1.3 MB and 3 ms. It saves about 0.5 GB at 30 sessions and lightens a restart with many; CPU in use and tool calls (0.2 ms of overhead today) would not feel different.
- [ ] Rust binary in the build: stdio to the socket, reconnect with backoff, sent or not sent on a failed call, token re-read from disk, `hello` with the parent pid, Content-Length framing, named pipe on Windows
- [ ] Handshake and `tools/list` from main, with a short built-in answer while Exegol is closed
- [ ] Measure it again with all of that before switching; the JS bridge stays as the fallback
- [ ] Sign, notarize and package it on macOS, Windows and Linux; configs, app relocation, `SHIM_BIN` process naming
- [ ] The claim guard on the same binary (it starts a process per file write in shared trees)

### T253: Stdio MCP servers started through npx `added: 2026-12-16`
**Priority**: P2 (Antonio, 2026-12-16: start time and load) | **Effort**: S-M | **Source**: MCP survey 2026-12-16

A server in a CLI's config launched as `npx -y <pkg>@latest` costs every session an extra `npm exec` process (130 to 375 MB measured) beside the server, plus a registry lookup at each start, so a restart of 50 sessions resolves the same package 50 times. On 2026-12-16 one remote endpoint in place of a local context7 removed ~1.7 GB. These are the person's settings: Exegol informs and offers, it never edits them by itself.
- [ ] Measure: start time of a session with and without an npx server, cold and warm npm cache, and with `@latest` against a pinned version
- [ ] Monitor > Resources (Processes by session): name the npx-launched servers and their `npm exec` wrapper, with the memory both take across all sessions
- [ ] Doctor: list the stdio servers each CLI config starts through npx or `@latest`, and the cheaper form when one is known (remote URL, pinned or global install)
- [ ] A one-click change only with the person's consent and a backup of the file, never for a config Exegol does not own

### T254: Ideas from Kanvas (task board for a person and their agents) `added: 2026-12-16`
**Priority**: P3 (Antonio, 2026-12-16: low for now) | **Effort**: M per idea | **Source**: github.com/XMihura/Kanvas (MIT, read 2026-12-16; ideas only, its code is Python and plain JS)

Kanvas keeps a board per project where agents propose and start tasks through a CLI and the person approves and reviews them. Exegol already goes further on live status, messaging and spawning; these are the parts it lacks.
- [ ] Agents propose tasks and the person approves them; finishing takes a summary, which builds a review queue (Tasks, Inbox to review)
- [ ] A dependency graph for Tasks: blocked derived from unfinished dependencies, cycle checks, a "ready now" set; reuse the Views canvas and camera
- [ ] Autonomy by chain: "go without asking up to this task", the last task still reviewed, and "stop before this one" (Commander autonomy, pipelines)
- [ ] Later: a pending question tied to its task, one review inbox across projects, batch review
- Avoid: a JSON file per repo as the source of truth (keep the database, offer export), a localhost HTTP server with no password, and a task left "doing" by a dead session (tie it to a live session and reclaim it)

### T244: Pane toolbars in a narrow pane `added: 2026-12-08`

- [ ] Antonio, 2026-12-08: a browser pane a third of the window wide keeps back/forward, zoom, Fit pane, Ask agent and the icons at full width and the URL shrinks to "http://localh..."; the code (Files) pane's bar cuts the same way
- [ ] Under a width, the less used controls move into a "more" menu and the URL keeps a minimum width; same rule for the Files bar (`components/workspace/BrowserPaneContent.tsx`, `PaneToolbar.tsx`)

### T237: Render cost: animations on their own layer, then what else to split `added: 2026-12-07`
**Priority**: P1 | **Effort**: M-L | **Source**: `RESEARCH/GENTLE_SHELL_GPUI_2026_12.md` (their
`LiveLayer`, batched drain, append-only Markdown).
Measure first with the Render monitor (Command Palette, `[Perf]` lines every 30 s in a test
DMG): 30+ sessions, 3 projects mounted, Company open and two agents streaming.
- [x] Read the `[Perf]` lines (2026-12-14): 20 windows, 10 min on 0.6.1, a release build, so no
  region times. Renderer: 1 long frame in 20 windows at most 9 (worst 160 ms, a 2.1M-char terminal
  burst; a 3.9M-char one had none); pushes peak at 93 statuses per 30 s. Main loop p99 ~25 ms, max
  133 ms. 233 `[Stall]` lines since 12-11: 129 inside a system sleep (noise, up to 9.9 s), 104 awake
  (p50 229 ms, p90 383 ms, max 534 ms), most "no tracked code", often waiting on shell promotion
  (`process table: timed out`). Render is not the bottleneck at this load: batching pushes waits
- [ ] `[Stall]`: skip a stretch that spans a system suspend (`powerMonitor` suspend/resume), more
  than half the lines are sleep
- [ ] The awake 200-500 ms stalls with "no tracked code": a CPU profile of main
  (`~/.exegol/profile-startup` covers only the first 15 s) or more `trackTask` wraps to name them
- [ ] Region times need a `package:local` build (`EXEGOL_REACT_PROFILING=1`): one session with 30+
  sessions and Company open before choosing the items below
- [ ] Push events into the stores batched per frame (status, activity, signals, chat updates):
  one store commit per batch, with a cap and a yield like their 128-item drain
- [ ] Company chat: Markdown parsed per block, the growing reply appended instead of reparsed,
  parse off the render path; the transcript virtualized with estimated heights
- [ ] A deep review of what else to split: which components read the whole `agents` map, which
  polls run for hidden panes, effects that run per frame; write the findings and the fixes as
  sub-items here
- [ ] Written rules in CLAUDE.md: nothing proportional to the transcript in render, animations
  stop when nothing runs, polls notify only on change and slow when hidden or unfocused
- [ ] Before and after numbers in `RESEARCH/BENCHMARKS.md`

### T238: CI, supply chain and release hardening `added: 2026-12-07`
**Priority**: P1 | **Effort**: M | **Source**: `RESEARCH/GENTLE_SHELL_GPUI_2026_12.md`.
- [ ] Every action pinned to a commit SHA with its version as a comment; `permissions: contents:
  read` by default and write only on the job that needs it; `persist-credentials: false` on every
  checkout; confirm no `pull_request_target`
- [ ] `zizmor` (pinned) in CI with each accepted finding explained in its config
- [ ] Dependency checks: a vulnerability scan of `bun.lock` (osv-scanner or similar) on PRs, main
  and weekly; lockfile sources only from the registry (no git or tarball urls)
- [ ] Dependabot (npm, cargo, actions) with a 7 day cooldown and minor and patch grouped
- [ ] CODEOWNERS on `.github/`, `electron-builder`, packaging and signing scripts, the updater,
  `preload/` and `capabilities.json`, native `build.rs`
- [ ] A PR risk note listing touched sensitive paths and new install scripts or binaries
- [ ] Release: the tag must equal `apps/desktop/package.json` version or the workflow fails; a
  `workflow_dispatch` dry run that builds every artifact and publishes nothing; check all
  expected files before publishing
- [ ] Update signing, owner's part: make the key (`scripts/update-signing.ts keygen`), put the
  public half in `UPDATE_PUBLIC_KEY`, add the `EXEGOL_UPDATE_KEY` secret, and sign + upload the
  `.sig` in the macOS release steps and in `linux.yml` / `windows.yml` (RELEASE.md, step 8)
- [ ] Branch protection settings for the owner to apply, written in `docs/GUIDES/RELEASE.md`

### T239: Review per hunk before the agent writes (analysis first) `added: 2026-12-07`
**Priority**: P3, parked | **Effort**: analysis S, build L | **Source**: their change review.
> Antonio 2026-12-07: lowered. He reviews in the PR or checks the deploy; agent collisions are already covered by worktrees, the claim guard and the message chain cap. Revisit if per-change review becomes a need.
The CLIs write files themselves, so Exegol cannot hold a write the way an RPC host can.
- Analysis written: `RESEARCH/HUNK_REVIEW_2026_12.md` (proposal and three questions)
- [ ] After the fact for every CLI: the turn diff (T142's chip) with per hunk revert and a comment
  sent to the session as one message

### T240: Generative UI through an MCP tool `added: 2026-12-07`
**Priority**: P2 | **Effort**: M per kind | **Source**: their `gentle_ui`.
Pilot built (checklist, form and table in a floating window, `RESEARCH/GENERATIVE_UI_2026_12.md`);
first live try addressed (movable, centered, fits its content, project header).
- [ ] Antonio tries the redesigned window and the table kind
- [ ] Diagram
- [ ] HTML kind only in a sandbox (no network, CSP, own partition), like the Files preview
- [ ] Keep shown UIs in the session's history (decide after the pilot)
- [ ] A Company placement once its visual style is settled

### T242: Smaller ideas from gentle-shell-gpui `added: 2026-12-07`
**Priority**: P3 | **Effort**: each S-M | **Source**: `RESEARCH/GENTLE_SHELL_GPUI_2026_12.md`.
- [ ] `exegol` CLI verbs with `--json`: list projects and sessions, open a terminal or agent tab
  in a folder, switch project
- [ ] A leader key with a which-key panel, and rebinding in Settings by pressing the keys, with
  conflicts named
- [ ] Files and diffs in size tiers ("Load anyway" past a soft limit, no syntax colors past 8 MB)
- [ ] Git refresh driven by a tool call that touched files (at most every 1.5 s, once at turn
  end) and `--no-optional-locks` on every status read (with T185.10)
- [ ] A diagnostics recorder on demand: one line a second with CPU, RSS, renders per view and
  each session's process tree, attachable to a bug report
- [ ] Notices: repeats from one session collapse to `×N`
- [ ] First run that installs missing CLIs with a live log and a terminal for `sudo` steps (with
  the onboarding wizard)
- [ ] Agents on WSL, a VM or a container behind a command prefix (with T229)

### T233: Terminal tools for agents `added: 2026-12-04`
**Priority**: P2 | **Effort**: M-L | **Source**: Rex's agent skill, `RESEARCH/REX_2026_12.md`.
An agent can drive a browser pane but not a terminal: it cannot start a dev server beside it and
wait until it listens, or run the tests in a split and read the failures.
- [ ] MCP tools (and `exegol-agent`): open a shell pane or tab beside the agent's own (in its
  folder or worktree, without taking the focus), type a command, read the screen (the headless
  emulator's text, capped, under an untrusted wrapper), wait for a text or the command's end
  (OSC 133 or the prompt), close only what it opened
- [ ] Reuse the browser model: `openedBy`, a driver lease, the person's take-over, `pane_busy` for
  another agent; read/plan modes read only
- [ ] Guards: never type into an agent session or a pane the person typed in recently; no input
  while a dialog or a password prompt is on screen; logs say tool, pane and outcome, never the
  command or the screen
- [ ] Words in `EXEGOL_INSTRUCTIONS` on when to use it instead of the agent's own shell tool

### T234: Program Resume Protocol (OSC 7577) for shells `added: 2026-12-04`
**Priority**: P3 | **Effort**: M | **Source**: `RESEARCH/REX_2026_12.md` (spec rev 0.5).
When the sidecar is lost a plain shell comes back empty in its folder; a program that reports its
resume command (nvim with a session file, Pi from 1.6.1, Claude Code if #112408 lands) could come
back too.
- [ ] A token per PTY in its env; verify `mac` (SHA-256 of the body, `:`, token), the 60 s
  `time` window, no older report for the same pid, the owning pid alive under that PTY (with its
  start time); clear on the owner's exit with a short grace at shutdown; never store env
- [ ] Records kept with the agent row (argv, cwd), resumed through the user's shell by the
  existing auto-resume, once, only under a trust rule per program; plain shells only, agent
  sessions keep their own resume
- [ ] Decide the trust rules and where the person sees and edits them; shown commands escaped
- [ ] Later: report Exegol's own resume for a CLI typed in a shell (`launched_in_shell`)

### T235: OSC 7501 details Exegol drops `added: 2026-12-04`
**Priority**: P3 | **Effort**: S | **Source**: `RESEARCH/REX_2026_12.md`.
- [ ] `msg` (base64, single line): the reason a program is blocked, on its attention item, never
  logged
- [ ] `error` as its own outcome (a failed look) instead of `done`
- [ ] `kind=auth` (a login or token) apart from a question or an approval

### T213: Restructure Project and Monitor into app-wide and per-project views `added: 2026-11-04`
**Priority**: P1 | **Effort**: L | **Source**: 2026-10-27 audit of the 10 sections (below) and
[`RESEARCH/COMPETITIVE_UPDATE_2026_11.md`](./RESEARCH/COMPETITIVE_UPDATE_2026_11.md). Design first;
decide per section keep / move to app-wide / hide / remove before building.

Audit (2026-10-27, real DB read-only): only History (288 sessions) and Scoring (147 scores) are in
use; Prompts, Memory, Pipelines, Parallel Runs, QA Tests, Token Usage and Budgets have 0 rows,
Knowledge is initialized in no project. Every section is filtered by the active project. All renderer
tRPC calls resolve; no section has a renderer test (backend tests exist for most).
Memory and Knowledge were retired for notes since (T217, 0.6.0): only the other sections are left to decide.
- [ ] App-wide by nature, today inside a project: system metrics + PTY memory, dev servers of all
  projects, model price table, the Skills library, the scheduler (no UI at all)
- [ ] Need both views: Token Usage + Budgets, Scoring (compare CLIs across projects)
- [ ] Unused and costly to keep: Pipelines, Parallel Runs (only Cmd+Shift+N, no button), QA Tests,
  Prompts. Decide keep, hide or remove
- [ ] Command Palette has no "Go to <section>" entries

Design approved 2026-11-05 (prototype artifact "Exegol: nueva estructura de vistas"). Phases 1-6
(top bar, GitHub in the bar, Monitor > Usage, Company, chat panel, project signals) shipped:
`TASK_COMPLETED/2611.md`, 2026-11-04 and 2026-11-05. Left from them:
- [ ] Usage follow-ups: merge `usage_limits` (setting) into `budgets` (needs a table rebuild, the
  project column is NOT NULL; 0 budget rows in the real DB today); budget windows are UTC, usage days are local
- [ ] Company chat follow-ups: `terminalTurns` and `parseTerminalToChat` stay apart for now (one cuts
  by turn boundary, the other guesses roles from prompts) and could share a base; persist the Codex
  hook session id (`storeHookSessionId` is Claude only), so a Codex chat works before its next event
- [ ] Company `desk-facts` runs git status, lsof and ps every 60 s: mark folders dirty on tool_use or
  a turn boundary and read only those
- [ ] One chat source per provider in the history providers, in place of PROVIDERS, STORES and the
  agy branch in `session-chat.ts`, with one `chatTarget(agent)`
- [ ] SQLite and transcript parsing for the chat move off the main thread; stat before reading
- [ ] Cap the chat history held in the renderer and shorten its gcTime
- [ ] Gate the 2 s dialog poll once proven safe
- [ ] Later, rooms as group chats (bloks model: @mention wakes an agent, max hops per human
  message, held mentions shown, not dropped)

### T212: Find widget in the terminal file window ignores Esc and its close button `added: 2026-11-04`
**Priority**: P1 | **Effort**: S | **Source**: user, 2026-11-04 (screenshot). A file opened from a
terminal path click (`TerminalFileWindow`, read-only `CodeViewer`), Cmd+F opens Monaco's find
widget; Esc does nothing and the close (X) button does not respond, so the widget can't be closed.
Not reproduced yet. Suspects to check: the window's `onKeyDown` Escape handler and the header's
pointer capture (`startDrag` in `TerminalFileWindow.tsx`), the capture-phase keydown listeners
(`EndedSessionLauncher`, `use-launcher-keys`, `use-dictation`, `CloseConfirmHost`) and Monaco's
focus inside a read-only editor. Also check the Files pane's find widget behaves.
- [ ] Reproduce, fix, and a test for the Escape path

### T210: Compact project list with search and filters `added: 2026-10-27`
**Priority**: P2 | **Effort**: S | **Source**: user, 2026-10-27 (screenshot of the projects view
with 28 projects). `ProjectList.tsx` renders one large card per project in a 1-3 column grid
(`ProjectList.tsx:222`), so only ~18 fit on screen and finding one means scrolling. Compact
cards and search shipped 2026-11-07 (`TASK_COMPLETED/2612.md`).
- [ ] Filters: with live agents, group, recently active; sort by last active or name
- [ ] Keep keyboard order and the Cmd+n badges consistent with the sidebar

### T208: Database pane (SQLite and Postgres first) `added: 2026-10-13`
**Priority**: P2 | **Effort**: L | **Source**: user idea 2026-10-13. Survey of the user's projects
(2026-10-13): 51 SQLite files, 25 Postgres URLs in `.env*` (plus pgvector/timescale images), 5
`sqlite:` URLs, Redis in 5 compose files, MySQL in 1. Nothing detects or opens them today.

1. Detection (T204 module): SQLite files (`*.db`, `*.sqlite`, `*.sqlite3`, header check
   `SQLite format 3`), `DATABASE_URL`-style keys in `.env*` (scheme only until the user connects),
   Prisma/Drizzle configs, compose services (postgres, mysql, redis images, T207); the launcher
   offers "Open database"
2. Pane type `db`: connection header (kind, host/file, read-only badge), schema tree (tables,
   views, columns, indexes, row counts), table view with paging (virtualized grid, keyset or
   LIMIT/OFFSET, filters and sort), a SQL editor (Monaco, SQL highlighting, run selection,
   history per connection), results as grid or JSON, export CSV/JSON, copy row as JSON
3. Engines: SQLite through the libsql already shipped (open with `mode=ro`, `PRAGMA query_only`);
   Postgres with `pg` (pure JS). Both run in an Electron `utilityProcess` per connection (a slow
   query never blocks main), with a statement timeout and a row cap per page
4. Safety: read-only by default (Postgres `default_transaction_read_only`, SQLite `query_only`);
   writes need an explicit "Allow writes" per connection with a confirm showing the statement;
   passwords and URLs with credentials in the keystore, never in files or logs; SSL modes; a
   project's `.env` URL is read only when the user picks it, and `localhost` vs remote is shown
5. Later: MySQL (`mysql2`), Redis key browser, Exegol's own DB (read-only, debug), an MCP
   `db_query` tool for agents (read-only connections the user opened, results marked untrusted,
   row cap), ER view from foreign keys
6. Never log query text, rows, connection strings or credentials; logs keep kind, host class
   (local/remote), duration and row counts
7. Why not embed a third-party viewer (pgweb, sqlite-web, DBeaver): a second runtime per engine,
   another web server on a port, no shared keystore or read-only policy; "Open in TablePlus /
   DBeaver" stays as an extra button when one is installed (`ide/detect` pattern)

### T207: Docker containers of the project `added: 2026-10-12`
**Priority**: P2 | **Effort**: M | **Source**: user idea 2026-10-12. Viable with the `docker` CLI
alone (Docker Desktop, OrbStack and Colima all ship it); no daemon running = the feature hides.

1. Detection (in the T204 detection module): `Dockerfile`, `compose.yaml` / `docker-compose.yml`
   per folder; the launcher's folder row offers "compose up" / "down" (run in a visible terminal)
2. Which containers belong to the project: `docker ps --format json` and the compose labels
   (`com.docker.compose.project.working_dir`, `.config_files`) matched to the project path
3. Watch: one `docker events --format json` stream while the app runs (started only if the daemon
   answers, restarted with backoff), no polling; state pushed to the renderer
4. UI: status bar widget (containers up per project), a Containers list in the Project tab: state,
   health, uptime, published ports (open in a browser pane, like the dev server chips), logs in a
   terminal pane (`docker compose logs -f <svc>`), restart / stop with a confirm
5. Dev servers list: a port held by Docker's proxy shows its container instead of "com.docker"
6. Later: a read-only MCP tool for agents (containers and ports of their project)
7. Never log container env, logs or command lines; only names, ids, states and ports

### T206: API client pane (Postman-like) `added: 2026-10-12`
**Priority**: P2 | **Effort**: L | **Source**: user idea 2026-10-12. Test local or remote services
without leaving the project.

1. New pane type `api`: method, URL, query, headers, body (JSON, form, raw), auth (bearer, basic,
   API key); sent from main (Node fetch: no CORS, localhost and remote alike); response with
   status, time, size, headers and a pretty body (Monaco, JSON folding), Copy as curl
2. Requests saved as plain `.http` files in the repo (`.exegol/api/` or any folder, the VS Code
   REST Client / JetBrains format): reviewable in git, agents can write and run them too
3. Environments and variables (`{{baseUrl}}`, `{{token}}`): values in the project settings,
   secrets in the keystore (never in the `.http` files); per-project history of the last runs
4. Import: OpenAPI 3 / Swagger 2 from a file or URL (also probing a running dev server's
   `/openapi.json`, `/swagger.json`, `/docs-json`) into a tree of endpoints with prefilled bodies
   from the schema; paste a curl command
5. Agents (later): an MCP `api_request` tool under the agent browser's URL policy (localhost +
   project allowlist, write access only), results marked as untrusted content
6. Never log bodies, headers or variable values; the bug report sees only method + host

### T204: Launcher rebuilt around the folder, one detection module `added: 2026-10-12`
**Priority**: P1 | **Effort**: L | **Source**: user review of the empty-pane launcher and the Launch
Agent modal (2026-10-12). One PR, reviewed in detail.

Items 1-7 (folder-first launcher, keys, editor button, in-pane form, agent switcher, sessions per
folder, `project-detect.ts`) shipped 2026-10-13 and item 8 (ended pane) before it
(`TASK_COMPLETED/2610.md`). Left:

1. Verify live: open a pane at the root of a workspace project with a pinned command in a
   subfolder (opens at the root), launch Claude in a subfolder by keyboard only (/, folder, Enter,
   1, Enter), switch the agent inside the form, Continue last in that folder
2. Simulator: the S key and button in the launcher, and the ended pane's Simulator conversion, once
   T203's pane exists (`launcherActions` already takes `simulator`)
3. Detection module, the rest: installed CLIs and their duplicate copies
   (`agents/cli-install-method.ts`, `doctor.cliInstalls`) and the iOS/macOS targets from T203 into
   `system/project-detect.ts`; Settings and Doctor read it too
4. Worktree from a subfolder: today a subfolder offers Here only (a worktree is cut at the root).
   Cut the worktree and start the agent in the same relative folder inside it

### T203: Xcode and iOS Simulator inside Exegol `added: 2026-10-09`
**Priority**: P1 | **Effort**: L | **Source**: user request 2026-10-09 (iOS/macOS projects). Agents
already know `xcodebuild`, `simctl` and can add an MCP on their own; what only Exegol can give is a
shared view and control of the running app, like the agent browser pane.

Validated live 2026-10-09 (macOS 15.7.4, Xcode 26.3, iPhone 17 Pro iOS 26.3 simulator) with AXe
1.8.0 (`brew install cameroncooke/axe/axe`, MIT, private Simulator accessibility APIs):
`simctl boot` 8 s; `axe describe-ui` 0.8 s, JSON tree with type, AXLabel, AXValue and frame
(25 labelled elements on Settings); `axe tap -x -y` and `--label`/`--id` (an ambiguous label is an
error, prefer `--id`) 0.9 s, navigated; `axe type` filled Safari's address field; `axe button home`;
`axe stream-video --format mjpeg --fps 15 --scale 0.5` = 14 fps, ~75 KB a frame, an HTTP
`multipart/x-mixed-replace` body an `<img>` can show directly.

1. Build & Issues pane: detect `*.xcworkspace` / `*.xcodeproj` / `Package.swift` in the launcher
   (run targets), schemes via `xcodebuild -list -json` (cached), Build / Test / Run on a simulator,
   `-resultBundlePath` + `xcrun xcresulttool get build-results|test-results` as JSON: errors and
   warnings like Xcode's issue navigator, click to file:line in Files, failed tests, filtered log.
   Same data for agents through the Exegol MCP
2. Simulator pane: pick a device, boot, install and launch the built app; live view from
   `axe stream-video` (MJPEG) served on a local port to the pane; the user taps, swipes and types
   on it (map pane coordinates to points). Agent tools on the Exegol MCP, mirroring the browser
   ones: `sim_screenshot`, `sim_describe` (accessibility tree with refs), `sim_tap`, `sim_type`,
   `sim_swipe`, `sim_button`, `sim_launch`, `sim_logs`; driver / take over / wait for user like
   `browser/control.ts`
3. Logs pane: `simctl spawn <udid> log stream` (and `devicectl` for devices), filter by app
4. Later: Open in Xcode in the IDE catalog (`xed -l N file`, bundle `com.apple.dt.Xcode`); wire
   Xcode's own MCP (`xcrun mcpbridge`) when the machine runs macOS 26.2+ (it crashes on 15.7:
   missing AppSandbox symbol); SourceKit-LSP in Monaco (`xcode-build-server` for .xcodeproj)
5. Open questions: AXe is a third-party binary (detect it, offer the brew install, never bundle
   without checking its license and private-API use); one simulator per project or shared;
   SwiftUI previews and the visual debugger stay Xcode's

### T202: Sidecar flow control and lighter reattach `added: 2026-10-09`
**Priority**: P1 | **Effort**: M | **Source**: the 2026-10-09 log audit after every terminal ignored
the keyboard during a `spark pull all` (only a reboot fixed it). Items 1-5 and 7 shipped on
`feat/t202-sidecar-flow` (SIDECAR_VERSION 1.7.0, `TASK_COMPLETED/2610.md`).

3. Reattach hidden panes lazily (the capped 1 MB tail shipped; deferring the whole reattach of a
   pane off screen did not: status, attention and MCP re-arm hang off it)
6. Verify live: a heavy command in one terminal, the others keep typing; the health watch (#346)
   stays quiet. After installing: `~/.exegol/sidecar-replaced-*.json`, the `[Recovery]` line per
   agent and the `[Resume]` outcomes in the log, gate and trim lines in `logs/sidecar.log`
8. Only if a second restart reason appears next to CLI updates: one "session outdated" chip with
   its reason instead of `CliUpdateControl`, and rename `stores/cli-restarts` to a session restart
   queue

### T201: Local voice dictation `added: 2026-10-07`
> Absorbed T214 (dictation accuracy) on 2026-12-01; speech out is T222.
**Priority**: P1 | **Effort**: L | **Source**: user request 2026-10-07. Speech to text that runs
on the machine (no audio leaves it), typed into the focused pane.

Phases 1 (models + storage) and 2 (dictation) and the scoped global hooks shipped
(`TASK_COMPLETED/2610.md`). Left:

1. Verify dictation on the real AppImage/.deb before release: the Linux addon's RUNPATH is
   `$ORIGIN` (the .so files sit beside it in `app.asar.unpacked`, so no `LD_LIBRARY_PATH`),
   checked on the npm tarball only
2. Later:
   - Whisper through whisper-server (whisper.cpp, Metal) for faster Whisper on Apple Silicon
   - Apple SpeechAnalyzer on macOS 26+ as a no-download engine
   - Silero VAD (sherpa-onnx, verified download) for the phrase cuts; the energy VAD cuts them now
   - Numbers-as-words post-processing for Parakeet ("twenty five" to "25")
   - Phonon-2 (Fermion Research, not Gradium's Phonon): English only, 164 MB, CC-BY-4.0, reduced
     from Parakeet TDT 0.6B v3, which the catalog already has. Its own runtime (MLX, Core ML, CPU),
     no sherpa-onnx support found. Its numbers are its own. Bench it on T214's clips before adding
     it. Gradium's speech to text is a cloud API, and dictation stays on the machine

#### Accuracy (was T214, `added: 2026-11-05`, merged 2026-12-01)
**Priority**: P2 | **Effort**: M | **Source**: read of Infatoshi/phonon (GPL-3.0, a dictation app, unrelated to Gradium's Phonon TTS or Fermion's Phonon-2) and anomalyco/hex (MIT). Their numbers are theirs, unverified. First correct about 30 clips with `scripts/dictation-review.ts`: without references none of this can be measured.
- [ ] Silero VAD through sherpa-onnx's `Vad` instead of the fixed `SPEECH_RMS` gate in `phrases.ts`, against an adaptive floor + 12 dB; bench both on clips attenuated by 12 dB. Keep the phrase cuts: whole-clip decoding lost text on long clips
- [ ] "Heard as" aliases after decoding, in `cleanDictation` and the vocabulary settings, for models with no vocabulary path (Whisper, Canary, Nemotron); `parseVocabulary` treats `,` `/` `:` as spaces, so it needs its own syntax
- [ ] Raw capture test: `capture.ts` turns on echo cancellation, noise suppression and auto gain. Record raw and processed pairs behind a dev flag; `SPEECH_RMS` assumes auto gain
- Skipped, with reasons in `docs/TASK_COMPLETED/2611.md`: Metal/GGUF, CoreML, more threads, LLM refiner, full pass at stop

### T231: Agent browser leftovers `added: 2026-10-05`
**Priority**: P2 | **Effort**: S-M each | **Source**: `feat/agent-browser` (2026-10-05); was a section
of the Priority Order until 2026-12-01. Its live checks are under Verify live.
- Browser panes stay mounted only for the 3 kept projects (an agent in a kept hidden project
  drives its pane unseen; verify live that a page focused at the switch gets no more keys).
  Beyond those an agent gets a floating window (opened without focus). Better model: main owns a WebContentsView per agent browser pane in the
  project partition, and the renderer attaches it when the pane is visible, so switching project
  never tears the page down.
- The network guard applies only while the agent is acting (15s after its last action): a
  script it ran with browser_eval could send data later. Consider keeping the guard on while eval
  is allowed, or a CSP.
- Clear a project's partition (cookies, storage) when the project is deleted.
- Follower views of the floating Sizes compare are not registered (only the leading one).

### T229: Remote workers in sandboxes (analysis first) `added: 2026-11-20`
**Priority**: P3 | **Effort**: analysis, then to size | **Source**: `RESEARCH/REMOTE_WORKERS_SANDBOXES_2026_11.md`

Not decided. A worker takes one backlog task, works in a sandbox outside the machine, opens a PR and is destroyed on merge; the project's main session reviews and integrates. Antonio's doubt (2026-11-20): as it stands it adds work and a dependency without a clear gain in quality or speed. To reopen with a clearer idea of the benefit, together with T230.
- Answer first the five questions that close the research (what a remote worker gives over a local session, review cost on the main session, whether the image-based setup of the other project is enough, whether a local OS sandbox is, which projects qualify)
- Cheap test with no code in Exegol: one sandbox, one real task of a web project, opened from an Exegol terminal, through to the PR
- If it goes on: a recipe per project (create, enter, destroy), no provider SDK; the PR as the done signal through PR watch; a short-lived token for one repo; destroy on merge and a warning for idle sandboxes
- Accepted for a first version: no chat, inbox or agent messages in the worker


### T228: Views canvas, every view of a local web app at once `added: 2026-11-18`
**Priority**: P2 | **Effort**: M per phase | **Source**: `RESEARCH/VIEWS_CANVAS_2026_11.md`

Phase 1 is built (2026-11-18): the Views pane, routes from page files, sitemap and links, full page captures on a tree canvas.
- Phase 1 left: see the login hold live; routes of an app with its own router that no link reaches (read its route table); values for routes with params; Windows and Linux
- Phase 2: notes on a view sent to a session, and agent tools to list and capture views
- Phase 3: a sitemap made from the tree, and what the sitemap and the app disagree on
- Phase 4: widths (1920, 768, 375) and a live view at several widths
- Idea, maybe not needed (2026-12-01): keep a finished pass across restarts. Today the state lives in memory and the captures in `~/.exegol/views` go at quit. It would save the state beside the captures and load it at start. The open question is when an old capture stops being true (the code or the server changed): show it with its date and "Capture again", and run a pass by itself only when the commit changed

---

### T227 — MCP processes per session and the load of a full restart `added: 2026-11-12`
**Priority**: P2 | **Effort**: S to M per option | **Source**: `RESEARCH/MCP_FOOTPRINT_AND_RESTART_LOAD_2026_11.md`

A reboot brought back 65 sessions in two minutes: no errors, but the main process blocked twice and 13 shells timed out on their ready marker. Exegol's MCP is one server with a 17 MB bridge per session (0.8 GB of about 16 GB of own memory under the sidecar); the third-party stdio servers each session starts hold 4.9 GB. C1 is done (2026-11-12); the rest wait for Antonio's decisions.
- C2 and the recovery stage times done (2026-12-09). Left: read the stage times and the load hold on the next reboot with many sessions
- C3 (decision): a restart resumes only what is on screen, the pinned sessions and the Commander; the rest on demand
- D3 done (2026-11-12): Edit project > MCP. Left: verify live that a strict session leaves out plugin servers and claude.ai connectors, and whether other CLIs can take a list
- D4 done (2026-11-12): Processes by session in Monitor > Resources. Left: see it live with real MCP servers named
- B, the native bridge shared with the claim guard, is T252; A (Streamable HTTP) not recommended

### T247 — Performance review phase 2 `added: 2026-12-09`
**Priority**: P3 | **Effort**: M per item | **Source**: exegolneondev's performance review (phase 1 shipped in #673)
- `SerializeAddon.serialize()` still runs on main (25-40 ms a session): #688 spreads it one session per macrotask; off the main thread is still open
- git2 worktree and oplog calls through `async_task` (a move needs per-repo serialization and revalidation after each await: restore/revert/Undo Turn check then force a checkout, oplog commits pick a parent, the pipeline registers its agent after the snapshot; tried and reverted in #691)
- `indexer/search.ts`: full load and the `Buffer.byteOffset` bug
- Views canvas and list virtualization (`@tanstack/react-virtual`); an `agentId -> paneId` index for Dashboard cards
- Files preview (`main/files-preview/`): two SQLite queries and a realpath per subresource, a handle `openPinned` can leave open, grants never cleared
- Pipeline diffs keep binaries up to 16 MiB; the speech `audio-cache` holds up to 48 MB; MCP multiplexer and QoS for third-party servers
- Ring buffers grow on demand instead of 8 MB up front (sidecar bump)
- A file over 1 MiB adds no lines to a parallel run's diff stat (`computeDiffStat`): git2 treats it as binary (#691)
- One keyed serial queue in `lib/`: `notes/files.ts` `withLock` and the indexer's per-project chain are copies
- Sync callers that still read the fallback PATH during the warm-up (app menu hint, kilocode history `resolveCommand`)
- From the architecture deep dive, measure first: renderer-acked flow control and binary framing (sidecar bump), streaming Markdown by blocks, persisting a stopped terminal from main's `HeadlessEmulator` instead of the renderer's serialize. Not recommended now: a native VT engine, `WebContentsView` hibernation, SIGSTOP of idle agents

### T249: Ideas from LobeHub `added: 2026-12-14`
**Priority**: P3 | **Effort**: M each | **Source**: `RESEARCH/LOBEHUB_COMPARISON_2026_12.md`
(ideas 2 to 4; idea 1 shipped in #695). Read from their docs and site only: their license allows no
code reuse.
- [ ] Acceptance per task with evidence: criteria on a pipeline step or a PR, the agent checks each
  against the running app with the agent browser (`browser_screenshot`, Views), one report per
  check, accepted or sent back one by one (fits T192's evaluator and T228's Views)
- [ ] A watched PR that merges closes the inbox thread or task that started it and says so in the
  thread (`integrations/github/pr-watch.ts` stops today)
- [ ] Corrections as lessons: a note kind for "the person corrected this" listed first in the
  session line, with a count of how often it was broken
- [ ] lobe-tts (MIT): join sentences under ~40 characters to the next in `sentencesOf`
  (`shared/lib/speech-text.ts`) if the reading notes show Kokoro clipping short ones

### T250: Outside text to agents, what #695 and #696 left `added: 2026-12-14`
**Priority**: P2 | **Effort**: S-M
- [ ] `agent_send` bodies between the person's sessions get only the control strip: a `message` kind
  in `lib/untrusted-text.ts`, which changes the injection header, `isEchoingInjection` and pointer
  mode (`agents/agent-message-injection.ts`)
- [ ] One check that every MCP tool returns other authors' text under `untrusted_*` (today each
  tool marks its fields by hand; colab note titles slipped until #696)
- [ ] `item.url`, `pr.url` and the repo name go outside the GitHub block (from `gh`, low risk)

### T226 — Ollama and project search have no caller left `added: 2026-11-07`
**Priority**: P3 | **Effort**: S | **Source**: simplify pass on the Memory retirement (T217 step 4, part 3)

With memory gone, nothing a person can reach uses Ollama: the `search` router (`hybridSearch`, already noted unused) and the `indexer` router (only `ollamaStatus` is called, from Settings) have no UI. Doctor still checks Ollama and Settings still offers its URL and model.
- Decide: wire project search somewhere (notes search, command palette) or remove `search`, `indexer` (except what Settings needs), `indexer/`, the Ollama settings block and the Doctor check
- If removed: the `search_index`, `file_index` and `file_chunks` tables stay, unused, like `memories`

Moved here from T185 on 2026-12-01 (apply only if search is kept):
- (was T185.2) **Semantic code search (indexer), kept on purpose, not usable yet** (validated 2026-09-29):
   no UI and nothing triggers `indexer.startIndexing`, so `file_index`/`file_chunks` are empty for
   everyone; only the `exegol search` CLI reads them. Before exposing it (UI, an MCP `code_search`
   tool for agents, or both): chunks are 500 lines (likely over the embedding model's context under
   Ollama defaults: truncated vectors, unverified); `semanticSearch` loads every vector of the
   project per query; its header promises FTS/RRF fusion the code does not do; `indexProject`,
   `semanticSearch`, `hybridSearch` have no tests; indexing runs on the main process. Value vs
   grep must be shown first (agents already grep). Its `search.*` router has no caller since
   Memory was retired. Wire or remove: decided in T226 (items 12 and 13 apply only if kept)
- (was T185.12) **Embeddings: a failed call leaves a permanent hole, and a model change never invalidates**
    (#4, #5): `indexProject` stores the file hash before the vector, so a `null` embedding is never
    retried; the cache compares content hash only, and `cosineSimilarity` truncates to the shorter
    dimension. Persist model id, dimension and chunker version per index generation. Before T153.
- (was T185.13) **Indexer ignores `.gitignore`** (#6): `walkDir` (`project-indexer.ts`) only applies its own
    exclude list. Symlinks are no longer followed (fe7e264). Use git-aware enumeration.

### T216: Follow-ups from Grok, Cursor and GitHub sub repos `added: 2026-11-05`

- [ ] One trait table for TUI CLIs in `packages/shared/src/types/agent.ts`: `SKIP_PARSING`, `INTERACTIVE_CLI_TYPES` and `CANVAS_ONLY_CLI_TYPES` are kept by hand
- [ ] Grok and Cursor, once tried in a live session: release source, interrupt key, model roles, Cursor history, MCP
- [ ] `listIssues` (Tasks section) reads only the root remote
- [ ] Inner repos: a new session from an ended pane whose worktree row is gone starts at the project root; `beforeAgent` reads the root while teardown reads the repo

---

### T185 — Audit leftovers (2026-09-22 and 2026-09-28) `added: 2026-09-22`
> Merged T193 (v0.5.0 pre-build audit leftovers, `added: 2026-09-22`) and the 2026-09-28 audit
> leftovers on 2026-12-01. Items 2, 12 and 13 (indexer) moved to T226.
**Priority**: P1 unless noted | **Effort**: S-M each | **Source**: 2026-09-22 code audit + `RESEARCH/EXEGOL_REVIEW_2026_09_05.md` findings #3-#9. Items fixed in the same PR are in `TASK_COMPLETED/2609.md`.

**Dead or missing surface**
1. Scheduler UI: merged into 11 (one scheduler track).
3. **Parallel runs**: `parallel-run:changed` broadcast is in neither the capabilities IPC list nor
   preload (UI polls every 10s); `agents.cancelParallelRun` has no UI. If every spawn fails the
   run stays `running` forever (was T193.17, merged 2026-10-04).
4. **Dead surface** (P2): `agent:signal` / `agent:turn-boundary` broadcasts have no subscriber;
   tables `sessions`, `port_registry`, `host_metrics` unused; `scheduled_results` unused since
   T185.11 (run history is `scheduled_runs`; drop it); `queue.*` has no UI. Wire or delete
   (feeds T144).
5. **LLM tier-3 score persists (w3_009) but nothing displays it**: show it in Scoring/History or stop
   the paid Haiku call.

**Main-process stalls**
6, 7, 9: merged into 19 (main process off the hot path).
8. **Reattach replays up to 8MB ring snapshot through `callbacks.onData`** (`pty-host.ts` ~146):
   ~100-150ms blocking per live agent at startup, and it re-fires old status/OSC signals. Write the
   snapshot to the emulator only and seed the scrollback buffer tail directly.
   > Merged from the T184 reattach-replay leftover, T185.14 rest, T184.2 rest and the
   > `COMPETITIVE_UPDATE_2026_10.md` P2 "per-session flow control" on 2026-10-04.
   - (T184 leftover) `pty-host.ts` reattach hands the sidecar's raw snapshot to the renderer; the
     other replays go through the serializer (`getLiveSnapshot`). Sending the serialized snapshot
     there too would make the sidecar's `stripTerminalQueries` unnecessary (no bump to drop it)
   - (T184.2 rest) Queries while the app runs but no view draws the session: the sidecar answers
     DA1 only while no client is connected (app closed). With the app open, a hidden pane's xterm
     may not answer, and OSC 10/11/12 colour queries are never answered from the sidecar (T183.1
     terminal fidelity answers them in the renderer only). Needs main to tell the sidecar which
     sessions have a live view.
   - (P2) Renderer-acked flow control: the sidecar now pauses per session on main's socket
     (T202), but nothing waits for the renderer's xterm (terax `pty/output.rs`, klaudio 10d1e70).
   - Panes on screen still replay their full ring (up to 8 MB, ~150 ms fetch + ~135 ms parse
     each, measured 2026-10-08); hidden ones replay a 1 MB tail since T202.
10. **Polls**: GitPane / SmartGitAction / TerminalPanel poll git status + `gh pr view` every 15s;
    refetch on turn-end / commit / push events instead. The PR poll part is shared with T142.
    > Merged from the "Queue after 0.5.7" performance follow-ups (0.5.3 audit) on 2026-10-04.
    - `diff.gitState` every 15s per GitPane spawns 4 git + `gh pr view` (network): poll the PR on
      its own 2-5 min interval and invalidate after push/commit; `diff.status` repeats its git status
    - Polls keep running while the window is unfocused and hidden tabs stay mounted (panes of a
      hidden kept project already stop: `shown` from `ProjectScope`, 2026-10-21): wire
      TanStack `focusManager` to window blur/focus and `enabled: isVisible` on pane queries

**Left from the PR simplify pass** (P2)
16. **Settings defined three times**: the `Settings` type, `settingsSchema` defaults and
    `DEFAULT_SETTINGS` drift (that is how zod stripped the Ollama keys). Make
    `Settings = z.infer<typeof settingsSchema>` and `DEFAULT_SETTINGS = settingsSchema.parse({})`;
    reconcile `agentClis` (schema `[]`, constant 4 entries) first; nothing reads it (2026-09-28
    audit nit, merged 2026-10-04).
17. **Other untyped CustomEvents**: `switch-section` is typed now (`lib/switch-section.ts`); give
    `spawn-agent` and the rest a typed `WindowEventMap` so detail keys are checked at both ends.
18. **One apply-status helper**: status dedup covers the parser path only; the other 7
    `broadcastAgentStatus` callers still write the DB and broadcast on repeats.

**Main process off the hot path** (P1, Priority Order #4)
19. ~~Everything that blocks the main thread on a polled or per-flush path~~: shipped
    (`perf/pack-2`, `TASK_COMPLETED/2610.md`). Left:
    - Search: give the Rust walker a nested-`.git` scope so a workspace is one walk instead of
      the per-folder loop (the loop now runs async on the libuv pool, 2 folders at a time)

**From T193, the v0.5.0 pre-build audit**
**Distribution**
3. arm64 only: merged into T195.2.
4. node-pty `prebuilds/darwin-arm64/spawn-helper` has no exec bit; works only because
   `rebuild:native` builds `build/Release/spawn-helper`. chmod in an afterPack hook.
5. Dev and packaged share `~/.exegol` sidecar socket and pid (same SIDECAR_VERSION reuses each
   other's sidecar). P2.
6. `@exegol/core-rust` undeclared in `apps/desktop` (knip flags it; it ships by relative path via
   extraResources). P2.

**Agents**
10. `getAppSettings` falls back to defaults on bad JSON; the next update saves over the row.

**Pipelines and git**
12. `{{diff}}` in argv: merged into T183.11.
13. Without core-rust (`dev:ui`) runs silently use the project root.
14. Resume/Export pipeline mutations and Git stage/unstage have no onError; renamed or quoted
    paths break staging.
15. Pipeline snapshot restore runs on `project.path`; Rust refuses the cross-worktree restore (safe,
    now visible as a toast). Pass the run's worktree path.

**History, parallel, QA, files**
16. History adapters: merged into T191; the "resume from history" button is T181's "Resume from
    history".
17. Parallel runs Cancel / stuck `running`: merged into T185.3.
21. Tasks swallows errors; archiving can overwrite `tasks_completed.md`
    (`task-file-actions.ts:40`).
22. P2 debt: `trpcMutate<any>("agents.spawn")` x9; ~30 stale biome suppressions; unused renderer
    hooks (`use-trpc-mcp`, `-search`, `-budgets`, `-scoring`); MCP serverInfo version hardcoded 1.0.0;
    CLI package 0.4.0.

**Left from the 2026-09-28 audit** (not release blockers; moved here 2026-12-01)
- Files: unsaved edits are lost on rename of the open file (keep drafts in a store)
- Watching: a card waiting for input cannot be collapsed. QA: saving a test does not refresh the
  list. Tasks: auto-detect never retries once the project loads; `.gitkeep` overwrite; GitHub issue
  cards drag to nothing
- Nits: prompts empty-state wording; tray "Show/Hide" label stale; Parallel Runs promote has no error

---

### T195 — Distribution: universal build `added: 2026-04-15`
> Merged from T45 (CI/CD release pipeline, `added: 2026-04-15`) and T193.3 on 2026-10-04. T195
> itself was added 2026-09-24.

**Priority**: P2 | **Effort**: M

Notarization (since 0.5.4) and GitHub releases are done. The build is still arm64 only.
2. Universal build (Intel + Apple Silicon): core-rust for `x86_64-apple-darwin` too, the
   `@libsql/darwin-x64` binary (not installed today), node-pty x64; `target: universal` or two DMGs.
   (T193.3: arm64 only, `core-rust.darwin-arm64.node`, no `@libsql/darwin-x64`.)
4. Validate on someone else's Intel and Apple Silicon Mac: downloaded DMG opens with no warning;
   auto-update goes from one release to the next.
6. (was T45) Validation CI shipped (`.github/workflows/ci.yml`, PR #115). Remaining: tag-triggered
   package + release workflow, signing secrets (see `GUIDES/RELEASE.md`).

---

### T191 — Provider capability descriptor `added: 2026-08-11`
> Merged from T161 (session naming, `added: 2026-08-11`), T175.6 and T193.16 on 2026-10-04.
> T191 itself was added 2026-09-22. T200.9 (hooks for Codex and other CLIs, session id from the
> hook) extends it.

**Priority**: P2 | **Effort**: M | **Source**: merge of overlapping provider-knowledge items

Per-provider behaviour lives in at least five hand-synced tables. Declare it once on the provider
definition in `agents/registry.ts` so custom providers get it too. Absorbs:
- T165/T166: one descriptor table for the per-provider MCP config writers + token read chain
  (`exegol-mcp-config.ts`, 506 LOC), and derive the MCP wiring panel
  (`procedures/mcp.ts` `EXEGOL_MCP_PROVIDER_WIRING`) from it (`mcpConfigFlavor`)
- T181: `configDir` + `localHistory` (history readers, `skills/paths.ts`, `skills/importer.ts` and
  `agents/wrappers.ts` disagree: `"claude"` vs `"claude-code"`, two opencode dirs); `isEphemeral`
  instead of `cli_type === "shell"` in ~19 places
- T193.16 history adapters: opencode moved to SQLite (adapter reads JSON only); Gemini now uses
  `projects.json` folder names (adapter reads hashed `tmp/`)
- T161: `supportsSessionRename`, `resumeByName`. The spawn modal already offers resumable
  sessions by alias (shipped 2026-08-13). Still open: claude and codex can NAME a session (their
  own `rename`) and resume it BY that name (`claude --resume "<name>"`). Exegol keeps its
  codename separate, so after a restart the user renames by hand in each terminal. When Exegol
  assigns a codename, push it into the CLI's session name where supported and prefer name-based
  resume over the captured resume command: one identity, and `agents_list` names survive outside
  Exegol
- T175.6: `emitsTurnBoundaries`. Composer-ready should come from the PTY emulator, not a second
  parser: the round-7 `ESC[?2004h` sniff was removed (most TUIs enable it once at startup, so it
  never fired, and it cost a hot-path scan). The `HeadlessEmulator` already parses this mode; a
  `getBracketedPaste(id): boolean | null` accessor on PtyHost gives the tri-state if readiness
  detection is wanted
- T174: composer-ready marker + anchor per TUI
- T172: expected behaviour (asks for authorization before sharing, etc.)
- (was T163, merged 2026-12-01) MCP config injection: core shipped 2026-08-12 (PR #96, #97;
  devin and agy later). Left: live verify of the injected configs per provider, and the CLIs
  without one: aider, goose, amp, kiro, kilocode, crush, factory-droid (same shim command and
  per-agent token env, written at spawn into the agent cwd, revoked on exit)

---

### T192 — Evaluator: schema output, honest failure states, durable verdicts `added: 2026-09-22`
**Priority**: P1 when pipelines are in daily use, else P2 | **Effort**: M | **Source**: merge of T184.7, T183.14, review 2026-09-05 #10, T122 structured output

- Judge output is regex-scraped (`evaluator.ts:83`) with a silent score-0 fallback; failed judges'
  zeros enter the average, so an infrastructure or format failure can route the pipeline to "fix".
  Schema-validated output (tool parameter schema or `generateObject`), hard-fail when absent.
- Distinct states: valid verdict / provider failure / insufficient evidence; minimum valid judges
  before deciding.
- Resume-after-hold counts as human approval: bind the approval to the evidence reviewed; a later
  diff change invalidates it. Retry-after-provider-failure must not read as approval.
- Durable verdict rows per attempt (status, retry count) so an interrupted gate resumes.
- Report: deterministic checks and their commands before the model score.

---

### T181 — Session history per repo `added: 2026-08-18`
**Priority**: P2 | **Effort**: S remaining | **Source**: Antonio, 2026-08-18

Core shipped 2026-08-18 (see `TASK_COMPLETED/2608.md`): retention, the merged timeline, and
local-store adapters for claude-code / codex / opencode. Remaining:

- **Resume from history.** The rows carry the provider's own session id; the launch modal
  already knows how to resume. A local session Exegol never launched is the interesting case.
- **Retention** (one sub-section: purge UI, policy file, shell rows). Merged 2026-10-04.
  - **Purge UI.** Nothing is deleted automatically any more, and `oplog` stores git trees, so the
    DB grows. There is no user-facing way to reclaim it: Settings needs a size readout and an
    explicit "purge older than N".
  - **One retention policy**: retention has three homes and no statement of policy: the shell
    delete and the ANSI-memory delete in `cleanupStaleData`, plus `agent_events` at 30 days in
    `notify-handler.ts`. One `db/retention.ts` declaring per-table policy, invoked once.
  - **`shell` rows are still deleted at startup**, so a terminal tab never appears in history.
    Correct today (no task, no score); revisit if plain terminals become worth remembering.
    Deeper, from the round-9 simplify: the *trigger* is wrong. Every other part of the shell
    lifecycle is handled at EXIT (`agent-session-callbacks.ts` skips scoring/memory/final_output;
    the renderer store auto-cleans on final status). Delete the row where the shell ends and the
    startup sweep disappears; it also currently runs before `runStartupRecovery`, whose
    reattach has explicit handling for shells still alive in the sidecar.
- `cli_type === "shell"` literal in ~19 places (`isEphemeral` capability): moved to T191.
- **Derive `capabilities.json` instead of hand-maintaining it.** The parity test stops a
  procedure shipping dead, but it also makes the trpc half of the allowlist a copy of the
  router — it can no longer deny anything. The property worth keeping is deny-by-default for
  a compromised renderer (browser panes are webviews in this app), so the fix is to mark
  intent AT the router (a `rendererProcedure` builder or `.meta({ exposed: true })`) and
  generate the file from that, asserting only "exposed ⇔ listed". Then a new procedure is
  denied until someone opts it in.
- Normalize paths inside `db/queries/path-claims.ts`: moved to T175.4 (in T165).
- Per-provider filesystem knowledge (`configDir`, `localHistory`): moved to T191.
- (was T182.8, merged 2026-12-01) **`listSessionHistory` pagination has no pager yet**: the
  `, a.id DESC` tiebreaker shipped, but `history.list` still takes no `offset` and the UI has no
  paging. Add both together.

---

### T166 — MCP shim architecture (deferred from the 2026-08-12 shim review) `added: 2026-08-12`
**Priority**: P2 | **Effort**: M-L | **Source**: 4-agent shim /simplify — security + correctness landed same day; these are the architectural residuals

(Input caps and the credential warning shipped 2026-08-16; see `TASK_COMPLETED/2608.md`.
The `.gitignore` upsert bullet was DROPPED: [[T173]] settled that Exegol must not gitignore
files a team may legitimately version — the warning goes to the human instead. The sidecar's
own NDJSON reader, `session.clear` and the linear `createNdjsonBuffer` shipped 2026-10-01; see
`TASK_COMPLETED/2610.md`.)

- **`hello` handshake on connect**: the bridge now sends `hello` with its token and ppid on every
  connect (MCP connection state per agent). Left: shim version and token source in it, so today the
  server logs `shim #7` and cannot tell a returning shim from a stranger, nor a stale one
  from a current one. With it: "3 agents on an outdated shim — restart those sessions"
  becomes a surfaced, actionable state instead of an invisible failure. Also lets the shim
  `report` its own state (outbox depth, outage duration, token source) into the activity
  ring — today the shim is observability-dark (stderr is swallowed by the CLI).
- **Shim as a thin pipe**: forward raw MCP messages (`mcp_message {token, msg}`) so
  initialize/ping/tools-list/tools-call/result-encoding all run in the RUNNING app. What
  stays frozen in a shim then is irreducible: framing, token resolve, reconnect (~60 LOC
  vs ~270). Every future drift stops needing a per-method proxy.
- Descriptor table for the per-provider config writers: moved to T191.
- **Drop `EXEGOL_ACCESS_MODE`**: display-only, stale by construction (never rewritten when
  the user changes mode), never delivered to codex; enforcement is 100% server-side.
- codex cwd→token 1:1: moved to T173.
- **Socket squat probe**: `connect()` succeeding is treated as "another Exegol owns it" —
  verify `lstat` isSocket + uid, and handshake before trusting; surface "refused to start"
  in the MCP panel instead of one log line.
- Extract `provisionAgentMcp`/`deprovision` out of `buildPtyInvocation` (a command builder
  that writes files, mutates the token registry and starts a socket server).

---

### T173 — Per-session MCP identity, no token in a repo file `added: 2026-08-13`
**Priority**: P1 (security hygiene) | **Effort**: M | **Source**: Juanito, 2026-08-13 · merges T166 codex cwd→token, T170.2, T182.1

Shipped: no token in a repo file (2026-10-15, configs carry `EXEGOL_MCP_TOKEN_PATH`); codex gets
its token per session with `-c`; opencode starts `--standalone` and Gemini reads the env alias
`EXEGOL_MCP_SESSION` (2026-12-01, `TASK_COMPLETED/2612.md`). Measured 2026-12-01 with a probe MCP
server and two sessions each: opencode 2.4 through its background service gave the second session
the first one's env and `OPENCODE_CONFIG_CONTENT`; `--standalone` gave each its own. Gemini 0.71
drops env names matching TOKEN, KEY, AUTH, SECRET and the like (`sanitizeEnvironment`); read in its
bundle, not run live (the probe folder was not trusted).

Left (2026-12-15, #699: each session now logs `[ExegolMcp] <id> (<cli>) calls with its own token` or another session's, read that after using two sessions of one CLI in one folder):
1. Devin and Antigravity: not measured (Devin showed nothing in the probe; agy is not run from
   here). Same probe: two sessions in one folder, each with its own token in the env.
2. Gemini live: two sessions in one trusted folder, each reaches Exegol as itself.
3. Continue in a shell (`agents-resume.ts`) writes `opencode -s <id>` without `--standalone` and a
   typed CLI has no session token: out of scope for now, decide whether to wire it. Same limit
   when opencode's version cannot be read or the person set `--server`: it starts on the shared
   service, logged as `[Spawn] <id> opencode ... without --standalone`.
4. Then close the forgery hole (was T182.1): `ppid` is client-supplied, so `resolveContext` can
   take the identity of a sibling whose CLI pid the caller names (access capped at its own
   token). Once every wired CLI carries its own token, require `resolveByParentPid` to land inside
   the token's own bindings and delete the fallback, the multi-binding registry, the `ps` walk and
   the `-32003` ambiguity path. A CLI that cannot forward: a unique cwd per session, or refuse the
   second.

---

### T165 — Agent messaging and coordination follow-ups `added: 2026-08-12`
> Merged on 2026-12-01: T162 (rooms), T169 (worktree coordination), T170 (durability and
> idempotency), T172 (orchestration primitives), T175 (round-7 follow-ups), T209 (ideas from
> ttt), T221 (watch and message without getting in the way), T182.4, T182.6, T183.5, T183.9 and
> T183.10. Old keys are kept as labels so references still resolve. Shipped since they were
> filed: `request_id` with payload fingerprint on `agent_send`, `inbox_post` and `inbox_reply`
> (`w3_050`), the wake-chain cap, held-by reasons, and colabs with inbox threads (T217), which
> cover part of what rooms were for.

**Priority**: P2 (T172 items P1) | **Effort**: M, split before starting

#### Delivery and receipts
- (T175.1) **`consumed` means two different things.** Pull-consumed is a receipt (the agent's own
   authenticated call); turn-consumed is an inference ("a boundary happened after we wrote bytes")
   that a swallowed submit would report as read. Either add provenance (`via: "pull" | "turn"`) or
   reserve `consumed` for evidenced reads and call the inferred one `presumed_read`. Absorbs T183.7:
   mcp_agent_mail asserts it (`ack_required` → `acknowledge_message` → `ack_ts`, plus a "sent N ago,
   still unacked" view).
- (T175.2) **`MAX_MESSAGE_CHARS` (12 000) is now incoherent with pointer delivery.** The cap existed because
   of the paste; bodies now travel as JSON over a socket. The cap is exactly what forces senders to
   split at send time — the bug pointer delivery was built to kill. Raise it hard, or drop it and
   bound total queued bytes instead.
- (T183.10) **A hook is a second delivery route.** We already own the channel (T123 per-agent `--settings`).
    A `SessionStart`/`PostToolUse` hook printing unread mail costs zero PTY risk and covers exactly
    what injection cannot: an agent parked on a permission dialog (we correctly refuse to inject),
    providers with no boundary signal, and post-restart. INVERT both of their defaults — theirs
    re-prints already-read mail on every Bash call, a permanent token tax.
- (T221) Delivery proof through the prompt hook, and a deadline
- (T182.4) **A `queued` message whose receiver's pane was closed reports `delivered: false` on
   retry** — `agent-messaging.ts#duplicateResult` → `getMessageEntry` returns undefined when
   either FK is NULL, and `messages` FKs are `ON DELETE SET NULL`. Closing a pane now archives
   rather than deletes (shipped), so this needs a real delete to trigger — but denormalizing
   the sender/receiver ids onto the message row would close it for good.
- (T182.6) **The MCP activity ring loses "connected but never spoke"** — `exegol-server.ts` announces
   a connection lazily on the first non-`check_path` message, so a shim that connects and dies
   before its first `list_tools` produces zero records. Announce on the first AUTHENTICATED
   message instead.
- (T209) **Coalesce a burst to one target**: two or more agents messaging the same one get one notice per boundary ("3 waiting from X, Y; call messages_check") instead of one turn per message. `deliverPendingAgentMessages`, `formatInjection`
- (T209) **`replace_key` and `ttl` on `agent_send`**: a newer status ping supersedes the queued one, stale ones expire. `exegol-protocol.ts`, `exegol-tools.ts`, a `w3_` migration
- (T209) **Read another agent's screen** as an MCP tool (borders and spinners stripped, grep), gated by access mode. Main already holds every ring
- (T183.9) **`agents_list` spans every project** (`listActiveAgents` filters by status only) and cross-project
   `agent_send` is unrestricted. Theirs has a per-agent contact policy
   (`open|auto|contacts_only|block_all`) and a deliberately vague rejection that does not leak
   whether the recipient exists.

#### Durability and idempotency (T170)
1. **Generalize idempotency to the RPC layer.** Today only `agent_send` is safely
   retryable, and the retry is performed by the MODEL following prose. The shim already has
   a per-call id — make it stable across reconnects and have the server replay the recorded
   response for a repeated id. Then every tool is retryable and the shim can retry itself.
   Build it when the SECOND tool needs it, not with another bespoke key. Absorbs T183.8: the
   same `client_key` with a different body silently returns the old message; store a payload
   fingerprint and error on mismatch.
2. Tokenless config: moved to T173.
3. **Durable delivery outbox.** Absorbs T183.12 and the T174 DDL note: deliveries table with
   lease token, `attempt_count`, `next_attempt_at`, dead-letter, written in the SAME transaction
   as the terminal turn event; one outstanding delivery per run enforced in DDL, replay until ack.

#### Claims and worktrees
- (T175.3) **The worktree preference is honoured by 1 of 4 launchers.** `SpawnAgentModal` reads it;
   `QuickLaunchBar` and `EmptyPaneContent` omit `useWorktree` entirely (→ shared tree) and
   `ParallelSpawnModal` hardcodes `true`. If it is a project property it belongs in
   `projects.default_isolation` (that table already has `default_branch`/`default_ide`) and should
   be read in `agent-spawn-flow`, not per call site. Matters more now: whether a spawn shares the
   tree decides whether path claims are load-bearing or dead code.
- (T175.4) **Claims track: no human surface, no TTL, prefix-only overlap.** Zero tRPC/UI references: the
   user arbitrates a stuck claim but cannot see or break one, and a stuck `waiting_input` agent holds
   its files forever (`w3_004_path_claims` has no `expires_at`). Absorbs:
   - T183.3 TTL: mandatory, clamped [60s, 1y], default 1h, plus renew, force-release, expiry sweep
   - T183.4 globs: `pathsOverlap` (`path-claims.ts:46`) is `a===b || startsWith`, so
     `src/**/*.test.ts` never overlaps `src/auth.test.ts`. Conflicts with the T172.1 decision
     ("NOT globs", module header): decide before building
   - T181/T182.2 residual: `canonical()` inside `db/queries/path-claims.ts` on insert and every
     comparison, so no caller can store an unresolved path
- (T175.5) **`warnIfCommittable` is a log line nobody reads** for a credential in the user's repo. The
   NotificationBus already carries `resource:warning`/`budget:warning`; this deserves the same.
   (Made async in round 7 so it no longer blocks the spawn path.)
- (T183.5) **Commit-time guard.** Our own tool description already admits "writes through shell commands are
   never intercepted". Their `pre-commit` hook reads active reservations from JSON in the git archive
   — so it works with the server DOWN — and blocks by default with an explicit bypass env var. We
   block BEFORE the write, they block after the work is done; the answer is both, not either.
- (T169) Worktree coordination model (coordinator + workers):
Two shapes, both real, and messaging should serve each:
- **One repo, one folder**: the coordinator (e.g. Juanito) holds the main checkout; helpers
  get their own temporary worktrees so parallel edits don't collide, and hand work back as
  commits/PRs the coordinator reviews. Needs: spawn-with-worktree from a link/room, and the
  coordinator being told the branch/PR to review.
- **Front + back (separate folders)**: no worktree needed — the folders already isolate.
  The coordinator's value is sequencing and review, not conflict avoidance. This is the
  cross-project case, so the origin line in the message header matters.

Depends on the T162 link roles (reviewer/feedback) and pairs with T166's per-agent MCP
identity, which is what makes several agents in one cwd viable at all.

#### Orchestration and rooms
- (T172.2) **Reports are claims, not evidence.** Both agents reported "lint clean, tsc exit 0" and both
   were telling the truth — but the coordinator could only know by re-running everything. The
   bus carries prose only. Note Exegol ALREADY observes the diff (T130 evidence, oplog, scoring):
   the right altitude is Exegol ATTACHING what it verified (files touched, diff hash, exit codes)
   to a message, not a self-reported `artifacts` field the agent fills in.
- (T172.3) **`status` is too coarse.** `running`/`waiting_input` doesn't say whether an agent is on MY
   task, finished and idle, or off doing something else. Needs task-level state: who assigned
   what, and where it is.
- (T162) Phases 1-2 (directed links + roles, `agent_link`) shipped 2026-08-12 (PR #101).
  Pending from them: dashboard link UI (link icon on cards), `once:false` recurring links
  live-verify. **Rooms**: N-agent membership, a message to a room fans out (one per boundary
  per member), the human sees the thread; absorbs T172.4 broadcast and T183.6 threads that
  survive a restart (`thread_id` column). Weigh against colab threads (T217) and T213's
  "rooms as group chats" before building
- (T221) A `watch` role on `agent_link`: the parent hears when a child stops on a question or
  stalls. To weigh: here or in Orbital

#### Code cleanups (T165)
- **Lifecycle event emitter**: `broadcastAgentStatus` (a transport fn) still owns delivery + link firing + `getDb()`, forcing the documented import-cycle workaround. Extract an in-main `agent:turn-ended {agentId, reason}` emitter (notifications/bus pattern) that agent-messaging subscribes to once at bootstrap; spawn-env goes back to broadcast+tray.
- MCP config writer table + wiring panel from the registry: moved to T191.
- Per-session token identity: moved to T173.
- **SessionAlias window-listener → store**: `renamingAgentId` field in the workspace/agents store instead of N window listeners.
- **mapLinkRow → zod** (agentLinkRowSchema) to match every other table's validated mapping.
- **AgentDashboard card pass-through CSS** depends on SessionAlias's internal `group/alias`
  button class: give SessionAlias a prop instead.

---

### T174 — Ideas from competitor reviews `added: 2026-08-13`
> Merged on 2026-12-01: T174 (Orca), T179 (Athas), T183 (monocode, mcp_agent_mail_rust,
> proliferate), T184 (fx, eve, pullfrog, openchamber, clay) and T200 (October review, 48 repos).
> One list of adoptable ideas; each keeps its old number so references (T200.1, T183.2...) resolve.
> The messaging items (T183.5, .9, .10) moved to T165.

#### T200 — October competitor review (2026-10-04)
**Priority**: P1 for items 1-13 | **Effort**: varies | **Source**: 48 repos (spark tag `exegol`),
two waves. Evidence, P2 and P3 items: `docs/RESEARCH/COMPETITIVE_UPDATE_2026_10.md`.

Quick ones first (S):
1. ~~Pre-trust the folder~~ and the per-repo run-command review: both shipped (2026-10-04,
   2026-12-01, `TASK_COMPLETED/2612.md`). Left: Makefile targets and package.json scripts stay
   outside the review; the launcher shows their command (`make dev`), as typing it would.
11. Bundled orchestration skills on our MCP tools (paseo).
13. Send diff comments to the agent (emdash).

Then (S-M / M):
4. ~~Follow-up queue + steer~~ shipped 2026-10-04 (`feat/queue-steer`, `TASK_COMPLETED/2610.md`).
5. ~~Per-turn snapshot, "changes this turn", Undo turn (extends T129)~~: shipped on
   `feat/undo-turn` (`TASK_COMPLETED/2610.md`), Claude Code hook turns only. Left: the per-file
   history below, and turn snapshots for CLIs once they have hooks (item 9).
   > Merged from T179.2 (`added: 2026-08-13`) on 2026-10-04: **per-file local history** as a view
   > over the same snapshots. Athas keeps per-file snapshots with `reason: save | auto-save |
   > restore | manual`, content hash, size, and restore-with-diff (`local-history-api.ts`). More
   > valuable for us because AGENTS edit the files: the oplog stores git trees per operation, so
   > there is no way to open one file and see its timeline after an agent touched it.
6. ~~Answer agent questions~~ shipped 2026-10-04 for numbered prompts read from the screen
   (`feat/answer-prompts`); left: notification buttons, the hook body as a cross-check. Was:
   Answer agent questions from the Dashboard / notification (PermissionRequest hook body,
   `ask_user` MCP tool). T133 (remote channel) depends on this.
   > Merged from T171 (`added: 2026-08-13`) on 2026-10-04: **signed authorization over the agent
   > bus.** When a step genuinely needs the user, the bus has no way to carry an authorization the
   > receiver can verify (draco refused Juanito's word and stayed blocked until Antonio went to its
   > terminal by hand). An agent escalates through the channel; the user approves once from
   > Exegol (NotificationBus + Attention Inbox); the receiver gets an authorization **signed by
   > Exegol**, never relayed by the requesting agent. Pairs with T169's ownership question. A
   > human → agent send from the Dashboard thread needs a sender Exegol verifies (the removed
   > `messages.send` accepted any sender and never delivered).
7. React to PR checks, reviews and conflicts: merged into T142 on 2026-10-04.
9. Hooks for Codex and other CLIs, session id from the hook: extends T191. Already there: codex
   `hooks.json` is merged globally by `agents/wrappers.ts`; Claude's session id from the hook
   shipped in #124.
10. Stuck-agent watchdog ladder. First step shipped 2026-11-04 (stuck turn alert,
    `agents/stuck-turn.ts`, `TASK_COMPLETED/2611.md`, with its follow-ups listed there); left: the
    ladder past one alert.
    > Merged from T184.15 (`added: 2026-08-22`) on 2026-10-04: **a CLI's own journal is a
    > liveness signal, not just history.** clay writes a turn as `"pending"` BEFORE the request and
    > rewrites it after, so a trailing `pending` means "running right now": scrape-free,
    > ANSI-immune. Extends T181's store readers from "what happened" to "what is happening".
12. Agent-driven UI over MCP (`pane_open`, `notify`).

#### T184 — fx, eve, pullfrog, openchamber, clay (2026-08-22)
**Priority**: P1 for item 5 (daily-readiness list) | **Effort**: varies | **Source**: 4-agent read
of the repos Antonio brought + fx.sh docs. Clones under `_repos_2_learn/github.com/`. Every claim
about OUR code below was reproduced before filing. The observability finding (14), the
permissions framing, the refuted claims and the not-worth-copying list moved to
`RESEARCH/COMPETITIVE_UPDATE_2026_08.md` on 2026-10-04.

(Item 1, pipeline evidence lost once the agent commits, shipped 2026-09-22 in PR #115; see
`TASK_COMPLETED/2609.md`. Items 3-4 and the DA1 half of 2 shipped 2026-10-01; the rest of 2 and
the reattach-replay leftover moved to T185.8.)

Left from the simplify of the sidecar batch (judged out of its scope):
- Process cleanup on close lives in main's `PtyHost.kill`; the sidecar's lease exit and SIGTERM
  handler still hang up only the shells. Move `terminalProcesses` + `terminateAll` into the
  sidecar with the next `SIDECAR_VERSION` bump
- One kill-with-escalation helper for `terminateAll` and `killDevServer` (one pid-reuse guard)
- The renderer's DB sync only adds agents: dropping ones the DB no longer has would make the
  store converge without relying on broadcasts
- Clear Terminal does not reach Dashboard mirror cards (they keep the old screen until a refit)

**Spawn and lifecycle (pullfrog).**

5. **beforeAgent (rest)**: the terminal now says the hook failed and the agent starts anyway
   (TASK_COMPLETED 2026-09-24). Still missing: tell the agent in a `SETUP HOOK FAILED` prompt
   section, and a longer hook timeout (theirs 10 min, ours 2).
6. API key liveness: merged into T183.2.
7. Evaluator output is regex-scraped (`evaluator.ts:83-91`): moved to T192.
8. Merge PR guard and 9. PR body footer: merged into T142.
10. **Stop-hook gate.** A 15-line bash hook curls a localhost server that can answer
    `{decision:"block", reason}` — the agent cannot end its turn with a dirty tree or an unmet
    contract. We already write per-agent hook settings AND already run a node binary from a PreToolUse
    hook, so the plumbing exists. Highest leverage per line in that repo.
11. **Effort as a `[0,1]` position** mapped onto each CLI's own published ladder, always rounding
    DOWN so it can never cost more than asked. We have no effort concept at all.
12. Lazy context (paths, not payloads): merged into T183.11.
13. Deterministic pre-compaction: merged into T183.1.
15. CLI journal as liveness signal: merged into T200.10.

#### T183 — monocode, mcp_agent_mail_rust, proliferate (2026-08-19)
**Priority**: P1 for items 1-3 | **Effort**: varies | **Source**: 3-agent read of the repos Antonio
brought (2026-08-19). Clones under `_repos_2_learn/github.com/`. Every claim about OUR code below
was re-verified before filing.

(Terminal fidelity — alt-screen fit and OSC 10/11/12 replies — shipped 2026-08-19 under the
name "T183.1" (PR #114); see `TASK_COMPLETED/2608.md`. That name predates this list: item 1
below, context occupancy, is still open.)

**The two product-level misses (monocode).**

1. **Context-window occupancy is a number we do not have.** Every `token_usage` query we own is
   `SUM(input + output)` — cumulative SPEND. Occupancy is a different quantity and the actionable
   one ("am I about to get compacted?"). Their framing is the insight: it is a LEVEL, not a total —
   each turn reports the size of the prompt it just sent, so the newest reading REPLACES the
   previous one and compaction is free (after compacting, the next report is simply smaller). And
   the window size is read from the CLI (`modelUsage[*].contextWindow`), never from a model table
   that goes stale. Ring in the terminal toolbar, amber 75% / red 90%.
   → `main/tokens/log-parser.ts`, `renderer/components/terminal/TerminalToolbar.tsx`, a wave migration.
   > Merged from T184.13, the 2026-09-28 audit token-price nit and the `COMPETITIVE_UPDATE_2026_10.md`
   > P2 "real cost from CLI events" on 2026-10-04 (one tokens and context track).
   - (T184.13) **Deterministic pre-compaction, ~30 lines and no API call**: at 90% of budget keep
     the last N turns whole and collapse older TOOL RESULTS to a marker. LLM summarization stays a
     manual user action: an automatic LLM compaction "risks failing exactly when the context is
     already overloaded" (clay + monocode). We have no compaction logic at all, only
     `diff-budget.ts` and a 2000-token memory cap.
   - (audit 2026-09-28) Costs are fixed at import from a hardcoded price table (the Pricing editor
     changes only one table).
   - (P2) Real cost from CLI events (claude `total_cost_usd`, codex events), stored as unknown,
     never 0, when the CLI does not report it.
2. **Partly shipped 2026-10-04**: the Sparkles commit message runs through the logged-in CLI
   (`lib/claude-print.ts`, `claude -p` with no tools, MCP, settings or session). Left: an opt-in
   Settings toggle for the background ones (scoring, evaluator, evidence), which would spend the
   user's plan limits unseen, and a key liveness probe. Original finding: **Four features are
   dark until the user pastes an API key**: `agents/scoring.ts`,
   `ipc/procedures/diff-ai.ts` (the Sparkles commit button), `pipeline/evaluator.ts`,
   `pipeline/evidence.ts` — all through `callAnthropicMessage` with `x-api-key`. monocode spawns the
   user's ALREADY-AUTHENTICATED `claude` headless and isolated
   (`--no-session-persistence --strict-mcp-config --mcp-config '{"mcpServers":{}}' --settings '{"disableAllHooks":true}'`)
   for commit messages, PR titles and branch names. No key, nothing to configure, no double payment.
   → new `main/lib/headless-claude.ts` behind the existing `callAnthropicMessage` signature, API key
   as fallback.
   > Merged from T184.6 and the `COMPETITIVE_UPDATE_2026_10.md` P2 "credential verdicts" on 2026-10-04.
   - (T184.6) **We check that an API key exists, never that it works.** `doctor.ts:339` tests for a
     non-empty string, so a revoked key passes the doctor and fails inside a PTY at spawn.
     pullfrog's 40-line liveness probe returns `alive | dead | unknown` with a 5s timeout, and only
     lists providers whose live-200 AND bad-key rejection have both been measured; `unknown` never
     rewrites a working config. Probe the key as the fallback path.
   - (P2) Fault taxonomy and credential verdicts: "crashed" gets a cause; Doctor ranks a
     subscription over an API key (pullfrog `providerErrors.ts`, `credentialPool.ts`).

**The coordination gaps (mcp_agent_mail_rust).** Verified against our code, not taken on faith:

3. Claims TTL and 4. glob overlap: moved to T175.4 (claims, in T165).
6. Threads: moved to T162 (rooms, in T165). 7. Asserted ack: moved to T175.1 (in T165). 8. Idempotency payload
   fingerprint: moved to T170.1 (in T165).
**The pipeline handoff (proliferate).**

11. **We pass terminal scrapings between steps.** `{{previousOutput}}` resolves to `outputSummary`,
    which is read from the previous agent's SCROLLBACK (`pipeline-helpers.ts:33`), and `{{diff}}` is
    an inlined git diff. They hand off through FILES — `.proliferate/context/<runId>/NN-slug.md`,
    referenced as `@doc:slug` — and never pass a diff at all: a reviewer is told to inspect the
    worktree itself, with only a manifest of changed files and per-file diff hashes stored. Strictly
    less lossy, far cheaper in tokens, and survives a restart for free.
    → `main/pipeline/context.ts`, `pipeline-step-handler.ts`, `packages/shared/src/types/pipeline.ts`
    > Merged from T193.12 on 2026-10-04: `{{diff}}` (up to 16 MiB) goes into argv; over ~1MB the
    > spawn fails. Pass via file.
12. Durable delegation outbox: moved to T170.3 (in T165).
13. **One documented canonical lock-acquisition order.** We acquire worktree locks, DB writes and
    sidecar RPCs in whatever order each call site needed. (The fan-out cap half was dropped
    2026-10-04: no MCP tool spawns agents.)
14. Durable judge verdicts: moved to T192.

(The not-worth-copying list moved to `RESEARCH/COMPETITIVE_UPDATE_2026_08.md` on 2026-10-04.)

#### T174 — Orca (2026-08-13)
**Priority**: P2 | **Effort**: varies | **Source**: 2-agent code read of stablyai/orca, 2026-08-13
(clone at `~/_repos_2_learn/github.com/stablyai/orca`)

Orca is a mature Electron orchestrator (~311k LOC, ~1:1 test ratio). Read for how it solves what
we solve. **It does not use MCP at all** — its agent-facing API is the `orca` CLI, invoked via
Bash. Confirms MCP-vs-CLI is a genuine fork, not a right/wrong; we stay on MCP (schema-validated,
no Bash permission needed), accepting that a provider without MCP can't participate.

Already adopted 2026-08-13: pointer-not-body delivery for long messages, submit on a separate
write, closing the paste on the failure path, boundary-signals-beat-quiescence.

Still worth taking, roughly by value:
- **Per-provider composer-ready spec** (lands in T191) (`src/shared/draft-paste-ready-scanner.ts:26-70`): each TUI
  declares a marker + anchor (codex `›`, opencode `ESC[?25h`, grok `❯` anchored to alt-screen and
  REVOKED on exit because starship uses the same glyph). We took the provider-agnostic half
  (`ESC[?2004h`); the per-provider table is the precise version.
- One-outstanding-delivery-per-run in DDL + replay-until-ack: moved to T170.3 (in T165).
- **Declare which signal is authoritative and which is fallback.** We run THREE paths for one
  job — OSC-777 through the PTY, hook events dropped as files, and the scraped output parser —
  with the precedence living implicitly in the order of `if`s. That has already cost us: the
  `oscDeliveredAgents` guard exists because two paths applied the same signal twice, and the
  `ESC[?2004h` composer sniff was added and removed the same day for the same reason. Orca types
  it (`pane-agent-evidence.ts:80-117` returns `source: 'hook'|'title'|'none'` with
  `confidence: 'authoritative'|'fallback'`, hooks going stale after 30 min); Superset runs a
  SINGLE path. Either discipline beats three mechanisms racing. Cheapest version: one resolver
  returning `{status, source, confidence}` instead of scattered `continue`s. Related (from the
  T123 verify, 2026-07-09, optional): the OSC-777 → PTY path does not deliver for claude-code
  (it captures hook stdout); debug OSC delivery or drop the OSC hooks in favour of file events.

  Comparison that prompted this (Superset, via Antonio 2026-08-13): one shared `notify.sh`
  registered in each CLI's own config, identity via `SUPERSET_AGENT_ID`, an early `exit 0` when
  not inside a Superset terminal, POSTing to the host. Our `agents/wrappers.ts` is the same
  design arrived at independently, guard included — so the hook itself needs nothing. Two
  differences worth weighing: they hook `SessionStart`/`SessionEnd` (we infer session start),
  and both Superset AND Orca chose HTTP where we drop files. File-drop needs no port or token
  and survives the app being down; HTTP gives the hook a status code and does not depend on
  `fs.watch`, which loses events under load on macOS. Our events dir being empty proves we
  consume, not that nothing was missed.

- **Preamble that bans the agent's native ask-user UI**: a worker opening its own TUI prompt hangs
  the coordinator invisibly. Exactly the failure we hit with codex demanding authorization.
- **Never collapse "can't tell" into "dead"** (`src/main/daemon/AGENTS.md`): only a positive signal
  proves occupancy; a timeout proves nothing. Our crash-recovery alive/dead classification is that
  bug class.
- Symlinked shared `node_modules` and background worktree deletion: merged into T142 (worktree
  hygiene).

#### T179 — Athas (2026-08-13)
**Priority**: P2 | **Effort**: S-M each | **Source**: competitor read, clone at
`~/_repos_2_learn/github.com/athasdev/athas`

Checked first: **the WebAssembly terminal engine is not for us.** Athas ships `ghostty-web`
behind a feature flag with `status: "experimental"`, `default: false`, and keeps the FULL
xterm.js addon suite alongside it — an alternative engine, not a replacement. Because the wasm
engine has no addon ecosystem they hand-rolled search and serialize, and their serialize
returns PLAIN TEXT (`translateToString(true)`). Our reattach depends on ANSI-preserving
serialization (`headless-emulator.snapshot()` via SerializeAddon) — plain text would destroy
exactly the fidelity we fixed on 2026-08-13. Revisit only for VT correctness, never for speed.

Worth taking:
1. **Feature flags as a system.** Every Athas feature carries id/name/description/icon and an
   optional `status: "experimental"`, plus a settings search index. The ghostty case is the
   argument: it lets you LAND something risky off-by-default instead of not landing it. We have
   been shipping large changes with no flag at all.
2. Local history: merged into T200.5 (per-file view over per-turn snapshots).
3. **`persistentCommands`** — last-used commands float to the top of the palette. Tiny.

(Item 3, run actions, shipped 2026-08-16; see `TASK_COMPLETED/2608.md`. LSP code lens stays
out — it needs an LSP we do not have.)

---

### T217: Colabs, inbox and notes (design first) `added: 2026-11-06`

Design, decisions and plan: `docs/RESEARCH/COLABS_INBOX_NOTES_DESIGN_2026_11.md` (section 9, Plan). Steps 0-4 and 6 (inbox, colabs, notes, Memory and Knowledge retired, Forward / Save as note / Send as issue), step 7 part 1 (`exegol://capture`, `exegol inbox add`) and colab notices shipped: `TASK_COMPLETED/2611.md`, 2026-11-06 to 2026-11-23. Left:
- Step 5: measure on Irma and the blueprint across Claude Code, Codex and Devin (do they write, do they close, is it worth keeping)
- Step 7 part 2: the browser extension, and research the system right click
- Step 8 (only if asked for): phone, review pass

### T218: Recover sessions after an API or network error `added: 2026-11-06`

Done through the Commander (`session_retry`, T224, in `TASK_COMPLETED/2611.md`): it continues a session whose last turn is an API or network error, 3 times an hour. Left: the same with no Commander running (a sweep of its own, after about 3 minutes), the sessions in that state listed in the UI, and the error lines of Codex and the other CLIs taken from real samples. Never retry a turn waiting on a person. Hide's `watch` is a reference for the timing.

### T219: Sessions survive an app update `added: 2026-11-06`

From the Hide comparison. Done: a compatible sidecar with live sessions stays through an update (`SIDECAR_COMPATIBLE_SINCE`). Left, on hold until Rigo and Neptali report on Windows: Windows still stops the sidecar on every update because the installer cannot replace files in use, and a forced replacement still ends PTYs. Running it from a versioned copy outside the bundle means copying Electron per version or a small native holder, plus several sidecars at once in `PtyHost`. Design, not code, from Hide: its licence is FSL-1.1.

### T224: Commander, what is left `added: 2026-11-07`
**Priority**: P2 | **Effort**: M | **Source**: Antonio. Phase 1 is in `TASK_COMPLETED/2611.md`;
design in `RESEARCH/COMMANDER_DESIGN_2026_11.md`.

- Phase 2 leftover: installing a newer CLI release for a session (today it only restarts onto an
  installed one), and the feed's window and cap tuned on real days
- Phase 3 is built (alert_person, floating chat): hear the chime, see the notice and try the
  floating chat live
- Acting for the person (Antonio, 2026-11-10): a session refused a Commander instruction because the owner had not authorized it, which is right for deletes and drastic changes but blocks an approved PR merge. Idea: when the person approves something in the Commander's chat, Exegol (not the Commander) marks the message it sends as on the person's behalf, only with a recent message of theirs, never for destructive actions
- Decide whether its project stays out of Company and the project lists
- Combined view (Antonio, 2026-11-09): built as a third tab to compare. Decide which stays: Commander and Company apart, or Combined; then remove the loser, remember the Commander panel's width, and pick its side
- First run for someone else (Antonio, 2026-11-09): a clean machine must reach the Commander's prompt with no terminal step. Claude's trust gate is pre-answered; check each other CLI's first-run prompts in its home (Codex's trust prompt, logins) and answer or show them. And a first look: on its first start the Commander reviews the fleet and says what needs the person, with that state shown in the tab ("Reviewing the fleet") instead of an empty chat
- A session at its prompt counted as holding a draft with nothing typed (Antonio, 2026-11-09). Fixed on 2026-11-10: keys that add no text no longer restart the 10 minutes, so a wrong count ends 10 minutes after the last text change. Still unknown: what left the count above zero (the `[Draft] <id> started` and `queue held: draft (N char(s), ...)` lines of a live round show it). Word and line deletes the bytes cannot size (Ctrl+W, Option+Backspace, Ctrl+K, Esc Esc) are the likely cause; a fix that does not guess would read the CLI's prompt box on screen
- A file path or link clicked in a chat on Commander or Combined leaves the Dashboard for the project's layout (Antonio, 2026-11-10): open it in place (the file window, a browser) and keep the view
- Directing sessions (Antonio, 2026-11-10): he opens named sessions in a project and tells the Commander which one works and which review; the Commander sends each its instruction and follows the exchange. The principal is the first live session created in the project (following `resumed_from`), later ones are secondary, and another can be marked. The see step is built (`main` and `talks_with` in `fleet_status`, `session_messages`, a feed line when they write; in `TASK_COMPLETED/2611.md`). The manual mark is built too (a Main control in the session's toolbar, a Main badge on Company desks and the Commander's fleet; in `TASK_COMPLETED/2611.md`). Pending: direct (one tool for worker plus reviewers, an alert when the cycle ends or stalls). Open: whether the Commander only watches a review cycle or may push it. Elements from Roma to weigh for the order itself (returned apart from status, a message on every write, a liveness rule, duplicates by id): `RESEARCH/ROMA_ANALYSIS_2026_11.md`
- Verify live: start on Claude Code, fleet_status, a message to a session, a thread in a project,
  a note of its own, suspend, add a project, a feed message after a session ends its turn,
  session_restart; then on another CLI
- Voice items moved to T222 on 2026-12-01

### T225: Company chat shows what each tool did `added: 2026-11-07`
**Priority**: P2 | **Effort**: S | **Source**: Antonio, 2026-11-07 (screenshot: "Bash x5" says
little). The chat keeps only tool names on purpose (`parseClaudeLine`, `parseCodexLine`). The
transcripts hold more: Claude's Bash `description` (written for people, e.g. "Run all gates"), Read,
Edit and Write `file_path`, Edit's old/new text (lines added and removed), Agent `description`,
and each tool_result's error flag; Codex keeps function call arguments. Show per group the
descriptions, files touched with +/- lines and a failed mark. Never commands' output, file
contents or env values; paths relative to the project.

### T222: Voice, Exegol speaks and listens `added: 2026-11-05`
> Merged on 2026-12-01: T222 (Exegol speaks, `added: 2026-11-06`), T215 (voice orchestrator,
> `added: 2026-11-05`) and the voice items of T224. Dictation accuracy stays in T214.

**Priority**: P2 (orchestrator P3) | **Effort**: M per item

#### Speaking (T222)
Agent replies read aloud on the machine, as an option beside dictation. No text leaves it and none reaches a log. Built for the Commander's chat with Kokoro (T224 phase 4, `main/speech/`); left: the other sessions' chats, a second engine, and what follows.

- Engines, chosen in Settings > Models: Phonon 31m (Gradium, English only, Apache-2.0, 64 MB) and Kokoro-82M for Spanish (Apache-2.0, sherpa-onnx has it, already in the app)
- Phonon 40m Spanish (74.6 MB) is CC BY-NC 4.0 and gated on Hugging Face, so a token and accepted terms. Antonio wants to evaluate it first: `uvx ptts --model hf://gradium/phonon-40m-es --lang es --quant q8`. If it stays, it is the person's own download, marked `commercialUse: false`, never bundled: the licence follows what the voice is used for, even in a free app. Its benchmark voices are Spanish from Spain
- Runtime: no sherpa-onnx support found for Phonon. `ptts` is MIT or Apache-2.0: Rust crate, C library, a prebuilt command per OS, and `phonon-tts` (Wasm, browsers only). `onnx-community/phonon-31m-en-ONNX` exists, not tried. Prototype which one fits on the three systems
- Decide when other sessions' replies are read: per session or on demand (the Commander's chat already reads prose only and stops when dictation starts). Open: stop when the mic hears it
- Listen in English and Spanish before choosing: Gradium's comparison with Kokoro is its own

#### The Commander's voice (from T224)
- Phase 4 (voice) is built with Kokoro. Try live: download in Settings > Models > Voice, Speak on a reply, the Voice toggle, voices and speed, speech stopping on dictation, the floating chat. Listen to Phonon 40m-es and Supertonic 3 before adding a second engine (design doc). Before a public release, decide on the eSpeak NG data (GPL-3.0, downloaded by the person, not shipped)
- Voice latency (live run, 2026-11-10): first audio 2.7 s on a reply read by itself, because the audio made ahead starts at the turn end, when the reading does. Synthesize sentence by sentence while the reply is written, make a waiting reply's audio while the one before it plays, and check the engine's threads (1.7 s per sentence)
- Voice research (2026-11-10): `RESEARCH/LIVE_VOICE_ALTERNATIVES_2026_11.md` (full-duplex models, hosted realtime APIs, a local cascade) and `RESEARCH/LOCAL_TTS_MODELS_2026_11.md` (Open TTS Leaderboard, small local models). What stands out: Kokoro has no streaming API (852 ms median to first audio on the leaderboard's CPU test, seconds here); `gradium/phonon-40m-es` leads Spanish with Mexican voices and its own text normalizer but is CC BY-NC and not in sherpa-onnx; Supertonic 3 is in sherpa-onnx with Spanish but its repository is archived; `n2words` / `to-words` (MIT, `es-MX`) spell out numbers and currency from Node; a live conversation with open parts is a cascade (Silero VAD, Smart Turn, streaming ASR, streaming TTS), and GPT-Live-1 is the hosted full-duplex layer built to delegate. Nothing was listened to or run on this machine
- Voice, replies that pile up (Antonio, 2026-11-10): the feed now waits while a reply is read. Reference to compare if that is not enough: when replies were left waiting behind a long reading, ask the Commander for one spoken summary of them instead of reading each (costs a turn and leaves unheard replies in the chat)
- Voice, how it reads (Antonio, 2026-11-10): numbers, costs and symbols come out wrong in Spanish. Collect cases with the reading notes, then normalize them before the engine (amounts, versions, times) or try another engine

#### Live conversation and the orchestrator (T215 + T224)
- (T215) Talk to Exegol one to one and let it route work to each project and session. An always-open mic makes sense here, not for dictation, and only with a local wake word or push to talk, a visible listening state, and nothing stored or sent before it. Builds on Company (who is doing what) and agent messages (delivery at turn boundaries). Open: what routes the request, and how a wrong target is caught before it reaches an agent.
- Live conversation (Antonio, 2026-11-10), the goal for voice: the person works in one project, the Commander watches the rest, says what it sees and takes spoken answers. Steps: a "talk to the Commander" key from anywhere (held or toggle, his choice pending); the feed's important lines spoken in one sentence, the rest on request, with a mute; a line of what it is reviewing; then listening after it speaks and barge-in by voice. Local models make this turn-based; full duplex needs a realtime model on a GPU server or a paid service. References: Zyphra/ZONOS3-Mini (MIT TTS, 0.66 GB quantized, ggml/MLX/WebGPU, voice cloning; a second engine over local HTTP, not a sherpa-onnx model), adventists-ai/sophon-realtime (Apache-2.0 full-duplex 32B, one 80 GB GPU, OpenAI-Realtime-style socket and a gateway that delegates to a larger model) Also caramel-1 (Apache-2.0, 413M, full duplex on a laptop, trained on speech only so it has no text or tools and does not make sense yet: one to watch, in the alternatives doc)

### T230: Assistants, schedules and outside agents (analysis first) `added: 2026-11-20`
**Priority**: P3 | **Effort**: analysis, then one task per idea | **Source**: `RESEARCH/BOTS_AND_OUTSIDE_AGENTS_2026_11.md` (Orca Bots, TaroBird, TalkTo)

Not decided. Ideas kept from the review, each to be weighed for what it really gives before any is built:
- Events from outside that wake a session, and answering where the question was asked: who may activate, from where, when
- Assistants with a purpose as complements of the Commander (a session with a written purpose and a schedule), not a second hierarchy
- Schedules with an interface (the engine exists, `main/scheduler/`): for the Commander first, to review repos or assign recurring work
- A watcher of what is deployed: site up, console and network errors, a score, a report in the inbox for the developer to assign or not; read-only enforced by Exegol
- Outside agents (review bots, other teams) reporting to Exegol: GitHub comments over PR watch as the recommended channel; open whether every report has a repo behind it
- Secrets per project, encrypted, and how a value reaches a session
- From TaroBird: the follow-up queue's missing parts (reorder, edit, survive a quit, show in the chats) and Commander tickets, which wait on "direct" in T224
- Left out for now: Gmail and Calendar in Exegol
- (was T133, merged 2026-12-01, `added: 2026-07-04`) A remote notification channel, Telegram
  first: the same `deliver()` interface as the NotificationBus, an allowlist of chat ids, replies
  through the answer-agent-questions path (T200.6)

---

## Integrations and dependencies (Wave 2, competitive review 2026-07)

> Source analysis: `docs/RESEARCH/COMPETITIVE_REVIEW_2026_07.md`.

### T142 — Integrations Hub: GitHub API first `added: 2026-07-04`
**Priority**: P1 | **Effort**: M | **Source**: original idea (Antonio) + emdash (11 tracker integrations validate demand); extends T71 · **reference implementation study: `RESEARCH/TERRAGON_OSS_2026_07.md`** (github_pr snapshot schema, pure derivation helpers, dirty-check→push refresh, review-comment→fix-agent prompt recipe, one-agent-per-PR debounce, one-line "Fix CI", PR idempotency — plus what NOT to copy: webhooks/App auth; poll with `gh` token + ETag/GraphQL instead)

**Why**
- Today PR state comes from `gh` CLI (Smart Git Button). A token-based GitHub API integration (Integrations section, not GitHub-exclusive) removes the gh dependency and unlocks the real prize: **closing the review loop** — PR review comments flow back into Exegol and can spawn a fix agent.
- Relating PRs ↔ projects ↔ agent runs gives us data no competitor surfaces: which agent's PRs get merged fastest, which get the most review pushback (feeds scoring).

**Scope** (patterns integrated from the terragon-oss study — file refs in the research doc)
- Settings → Integrations section: GitHub token (keystore/safeStorage), scopes documented; `gh` CLI stays as fallback. **Single identity = the user's `gh auth` login** (PR author is the human → CODEOWNERS works); NO GitHub App/webhooks (needs public endpoint)
- PR sync per project: poll + on-focus refresh **with ETag conditional requests or one GraphQL query for PR+reviews+checks** (uncached REST hits the 5k/hr limit on active repos)
- **`github_prs` table** (terragon schema near-verbatim): `repo_full_name + number UNIQUE`, status, base_ref, mergeable_state, checks_status, `agent_id` nullable (creator link never overwritten on upsert), updated_at
- **Pure derivation helpers** ported from terragon `github-api/helpers.ts`: PR status (merged/closed/draft/open), mergeable passthrough, checks aggregation (any pending→pending, any failure→failure, all success/neutral/skipped→success)
- **Dirty-check → push refresh**: fetch → compare 4 fields vs DB → write + `broadcastPRStatus` only on change (sibling of `broadcastAgentStatus`)
- **Review-comment → task → fix agent** (terragon recipe): synthetic ```diff block built from payload only (path, diff_hunk, line/side, "originally at line N"), reply-chain walk to thread root, prompt closes delegating to `gh` CLI; spawn on `pr.head.ref` in a worktree; store `source_metadata {repo, prNumber, commentId}`
- **One-agent-per-PR debounce**: batch key `{repo}:{pr}` with 60s window — N comments feed ONE agent as queued follow-ups, never N agents; reuse existing agent (unarchived first, newest)
- **"Fix CI" one-liner** wired to Smart Git Button failing-checks state: *'Fix the failing GitHub checks. Use `gh pr checks` to get the failures.'* — no CI log plumbing
- **PR idempotency + AI body maintenance**: `pulls.list({state:open, head})` exact head.ref match before create; AI `shouldUpdate` gate; always re-inject task deep-link + issue ref (reuse the Haiku key: `generatePRContent`/`updatePRContent`)
- Optional polish: model override in comment syntax (`@exegol [sonnet] fix this`)
- Architecture: `main/integrations/{registry,github/*}.ts` — registry pattern so Linear/Jira (T71, parked) plug in later

> Merged from T200.7, T184.8, T184.9, the `COMPETITIVE_UPDATE_2026_10.md` P2 "worktree cleanup
> after merge" and the T174 worktree hygiene note on 2026-10-04. The PR poll itself is T185.10.
- (T200.7) **React to PR checks, reviews and conflicts**: phase 1 shipped 2026-10-04
  (`feat/pr-watch`, `TASK_COMPLETED/2610.md`): opt-in "Watch PR" per agent, `gh` poller, boundary
  delivery, attention. Left: MCP `pr_watch` so an agent can start its own watch
- (T142) **The user's own PR comments are ignored**: the agent posts through the same `gh` login,
  so PR watch skips every comment by that login. Planned heuristic: a same-login comment created
  while the agent was idle counts as the user's
- (T184.8) **Merge PR has no guard.** `diff-pr.ts:51-52` defaults to `--squash` +
  `--delete-branch` (strategy is now a parameter) with no base-protection check; pullfrog refuses
  a direct merge when the base is unprotected ("base branch not protected — refusing CI-ungated
  merge") and prefers GitHub-native auto-merge with `expectedHeadOid`
- (T184.9) **PR body is `--fill`**: body = commit messages, no footer, no link back to the agent
  run. pullfrog's sentinel-delimited footer with strip-before-append makes PR-body updates
  idempotent, and records which model ran and WHY a model was substituted
- (P1, next round) **Worktree hygiene: remove what landed, warn on what piles up.** Evidence
  (2026-10-08 dev report): 22 agent worktrees, each with its own `node_modules` (~1.2 GB by `du`,
  ~8 GB real on APFS thanks to clones) were left behind after their PRs merged. The same happens
  to Exegol's own worktrees under `~/.exegol/worktrees` (worktree agents, pipelines, race mode):
  - Remove a worktree when its PR is merged (PR state the GitPane and PR watch already poll) or
    when its agent closes with the worktree clean and its branch pushed (no unpushed commits);
    proving the work landed first (openchamber `useMergedWorktreeCleanup.ts`, traycer sweep).
    Never remove a dirty worktree or one with unpushed commits; keep the branch.
  - Warn when inactive worktrees pass a size threshold (setting, e.g. 5 GB): Storage > Worktrees
    and an opt-in status bar widget, with "Clean the safe ones" (merged or clean + pushed) listing
    what goes before acting
  - Delete in the background (removing a big `node_modules` synchronously blocked Orca's IPC
    8-35 s)
  - ~~Orphans~~ done 2026-10-08 (`chore/post-build-cleanup`): daily in-app sweep of rows with a
    missing folder, archived-over-a-day worktrees and row-less folders under the RELEASE.md rule
    (async delete); `clean:build` handles `.claude/worktrees/agent-*` whose PR merged or closed. The
    daily janitor (`system/worktree-janitor.ts`) frees `node_modules` and build output of worktrees
    idle for a day, and worktree work is saved before cleanup (`agents/worktree-save.ts`). Removal
    on PR merge while the app runs and the background delete on agent exit: done 2026-12-04
    (`TASK_COMPLETED/2612.md`), and the size warning with "Clean the safe ones" the same day
- (T174, worktree hygiene) **Symlinked shared directories across worktrees** (one `node_modules`
  serves all) and background worktree deletion: removing a `node_modules` tree synchronously
  blocked Orca's IPC 8-35s

- Decide: should agents get the saved GitHub token as `GH_TOKEN`? Today only Exegol's own `gh` calls use it (`ghEnv`, `integrations/github/gh.ts`); an agent's `gh` uses the person's login
- (was T216, moved 2026-12-01) One `gh api graphql` query per poll instead of two `gh` processes per repo

**Likely files**
- New: `apps/desktop/src/main/integrations/*`, migration (pr_links table)
- `apps/desktop/src/main/ipc/procedures/github.ts`, `GitPane.tsx`, `SmartGitAction.tsx`, settings UI

---

### T144 — Dependency & Library Audit `added: 2026-07-04`
**Priority**: P2 | **Effort**: S-M | **Source**: internal

**Scope**
- Upgrade pass: Electron 41 → current stable, React 18 → 19 (evaluate: emdash ships 19), xterm/addons, node-pty rebuild chain, Biome, TS
- `spark audit` + `bun pm ls` review: prune unused deps, dedupe, license check pre-open-source
- **knip**: pruned 2026-09-29 (unused exports 66 → 5, knip findings 90 → 8). No knip config is committed: decide between committing it with a `bun run knip` script, or dropping it.
- Bundle budget: initial chunk ≤ 1MB enforced in CI (fonts already lazy — verify), track in BENCHMARKS.md
- Rust: `cargo update` + clippy pedantic re-run; napi + memchr versions
- File size: no source file over 500 LOC since the 2026-11-25 splits (`TASK_COMPLETED/2611.md`, "Size limit"; largest 497, `system/resources.ts`)
- Dead surface inventory 2026-09-22: see T185.4
- **MCP HOST** (moved here from the Wave 2 verification list on 2026-10-04): Exegol connecting to
  external servers (`mcp/host.ts`, `registry.ts`, the `mcp.*` connect/tools procedures), kept on
  purpose (2026-09-29), not usable: it never had a UI and nothing connects it; stdio frames with
  `Content-Length` (MCP stdio is newline JSON, the shim's old bug), no `notifications/initialized`
  after `initialize`, protocol pinned to 2024-11-05, no tests. `spawn-context` pastes
  `buildToolContext()` into agent prompts: empty today, but harmful if a server were connected
  (agents cannot call tools outside their own MCP config). Rebuild on `@modelcontextprotocol/sdk`
  when there is a real consumer (e.g. a pipeline step calling a tool without an agent).
- **Orphaned tRPC procedures** (in `preload/capabilities.json`, no caller in `apps/desktop/src`, scan 2026-09-29):
  - Decided: `scheduler.*` (T185.1, no UI, kept until decided); `indexer.*` and `search.*` (T185.2, kept on purpose); `mcp.*` host procedures (MCP HOST note, kept on purpose); `queue.*` (T185.4); `budgets.list/delete` (budgets cannot be deleted from the UI, 2026-09-28 audit; the fix is in T213); `messages.conversation` (kept, read-only)
  - Undecided, wire or delete one by one: `projects.open`, `agents.getStatus/updateStatus/getParallelRun/cancelParallelRun/preflight` (cancel: T185.3), `tokenUsage.history/pipelineRunCost`, `apiKeys.test`, `diff.structuredDiff`, `scrollback.exists`, `oplog.listAgent`, `skills.getContent/getEnabledForSpawn`, `skillInstaller.lockFile`, `qaTests.get`, `fsSearch.fuzzyFind/grep`, `projectGroups.reorder`
- ~~Recovery half-wiring~~ resolved 2026-07: `invalidatePane`/`getRecoveryToken`/`RecoveryToken` removed (`invalidReason` stays — set via `updatePane`, rendered in WorkspacePane); unused deps removed (`@radix-ui/react-dialog` in desktop+ui, `react-dropdown-menu` + `lucide-react` in ui)

---

## Parked ideas

> Parked 2026-10-04: real ideas, not on the plan. One line each; the full spec of each is in
> `git show 501a2be:docs/TASK_TODO.md`. Unpark by filing it again under Active Backlog.

- **T73 SSH remote development** (`added: 2026-04-15`): high upside, too large; reference is Orca's
  local/SSH provider pairs behind a dispatch layer (`src/main/providers/`).
- **T71 Linear / Jira import** (`added: 2026-04-15`): no demand yet beyond GitHub Issues; plugs into
  the T142 integrations registry when it exists.
- **T97 Panel plugin SDK** (`added: 2026-04-15`): a 2-4 week platform bet (manifest, sandboxed
  host, dynamic panels) with no community to use it yet.
- **T114 xterm renderer pool** (`added: 2026-04-15`): measure first; T115 DormantRing and T178
  (no bytes to hidden panes) already shipped, and the pool pays off only above ~5 live tabs.
- **T154 Ephemeral validation containers** (`added: 2026-07-09`): disposable Apple `container` VMs
  for tests and evaluator gates (not agent isolation); waits for pipelines in daily use.
- **T46 Canary channel** (`added: 2026-04-15`): only worth it if a second release channel is planned.
- **T92 Cross-repo workspaces** (`added: 2026-04-15`): one tab bound to N repos; T146 project
  groups is the cheap precursor that shipped.
- **T60 Project hook scripts, remaining delta** (`added: 2026-04-01`): mostly superseded by T91
  (`.exegol/lifecycle.yaml`); left: an `archive` hook on worktree archival and env vars
  (`EXEGOL_ROOT_PATH`, `EXEGOL_WORKTREE_PATH`, `EXEGOL_BRANCH`, `EXEGOL_AGENT_ID`) in
  `lifecycle/loader.ts`. One S change when a hook needs them.
- **T153 Project Awareness Engine** (`added: 2026-07-04`): built on the memory store, `.exegol/knowledge/`
  and the Ollama indexer, all retired or without a caller (T217, T226); the Commander now covers
  part of fleet watch. Rethink after T226. Parked 2026-12-01; spec in `git show a3bdc3b9:docs/TASK_TODO.md`.
- **T188 Owl Phase 3 and T189 Council** (`added: 2026-07-28`): depend on T153 and T134. Parked 2026-12-01.
- **T122 Vercel AI SDK + Ollama** (`added: 2026-04-15`): no in-process LLM consumer grew and Ollama has
  no caller (T226). Parked 2026-12-01.
- **T93 Mobile companion and T94 headless daemon** (`added: 2026-04-15`): very large; T230 weighs the
  outside channels first. Parked 2026-12-01. Reference for a later look: Rex (`RESEARCH/REX_2026_12.md`) runs its
  server on any machine and its Mac and iPhone clients reach it over SSH or Tailscale, the shape of
  sessions shared between our machines.
- **T134 ACP and structured runs, T135 derived status + CDC, T136 tiered merge resolver, T137 hunk
  assignment, T139 skills security scan** (`added: 2026-07-04`): pipelines and parallel runs have 0
  rows (T213 audit) and the Skills switch has no effect yet. Parked 2026-12-01; specs in `git show a3bdc3b9:docs/TASK_TODO.md`.
- **T58 Runtime permission modes, remaining delta** (`added: 2026-04-01`): runtime mode switch and
  the scheduler's `accessMode`; the scheduler has no UI. Parked 2026-12-01.
