# gentle-shell-gpui (Gentleman Programming), December 2026

Source: https://github.com/Gentleman-Programming/gentle-shell-gpui at `v0.1.31` (main of
2026-12-07, about 275k lines of Rust in 509 files), read as data: README, AGENTS.md, `docs/`, the
workflows and the code. Nothing was built or run. MIT; ideas only, nothing copied. Local clone
through spark, tagged `exegol`. Tasks: T236-T242.

## What it is

A native desktop app in Rust on GPUI (Zed's framework) plus gpui-kit, for one agent: Gentle Shell,
built on Pi. Each agent tab starts `gentle-shell --mode rpc` and speaks Pi's JSONL RPC; the
conversation, tool calls, dialogs and todos arrive as typed events and are drawn natively (chat,
tool cards, composer). Terminals are separate panes (`alacritty_terminal`, in process). Three
crates: `core` (pure logic and its tests, no GPUI, IO or clock), `pi-rpc` (process and protocol),
`app` (GPUI binary, features in `crates/app/src/features/<name>/`).

The difference that matters: Exegol hosts 16 CLIs as raw TUIs in a detached PTY sidecar and reads
their state from hooks, OSC and the screen. Theirs gets structure from one runtime, but agents
die on quit (the conversation resumes from Pi's `.jsonl`); Exegol's sessions survive a restart.
Their approach applies to us only where a CLI offers a structured mode.

## Exegol already has, and they do not

- Many agent CLIs; they host only Gentle Shell.
- Agents that coordinate: inbox, colabs, notes, `agent_send`, path claims. They have one agent's
  own subagents.
- Dashboard and Commander over many projects, PR watch, pipelines, idle suspend, a usage ledger
  across CLIs, dictation and speech.
- Terminals that outlive the app (sidecar, ring buffers).
- Signed and notarized macOS builds; theirs are ad-hoc signed, not notarized; Windows unsigned on
  both sides.

## Product ideas

1. **Undo a close, and a quit that says what stops** (T236). `⌥⌘T` reopens closed panes and tabs,
   newest first, with conversation and layout spot. `workspace/quit.rs` counts turns running,
   subagents, jobs, terminal commands with a foreground process and unsaved files, and asks.
2. **Review per hunk before the agent writes** (T239). Accept, reject or comment each hunk (j/k,
   a/r, c), "5 of 9 decided", then Send decisions; the agent writes only what was accepted.
3. **Generative UI with a way back** (T240). A Pi extension gives the agent a `gentle_ui` tool:
   diagrams (own Sugiyama layout, drawn natively, only the visible area), sequence, ERD (from
   migrations), state machines, Gantt with critical path, tables, forms, checklists, kanban,
   charts, and sandboxed HTML pages (MCP Apps, CSP, its own scheme, no network unless declared).
   Edits pile up as "N changes" and reach the agent described in words ("moved Cache next to
   API") as a `/gentle-ui:event` prompt; nothing is stored apart, surfaces are rebuilt from the
   transcript. A checklist runs as a plan step by step; a kanban card dropped on "start"
   dispatches a subagent with live status, cost and Stop. Agent UI mode: Proactive, When asked,
   Off, with thresholds (a diagram for 4+ interacting parts). Every item links back to code
   (`file.rs:42`), pins to a side panel, exports (Mermaid, SVG, CSV, patch).
4. **`gsd` CLI**: `gsd <folder>`, `gsd t` / `gsd a` for a terminal or agent tab,
   `gsd workspace list|create|switch|rename|set-root|remove --json`.
5. **Leader key** (`⌃Space`, a which-key panel, twice passes it through to a terminal), a
   hot-reloaded `keymap.json` and rebinding in the app by pressing the keys, with conflicts named.
6. **First run** that installs what it can without a password with a live log and opens a
   terminal with the `sudo` command typed for the rest.
7. **Lazy restore**: a restored tab shows its name and saved conversation at once; its backend
   starts only when first shown (`TabState::Unbuilt`, `ensure_tab_built`).
8. **Notifications inbox**: repeats from one session collapse to `×N`, a click goes to the
   session across workspaces and says so when the pane is gone.
9. **Where agents run**: a WSL distro or a command prefix (`orb -m dev --`, `docker exec -i dev`)
   for agents, terminals and git, with the UI native.
10. **Git graph** with cherry-pick, revert, reset, worktrees whose removal lists dirty files and
    open tabs first, "explain this commit" in a new agent tab.
11. Others, lower for us: iOS and Android devices through Expo's device hub, `gentle-screen`
    driving only apps the agent launched, a whiteboard tab an agent reads and draws on, themes an
    agent writes (QuickJS sandbox capped at 8% of a core), music, a water reminder, i18n EN/ES.

## Resources and rendering (T237)

- **Batched drain**: `drain_queued` applies up to 128 queued events in one update (one repaint),
  then `yield_now()` so input and a frame run before the rest. For us: push events into the
  stores in one commit per batch.
- **Animations on their own layer** (`shared/overlay.rs`): spinners and pulses draw on a
  `LiveLayer` over an empty placeholder, so a running turn never re-renders the chat. In React:
  indicators in an overlay root positioned from a placeholder's rect, or CSS-only, never state
  ticking inside a list.
- **Streaming Markdown appends**: when text only grew, `push_str` the tail, else `set_text`;
  parse state per block created on first draw, parsed off the UI thread. Company chat reparses
  whole replies today.
- **Virtualized transcript**: only rows on screen render, heights of unseen rows estimated from
  content and scaled by measured ones, finished tool steps folded to a line.
- **Written performance rules** (`docs/development.md`): ~0% CPU at idle, `render` does no work
  proportional to the transcript, animations stop when nothing runs, polls notify only on change
  and back off when hidden or unfocused, every process has an owner that stops it.
- **Size tiers**: files and diffs past a soft limit ask "Load anyway", no syntax colors past 8 MB;
  shell output 256 KB, images 20 MB, 64 Mermaid drawings per preview.
- **Git**: CLI only with `--no-optional-locks` (never fights the agent's own git); polls gated on
  visibility and focus (tree 3 s, refs 5 s, viewer stat 800 ms focused, 5 s not); a tool call that
  touched files refreshes at most every 1.5 s, plus once at turn end. Overlaps T185.10.
- **Diagnostics recorder**: on demand, one JSON line a second with app CPU and RSS, frames asked
  per source line (`#[track_caller]`), renders per view, poll wakeups, each tab's process tree
  and RPC bytes; off it costs one relaxed atomic load; `--diagnostics-report` ranks a recording.
- **Startup**: the login PATH cached in a file and re-read in the background; `--version` probed
  in parallel with boot; the health check waits for the first tab's backend (10 s at most); a
  `StartupClock` per tab (resolved, spawned, first record, state, messages).
- **Process ownership**: Unix process group per backend, Windows Job Object; SIGTERM with stdin
  left open so the runtime cleans its jobs, then kill the group after 3 s.
- **Web views** exist only while their card is shown and hide under any overlay.

## Build, CI and release (T238, T241)

- **Supply chain**: every action pinned to a SHA, `permissions: contents: read` by default with
  write per job, `persist-credentials: false`, no `pull_request_target`; `zizmor` (pinned) with
  each accepted finding explained; `cargo-deny` (advisories, bans, crates.io only) on PRs, main
  and every Monday; a PR risk report on sensitive paths, binaries and patterns that fails only on
  bidi Unicode; Dependabot with a 7 day cooldown after an upstream release and minor and patch
  grouped; CODEOWNERS on `.github/`, `Cargo.*`, `build.rs`, `packaging/`, the updater and the
  process layer. A vendored crate patch carries the upstream issue link.
- **Release**: a `v*` tag; the job fails unless the tag equals the manifest version;
  `workflow_dispatch` is a full dry run that publishes nothing; all expected files checked before
  `gh release create --verify-tag`; a version with `-` is a prerelease; a cache-warm job on main
  when the lockfile changes (a tag run restores only default-branch caches); `save-if: main` so
  PR caches do not evict main's.
- **Updater**: GitHub `releases/latest`, check cached 6 h, a skipped version remembered; download
  hashed while streamed and stopped past the declared size; exact match with `SHA256SUMS`;
  extraction refuses links leaving the target; swap with a backup and rollback, quarantine
  removed; a detached helper relaunches after the old pid exits; refuses to replace a dev build
  or a translocated app. Weak spot shared with electron-updater's `latest.yml`: the checksum
  comes from the same release, so it catches corruption, not tampering; a detached signature
  checked against a public key in the app would.
- **Isolated testing**: `GENTLE_SHELL_GPUI_DATA_DIR` moves only the app's data, so a branch
  build runs beside the installed app with the real sign-ins; `HOME=$(mktemp -d)` for a first
  run; a fake `$SHELL` with a minimal PATH for a machine without nvm or Homebrew; screenshots of
  that window only.
- **Build**: `dist` profile (thin LTO, one codegen unit, strip, about a third smaller), dev
  dependencies at `opt-level=2`; Windows static CRT and a check that the exe imports no vcruntime.
- **Process**: ADRs (modular monolith by feature, incremental pure core, behavior-preserving
  refactors with characterization tests first); an i18n checker in CI (same keys in every file,
  no key asked that nobody wrote, no new literal in a UI sink, an allow list that only shrinks);
  a "solvers" flow (`/solve` merges for listed people without write access, only with green
  checks, an approval on the head commit and no sensitive path).

## Not worth taking

- One runtime over RPC in place of TUIs: it would drop most CLIs.
- Agents dying on quit; our sidecar is the advantage.
- Ambience (music, water, particles) and the device hub before T203 decides on simulators.
- `SHA256SUMS` next to the assets as the only integrity check.

## Their known gaps

The updater never tested end to end; Windows and Linux only type-checked on macOS at v0.1.0;
several screens checked from code only; Auto permission mode may refuse actions because RPC input
is not a live human decision; commit message generation has no timeout; third-party MCP App UIs
cannot show because Pi drops `_meta`.
