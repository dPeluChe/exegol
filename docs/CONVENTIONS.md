# Exegol — Engineering Conventions

> The rules every contributor and AI agent follows. Short rules that break silently live in
> [CLAUDE.md](../CLAUDE.md); agent workflow and the pre-finish checklist live in
> [AGENTS.md](../AGENTS.md); people-facing process lives in [CONTRIBUTING.md](../CONTRIBUTING.md).
> This file is the "how we write code" layer between them. Added 2026-12-29.

## 1. File size

- **Ceiling: 400–500 lines per source file** (tests aside). Above 400, plan a split; above 500, split in the same change.
- Split by **cohesion** (one responsibility per module), never by arbitrary line chunks.
- Baseline at 2027-01-01: 1,252 source files, 47 above 400 lines, none above 500. `apps/desktop/scripts/file-size.test.ts` fails above 500; do not add to the other count.

## 2. Reusable components and DRY

- Shared, non-UI helpers (formatters, path text helpers, parsers, types) go in `packages/shared`.
- UI primitives go in `packages/ui`.
- Before writing a query, an IPC wrapper or a formatter, search for an existing one. Do not duplicate them across panes.
- Three copies of the same logic is a bug: extract it.

## 3. React render optimization

Complements the React Rules in `CLAUDE.md`.

- **Always use Zustand selectors** (`useStore((s) => s.x)`). Never bare `use*Store()`, which re-renders on every change.
- With `React.memo`, lift empty default object/array props (`= {}`, `= []`) to **module-level constants**. A fresh literal per render defeats the memo.
- **Reset loading flags in `finally`**, never only on the success path.
- **Dynamic-import heavy libraries** (Monaco, mermaid, katex) so they stay out of the main chunk.
- No floating `.then()` in JSX handlers: use an `async` handler with `try/catch/finally`.
- CI runs react-doctor on the PR's changes. Fix the cause, no disables.

## 4. Strict TypeScript and Biome

- `strict: true` and `noUncheckedIndexedAccess: true` in every package's tsconfig.
- **Zero** `@ts-ignore` / `@ts-expect-error`.
- Avoid `any`: use `unknown` plus narrowing, or the explicit Electron / tRPC types (for example `Electron.OpenDialogOptions`).
- `biome check --error-on-warnings` (pinned 2.4.7) covers **every** workspace package, including `packages/cli`.
- Every workspace package defines a `typecheck` script so `turbo run typecheck` covers all of them.

## 5. Error handling and async

- Never swallow an error silently without a **reason comment** saying why it is safe.
- Distinguish:
  - **Best-effort cleanup** (`fs.unlink(...).catch(() => {})` on a temp file): allowed, with a comment.
  - **Operational failures** (spawn, DB, IPC, network): must log (without secrets, see `CLAUDE.md` "Logs are public") or surface to the person.
- Async state (spinners, in-flight flags) is reset in `finally`.

## 6. Security and Electron hygiene

- `contextIsolation: true`, `nodeIntegration: false` on every `BrowserWindow`.
- Prefer `execFile` / `execFileSync` with an argument array over shell-interpolated `exec` / `execSync`. Binary paths and user text never go through a shell.
- Validate external input: deep links, URLs, IPC arguments, file paths.
- Sandbox iframes (`sandbox` attribute) wherever the content allows.
- Never commit secrets. Per-agent tokens live only in files that are swept when the agent is gone; do not leave them in stale temp files.
- Untrusted text, identity and config rules: see `CLAUDE.md`.

## 7. Testing and CI

- **Every bug fix ships a regression test**, unless one that exists already fails without the fix. No duplicated tests, and none that only checks its own mocks.
- Tests get `libsql` through `apps/desktop/test/libsql.ts`, which closes each test's databases after it: on Windows, one dropped while open can crash the test worker.
- No real wall-clock sleeps in unit tests: make settle/timeout values injectable and override them in tests.
- Cap local test workers outside CI (`maxWorkers`) so a laptop stays usable.
- Keep green before merge: `bun run lint`, `bun run typecheck`, `bun run test`, `bun run test:shared`, `cargo test` (if Rust was touched) and `build`.
- Changes to anything the PTY sidecar bundles bump `SIDECAR_VERSION` (see `CLAUDE.md`).

## 8. Documentation layout

`/docs` at the repo root:

| Path | Purpose |
|------|---------|
| `ARCHITECTURE/` | How each subsystem works, one file per area (indexed in `CLAUDE.md`) |
| `GUIDES/` | Features, shortcuts, release, side instance |
| `RESEARCH/` | Dated analyses and reviews that feed the board |
| `CONVENTIONS.md` | This file |
| `TASK_TODO.md` | Pending work only; completed work moves to `TASK_COMPLETED/YYMM.md` |

Update the matching `ARCHITECTURE/` file in the same PR as the code. Do not put subsystem detail in `CLAUDE.md`, which every session loads. Writing rules for `docs/` are in [README.md](./README.md).
