# Running a second Exegol beside the installed one

`EXEGOL_DATA_DIR` moves everything one Exegol install keeps, so a branch build or a test DMG
runs next to the installed app without sharing its database, sidecar, sockets or logs.

```bash
EXEGOL_DATA_DIR=~/exegol-side bun run dev
# or a built app
EXEGOL_DATA_DIR=~/exegol-side /Applications/Exegol.app/Contents/MacOS/Exegol
```

## What moves

Under the folder you give:

- `userData/`: the database, window state, browser partitions, saved scrollback. Electron's
  single-instance lock lives there too, so both apps open at once.
- Everything that is `~/.exegol` for the installed app: PTY sidecar pid and socket, MCP server
  socket and tokens, per-session hook files and events, logs, worktrees, pipelines, notes,
  models, screenshots, the Commander's home.
- On Windows the named pipes get a suffix from the folder, since they are not files.

## What stays with the installed app

The side instance does not write these, so the installed app keeps working as before:

- The global hook entries in `~/.claude/settings.json` and `~/.codex/hooks.json`.
- The Exegol block in `~/.codex/config.toml`. Codex sessions in the side instance get
  `EXEGOL_DATA_DIR` through `-c`, so they reach the side instance's MCP server only when the
  installed app's shim is a build that reads it.
- The `exegol://` scheme, the move to Applications, the app location record, the Linux AppImage
  menu entry.
- Updates: a side instance never checks or installs them (electron-updater keeps its download
  cache by app name, so the two would share it).
- `~/.agents/skills`, the default skills and the CLIs' links to that folder: read, not set up.

Shared on purpose or by nature:

- The CLIs' own state (`~/.claude`, `~/.codex`, sessions, logins) and the projects themselves.
  Claude's folder trust in `~/.claude.json` is still written for the folders a session starts in.
- Every session the side instance starts gets `EXEGOL_DATA_DIR` (absolute), so its hooks, MCP
  shim and `exegol-agent` reach the side instance.
- Project MCP files a spawn writes (`.mcp.json`, `opencode.json`, `.gemini/settings.json`, ...):
  the last app to spawn there names its own shim. Claude sessions are unaffected; they use a
  per-session config inside the data folder.

## A clean machine, roughly

To see what a new user sees, start with an empty folder, a minimal PATH and a shell that reads
none of your rc files (Exegol reads its PATH from a login shell):

```bash
mkdir -p ~/exegol-clean
printf '#!/bin/sh\nexec /bin/zsh -f "$@"\n' > ~/exegol-clean/shell && chmod +x ~/exegol-clean/shell
env -i HOME="$HOME" USER="$USER" SHELL="$HOME/exegol-clean/shell" PATH=/usr/bin:/bin \
  EXEGOL_DATA_DIR=~/exegol-clean /Applications/Exegol.app/Contents/MacOS/Exegol
```

CLIs installed under Homebrew or npm are then missing, as on a machine without them; macOS's
`/etc/zprofile` is skipped too. Not verified on every setup: check Doctor in Settings to see
what this instance finds. Remove the folder to start again.
