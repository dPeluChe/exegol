# Exegol

> Working in this repo: the rules for every contributor and agent are in [AGENTS.md](AGENTS.md)
> (short) and [CONTRIBUTING.md](CONTRIBUTING.md) (people). This file loads in every
> session and subagent: keep it an index plus what breaks silently. Detail goes in `docs/ARCHITECTURE/`.

Electron + React + Rust desktop app for orchestrating AI coding agents.

## Tech Stack

Electron 41 · React 18 · TailwindCSS 4 · Rust (napi-rs + memchr) · libSQL · tRPC 11 · xterm.js 6 · Monaco Editor · Zustand 5 · Bun · Turborepo · Biome 2.4.7

## Development

Releases: macOS builds are signed + notarized (`APPLE_KEYCHAIN_PROFILE=<notarytool profile>`), Linux
AppImage/.deb/.rpm come from `.github/workflows/linux.yml` and the unsigned Windows NSIS installer from `windows.yml` on each published release, installed apps
auto-update (title-bar button). Steps: `docs/GUIDES/RELEASE.md`.

```bash
bun run dev              # Build Rust + start Electron (full pipeline)
bun run dev:fresh        # + restart this checkout's PTY sidecar (see below), never the installed app's
bun run dev:ui           # Electron only (JS fallback, faster)
bun run kill:dev         # Stop a stuck dev Electron (keeps the sidecar + agent sessions)
bun run clean:build      # Dry run of the post-build cleanup (old dist versions, caches); -- --apply removes
bun run build:rust       # Build Rust native module only
bun run package:local    # Signed test DMG, never notarized: dist/local/Exegol-TEST-<x.y.z+1>-test.<sha>.dmg (-- --dry-run)
bun run rebuild:native   # Rust + rebuild node-pty for Electron

# `dependencies` is what electron-builder copies into app.asar: only packages main, preload, the
# sidecar or the bins require() at runtime. Renderer-only packages go in devDependencies (Vite bundles them).

# The PTY sidecar is DETACHED: it survives app restarts on purpose (that is what
# keeps agent terminals alive across a reload) and therefore survives a rebuild
# and an app UPDATE too — the running process keeps the old code.
#
# The mechanism that handles this is SIDECAR_VERSION in pty-sidecar-protocol.ts:
# on a mismatch, discovery shuts the old sidecar down and spawns a fresh one, unless it is compatible and has live sessions.
# So after changing anything the sidecar bundles (the file list is in the
# SIDECAR_VERSION comment) BUMP SIDECAR_VERSION. Skip it and the fix never loads,
# for released users as well as in dev. A bump alone waits: a sidecar from
# SIDECAR_COMPATIBLE_SINCE up with live sessions stays until a launch finds none. Raise
# that too when main cannot talk to the old one or the fix must reach running sessions.
#
# `dev:fresh` is only the manual escape hatch for when you don't want to bump
# (mid-debugging). Either way every live PTY dies and agents return as crashed.

# Lint + typecheck + tests:
bun run lint             # pinned Biome 2.4.7, fails on warnings
bun run typecheck
bun run test && bun run test:shared

# Rust:
cd packages/core-rust && cargo check && cargo test && cargo clippy
```

## Architecture

Main process (`apps/desktop/src/main`) owns agents, PTYs (through a detached sidecar), DB and the MCP
server; the renderer talks to it over tRPC on IPC plus push events. Before changing a subsystem, read
its file (search it by heading or file name, no need to load it whole), and update it in the same PR.

| Subsystem | Reference |
|---|---|
| Sidecar, ring buffer, reconnect and recovery, health watch, terminal sizing, WebGL, Windows runtime | [PTY_AND_TERMINAL.md](docs/ARCHITECTURE/PTY_AND_TERMINAL.md) |
| Spawn to exit, idle suspend, CLI catalog and updates, worktrees, hooks and signals, notifications, PR watch, pipelines, providers, model roles | [AGENT_LIFECYCLE.md](docs/ARCHITECTURE/AGENT_LIFECYCLE.md) |
| Exegol MCP server and its tools, agent messages, session names, agent browser, generative UI | [AGENT_TOOLS.md](docs/ARCHITECTURE/AGENT_TOOLS.md) |
| Commander (fleet, feed, voice), inbox threads and notices | [COMMANDER_AND_INBOX.md](docs/ARCHITECTURE/COMMANDER_AND_INBOX.md) |
| Dashboard modes, colabs, GitHub menu, pane types, launcher, Views, layouts, floating and Settings windows, Smart Git, sidebar, shortcuts | [WORKSPACE_UI.md](docs/ARCHITECTURE/WORKSPACE_UI.md) |
| Dictation engine, capture, insertion, vocabulary | [DICTATION.md](docs/ARCHITECTURE/DICTATION.md) |
| tRPC and push, errors, paths, usage ledger, bug reports, app location, data folder, render monitor, Rust module | [PLATFORM_AND_DATA.md](docs/ARCHITECTURE/PLATFORM_AND_DATA.md) |
| Folder by folder map, migrations and tables | [CODE_MAP.md](docs/ARCHITECTURE/CODE_MAP.md) |

## Rules that break silently

- **Sidecar**: a change to anything it bundles needs a `SIDECAR_VERSION` bump (above). It outlives the app: never assume its code is the app's.
- **IPC**: a new tRPC procedure or channel also goes in `preload/capabilities.json`.
- **Migrations**: append only to your group's `db/migration-sets/<group>.ts` (wave 3: the end of `wave3.ts`, ids `w3_`); shipped ones never change.
- **Typing into a live agent's terminal** ends with Enter: go through the message queue (`holdsDelivery`), which waits on dialogs, approvals and the person's draft.
- **Identity** over MCP is the per-agent token; access mode, project and Commander status come from the DB per call, never from arguments.
- **Untrusted text**: page, inbox, note, GitHub and peer content leaves main under its `untrusted_*` field or block.
- **Logs are public** (bug reports): never prompts, agent output, message text, dictation, tokens, env values or home paths.
- **The person's config** (`~/.claude/settings.json`, `~/.codex`): touch only Exegol's entries; a side instance (`OWNS_USER_CONFIG`) touches none.
- **Paths**: `EXEGOL_HOME` for `~/.exegol`; `node:path` in main, `packages/shared/src/lib/paths.ts` for paths as text, never `split("/")`.
- **Panes of a hidden project stay mounted**: read `usePaneProject`, never `useProjectContext`, and write with the `*Of(pid)` selectors.
- **Browser panes** are hosted outside the split tree: moving one in the tree must not remount it.
- **Shells** (`cli_type = 'shell'`) are rows too: leave them out of agent counts, scoring, parsing and messages.
- **`gh`** only through `integrations/github/gh-gateway.ts` (`runGh`); process reads only through `system/process-table.ts`.
- **Shortcut labels and chords** go through `lib/keymap.ts`: Cmd on macOS, Ctrl+Shift elsewhere.

Agent status: `idle | spawning | running | waiting_input | paused | completed | failed | stopped | crashed`

## React Rules

1. Derive state, don't sync — compute inline or useMemo
2. Use TanStack Query — never fetch in useEffect
3. Event handlers first — user actions in handlers, not effects
4. useMountEffect — for external system sync (DOM, xterm, IPC)
5. Key reset — prefer `key` prop over dependency arrays
