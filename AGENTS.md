# AGENTS.md

Instructions for AI coding agents (Codex, Devin, Gemini/Antigravity, OpenCode, Claude Code and
others) working in this repo. Claude Code also loads [CLAUDE.md](CLAUDE.md), which holds the
architecture index: read the `docs/ARCHITECTURE/` file it names before changing a subsystem. People: [CONTRIBUTING.md](CONTRIBUTING.md).

## Commands

```bash
bun install && bun run rebuild:native   # setup (Rust + node-pty for Electron)
bun run dev                              # run the app
bun run package:local                    # test DMG for the user: never hand out a dist/<version> build
bun run lint                             # pinned Biome 2.4.7, fails on warnings
bun run typecheck
bun run test && bun run test:shared
cd packages/core-rust && cargo check && cargo test && cargo clippy   # if you touched Rust
cd apps/desktop && npx vitest run src/path/file.test.ts   # one test file
npx -y @biomejs/biome@2.4.7 check --write apps/ packages/shared/src   # format (pinned only)
```

React health: CI runs react-doctor@0.9.14 on the PR's changes; errors fail; fix the cause, no disables.

## Before you finish a change

- Lint, typecheck and tests all pass, with no warnings.
- Docs updated in the same change: remove the task from `docs/TASK_TODO.md` (pending work only),
  add a dated entry to `docs/TASK_COMPLETED/YYMM.md` (what and why), one user-facing line in
  `docs/CHANGELOG.md` `[Unreleased]`; a new feature or shortcut also goes in
  `docs/GUIDES/FEATURES.md` or `KEYBOARD_SHORTCUTS.md`; how it works goes in its
  `docs/ARCHITECTURE/` file, never in `CLAUDE.md`, which every session loads.
- One task per branch and PR; conventional commit titles (`fix(terminal): …`).

## Hard rules

- Changing a file the PTY sidecar bundles (`terminal/pty-sidecar-*.ts`, `ring-buffer.ts`,
  `lib/frame-reader.ts`; the list is in the `SIDECAR_VERSION` comment) → bump `SIDECAR_VERSION`, and `SIDECAR_COMPATIBLE_SINCE` when main cannot talk to the old one or the fix must reach running sessions.
- New tRPC procedure or IPC channel → add it to `apps/desktop/src/preload/capabilities.json`.
- Migrations only in your own `db/migration-sets/<group>.ts`; never edit shipped ones.
- Paths, ids and commands from the renderer are untrusted: validate them in main
  (`assertPathInsideProject`, `isPathAllowed`, zod regex for names).
- Never commit secrets, never put prompts, agent output, keys or home paths in log lines
  (bug reports are public).
- The app runs on macOS, Windows and Linux: no `split("/")`, `startsWith("/")`, `/dev/null`, `ps` or
  bare `.cmd` launches in new code. Use `node:path`, `@exegol/shared` path helpers, `execFileAsync`,
  `cliLaunch`, `readProcessTable`, `IS_MAC`/`PLATFORM`. What cannot be run here goes in
  `docs/GUIDES/CROSS_PLATFORM_CHECKS.md`; `apps/desktop/scripts/portable-code.test.ts` fails on these habits, and a real system call belongs in `system/os-contract.test.ts`.
- How we write code (file size, React renders, types, errors, tests): `docs/CONVENTIONS.md`.
- Reuse existing helpers; match the surrounding code; comments only for a non-obvious why.
- Do not run `git push --force`, rewrite history on `main`, or publish releases unless asked.

## Where things are

- `apps/desktop/src/main`: Electron main (agents, IPC routers, DB, PTY sidecar, MCP server)
- `apps/desktop/src/renderer`: React UI (components, stores, hooks)
- `apps/desktop/src/preload`: the IPC bridge and its allowlist
- `packages/shared`: types and zod schemas shared by main and renderer
- `packages/core-rust`: napi-rs native module (ANSI/status parsing, git, search)
- `docs/`: board, changelog, architecture, guides (index in `docs/README.md`)
