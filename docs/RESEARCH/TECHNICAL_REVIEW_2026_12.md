# Exegol — Technical Review, 29 Dec 2026

> Prioritized review of `dPeluChe/exegol` at commit `8499c87d` (branch `docs/review-2026-12-29`).
> Findings below are scoped to avoid duplication with open work: **PR #726** (T260, the 25 Dec audit in
> `docs/TASK_TODO.md`) and **PR #359** (iOS Simulator pane). Where a finding overlaps #726 it is
> cross-referenced, not re-specified. Nothing in #359 is touched here.
> Issues #732, #733 and #734 call this file `docs/REVIEW-2026-12-29.md`.

## Status

| Finding | State |
|---------|-------|
| P0-1, P1-1 | Done in #729 |
| P1-2, P1-3 | Done in #728 |
| P1-6 | Done in #730 |
| P2-2 | Test workers done in #730; cargo and turbo in T260 |
| P2-3 | First three done in #731; the other four open |
| P2-5 | `showOpenDialog` done in #731; `log-parser.ts` in issue #734 |
| P2-6 | Done in #731 |
| P2-7 | Done: [CONVENTIONS.md](../CONVENTIONS.md) |
| P1-4 | Fixed 2026-12-30 (issue #732) |
| P1-5 | Issue #733 |
| P2-1, P2-4 | Issue #734 |

## Executive summary

The codebase is healthy: lint, typecheck, both test suites and the renderer build pass. The risks are
at the edges: one script that can kill a production app's live sessions (P0), a shell-routed `exec`, a
housekeeping sweep that never deletes agent-token files, known-zero token accounting, dependency
advisories, and CI/tooling blind spots (three workspace packages have no typecheck; `packages/cli` is
not linted). Conventions are now written down in [CONVENTIONS.md](../CONVENTIONS.md).

## Baseline and verification

| Check | Result | Note |
|-------|--------|------|
| `bun run lint` (Biome 2.4.7) | **Pass** — 1,649 files, 0 warnings/errors | Gap: `packages/cli` excluded (P1-6) |
| `bun run typecheck` | **Pass**, but runs only `@exegol/desktop` (1 task) | `packages/shared`, `packages/ui`, `packages/cli` have no `typecheck` script (P1-6) |
| `bun run test:shared` | **Pass** — 19 files, 168 tests | |
| `bun run test` (`apps/desktop`) | **Pass** — 408 files passed, 1 skipped (3,120 passed, 11 skipped), ~41 s | |
| `apps/desktop` `electron-vite build` | **Pass** — 1 m 4 s | |
| `node-pty` native rebuild | **Not runnable** on the Linux review box | `make` missing |
| `cargo test` / `@exegol/core-rust` | **Not runnable** | `rustc 1.85.1` vs `napi@3.8.3` requiring `>= 1.88` |

Source-size baseline: 1,249 source files, 45 above 400 lines, 1 above 500 lines.

## Findings

### P0

**P0-1 — `kill:sidecar` kills live production sessions.** `package.json:21`:
`"kill:sidecar": "pkill -INT -f pty-sidecar-entry.js || true"`. The pattern matches *any* process whose
command line contains `pty-sidecar-entry.js`, including the installed app's detached sidecar, which holds
the person's live agent terminals. It runs from `clean:dev`, `dev:clean` and `dev:fresh`. Cross-ref PR #726 P0-2.
*Proposal:* add `scripts/kill-dev-sidecar.sh` that matches only this repo's dev sidecar (by absolute script
path under the repo, or by the dev data dir / pidfile), use it for `dev:fresh`, and remove the sidecar kill from `clean:dev`.

### P1

**P1-1 — Shell-routed `exec` for CLI versions.** `apps/desktop/src/main/system/cli-versions.ts:53` calls
``exec(`"${binPath}" --version`)``. The path goes through a shell: command-injection risk on unusual PATH
entries, plus an extra shell spawn per CLI. *Proposal:* `execFile(binPath, ["--version"], opts)`.

**P1-2 — Per-agent config files are never swept.** `apps/desktop/src/main/system/housekeeping.ts:48-56,144`
compares per-agent files (`hooks`, `mcp` — which contain agent tokens — and `model-settings`) against *all
historical* rows in `agents`, so nothing is ever treated as orphaned (~2,100 leaked files observed).
Cross-ref PR #726. *Proposal:* keep only live agent IDs (non-terminal statuses); delete the rest.

**P1-3 — Daily sweep can be skipped.** `housekeeping.ts:156`: `if (last && Date.now() - last.at < DAY_MS) return;`.
`last.at` is stamped after the work finishes, so a `setInterval(..., DAY_MS)` tick that fires a few ms early
sees `< DAY_MS` and skips; the sweep then waits another day. *Proposal:* compare against
`DAY_MS - 60 * 60 * 1000`.

**P1-4 — Tokens and cost per session are always 0 (BUG-29).** Writer `apps/desktop/src/main/db/queries/token-usage.ts:89`
disagrees with readers `agent-history.ts:144`, `parallel-runs.ts:161`, `scoring.ts:159`, `token-usage.ts:60`.
Cross-ref PR #726. Tracked as a **dedicated issue**, not fixed in this PR: it needs a schema index, the Codex
rollout ID, and resumed-session deduplication.

**P1-5 — Dependency vulnerabilities.** `bun audit --prod`: 9 vulnerabilities (7 high, 2 moderate) in
`builder-util-runtime@9.5.1`, `js-yaml@4.1.1`, `nanoid@5.1.7`, `semver@7.7.4`, `zod@3.25.76`. Full audit: 35
packages, including `cross-spawn@7.0.6` (critical, Windows), `electron@41.0.2`, `dompurify`, `vite`.
Tracked as a **dedicated issue**: `zod` 3→4 and `electron` / `electron-builder` bumps need cross-OS
packaging verification.

**P1-6 — Monorepo lint and typecheck blind spots.** `biome.json` and the root `package.json` `lint` script
omit `packages/cli`. `packages/shared`, `packages/ui` and `packages/cli` have no `typecheck` script, so
`turbo run typecheck` runs 1 of 5 packages. *Proposal:* add `typecheck` (`tsc --noEmit`) to the three
packages and include `packages/cli` in Biome's scope; fix what surfaces.

### P2

**P2-1 — CI has no Bun or Cargo caching.** `.github/workflows/ci.yml` on macOS, Windows and Ubuntu
recompiles Rust dependencies from scratch every run. *Proposal:* cache `~/.bun/install/cache` and Cargo
registry + `target/` (for example `Swatinem/rust-cache`).

**P2-2 — Local worker saturation.** `apps/desktop/vitest.config.ts`, `packages/shared/vitest.config.ts` and
`turbo.json` set no `maxWorkers` outside CI. Cross-ref PR #726 P0-5. *Proposal:* cap workers locally
(for example half the cores), leave CI uncapped.

**P2-3 — React health (react-doctor).**
- `GitHubMenu.tsx:319` — loading flag reset outside `finally`.
- `BrowserAddressBar.tsx:69` — empty default prop breaks `React.memo`.
- `CompanyChat.tsx:304` — floating `.then` in a JSX handler.
- `FilePreview.tsx:294` — iframe sandbox review.
- `BranchMenu.tsx:370` — nested interactive control.
- `ViewsCanvas.tsx:105` — missing keyboard handler.
- `CodeViewer.tsx:3,5` — eager heavy imports (use dynamic import).

**P2-4 — Renderer bundle and I/O.** Chunks: `monaco` 8.14 MB, main `index` 2.38 MB, `xterm` 616 KB,
`UsageSection` 420 KB. Also scrollback is fully rewritten every 5 s (`pty-scrollback.ts:47-74`; cross-ref
PR #726 P2-9). *Proposal:* lazy-load Monaco and `UsageSection`; append-only scrollback writes.

**P2-5 — Typing polish and file size.** One file above 500 lines: `apps/desktop/src/main/tokens/log-parser.ts`
(515); 45 files sit between 401 and 500. `apps/desktop/src/preload/index.ts:276` has `options: any`
(use `Electron.OpenDialogOptions`). 9 empty `catch` blocks: most are JXA/AppleScript in `media-pause.ts`
(acceptable with a comment); review `event-bus.ts:57`, `terminal-link-providers.ts:74`, `speech/player.ts:48`.

**P2-6 — Slow browser unit tests.** `apps/desktop/src/main/browser/tool-outcome.ts:22` has
`LOAD_SETTLE_MS = 400`, costing ~16 s of wall-clock waiting across 2 test files. Cross-ref PR #726 P2-14.
*Proposal:* injectable settle override, set to ~0 in tests.

**P2-7 — Missing conventions doc.** Addressed in this PR: [CONVENTIONS.md](../CONVENTIONS.md).

## Candidates for `dPeluChe/repokit` (reusable standard checks)

Checks that would catch the above across every TypeScript/Electron repo automatically:

1. `repokit check file-size --max 500 --warn 400` — P2-5.
2. `repokit check monorepo-scripts` — every workspace package has `typecheck` and is covered by the Biome/ESLint config (P1-6).
3. `repokit check child-process-exec` — flag shell-interpolated `exec(` / `execSync(` where `execFile` fits (P1-1).
4. `repokit check docs-conventions` — `docs/CONVENTIONS.md` and `docs/ARCHITECTURE/` exist and are indexed (P2-7).
5. `repokit check ci-cache` — flag Rust/Bun/Node CI jobs without dependency/target caching (P2-1).

## Scope notes

- This PR changes documentation only: no source file is modified.
- P0-1 and P1-1…P1-3, P1-6 are small enough for one follow-up PR each; P1-4 and P1-5 get their own issues.
- Overlap with #726 is by cross-reference only; #359 (iOS Simulator pane) is out of scope.
