# Exegol — Documentation

> Documentation index and writing guidelines. Updated 2026-09-30 (README split: features and shortcuts moved to GUIDES/).

## Structure

| Location | Contents |
|----------|----------|
| `TASK_TODO.md` | **Active board** — pending tasks only, priority-ordered |
| `CONVENTIONS.md` | Engineering conventions for people and agents: file size, DRY, React, TypeScript, errors, security, tests, docs layout |
| `TASK_COMPLETED/` | Completed task archive, monthly files (`YYMM.md`) |
| `CHANGELOG.md` | Release-oriented history (what a user cares about per version) |
| `ARCHITECTURE/` | How each subsystem works, one file per area (index in `CLAUDE.md`), and capability docs |
| `PROJECT_DEFINITION/` | Vision, problem statement, stack decisions, feature roadmap (living set, created 2026-03) |
| `GUIDES/` | Features, keyboard shortcuts, release & distribution, pipeline evidence in CI, dictation model bench |
| `RESEARCH/` | Analyses that feed the board: competitive reviews, stack reviews, audits, benchmarks |
| `AGENT_PROMPTS/` | Briefs handed to agents working in worktrees |
| `ARCHIVED/` | Obsolete docs kept for historical context (see `ARCHIVED/README.md`) |

## Key documents

| Document | What it is |
|----------|------------|
| [TASK_TODO.md](./TASK_TODO.md) | The single source of truth for pending work |
| [../CONTRIBUTING.md](../CONTRIBUTING.md) / [../AGENTS.md](../AGENTS.md) | How to contribute, for people and for AI agents |
| [RESEARCH/TASK_TODO_TRIAGE_2026_12.md](./RESEARCH/TASK_TODO_TRIAGE_2026_12.md) | The board read against the code on 29 Dec 2026: what to apply, what needs a decision, what to leave |
| [CONVENTIONS.md](./CONVENTIONS.md) | How we write code: size ceiling, DRY, React renders, strict TS and Biome, errors, Electron security, tests and CI |
| [RESEARCH/TECHNICAL_REVIEW_2026_12.md](./RESEARCH/TECHNICAL_REVIEW_2026_12.md) | Whole-repo review of 29 Dec 2026: baseline, P0/P1/P2 findings with file:line and their state |
| [RESEARCH/QM_REVIEW_2026_11.md](./RESEARCH/QM_REVIEW_2026_11.md) | qm read against Exegol: ranked ideas with file pointers, what to discard; items 1-3 (idempotent messages, wake chain cap, handoff wording) done |
| [RESEARCH/REMOTE_WORKERS_SANDBOXES_2026_11.md](./RESEARCH/REMOTE_WORKERS_SANDBOXES_2026_11.md) | Workers in cloud sandboxes instead of local worktrees: what Exegol would need, limits, providers and prices, open source managers (T229, not decided) |
| [RESEARCH/BOTS_AND_OUTSIDE_AGENTS_2026_11.md](./RESEARCH/BOTS_AND_OUTSIDE_AGENTS_2026_11.md) | Orca Bots, TaroBird and TalkTo read against Exegol: assistants, schedules, a deploy watcher, outside agents (T230, not decided) |
| [RESEARCH/VIEWS_CANVAS_2026_11.md](./RESEARCH/VIEWS_CANVAS_2026_11.md) | Every view of a local web app as thumbnails on one canvas: what exists, a measured spike, phased design (T228) |
| [RESEARCH/AGENT_TOKEN_COST_2026_12.md](./RESEARCH/AGENT_TOKEN_COST_2026_12.md) | What agents spend tokens on, measured: fixed context, steps, messages, and what to change (T258) |
| [RESEARCH/GENTLE_SHELL_GPUI_2026_12.md](./RESEARCH/GENTLE_SHELL_GPUI_2026_12.md) | gentle-shell-gpui (Rust + GPUI, one agent over RPC) read against Exegol: product ideas, render and resource tricks, CI and release hardening (T236-T242) |
| [RESEARCH/HUNK_REVIEW_2026_12.md](./RESEARCH/HUNK_REVIEW_2026_12.md) | T239 analysis: review per hunk before (Claude Code hook) and after the write (every CLI) |
| [RESEARCH/GENERATIVE_UI_2026_12.md](./RESEARCH/GENERATIVE_UI_2026_12.md) | T240 pilot: an agent shows a checklist or form in a floating window, `ui_show` + `ui_wait` |
| [RESEARCH/REX_2026_12.md](./RESEARCH/REX_2026_12.md) | Rex terminal (Superlogical): what Exegol already has, terminal tools for agents, Program Resume Protocol (OSC 7577), OSC 7501 details (T233-T235) |
| [RESEARCH/MCP_FOOTPRINT_AND_RESTART_LOAD_2026_11.md](./RESEARCH/MCP_FOOTPRINT_AND_RESTART_LOAD_2026_11.md) | What each session starts for MCP, measured after a 65 session restart, and the options (T227) |
| [RESEARCH/COLABS_INBOX_NOTES_DESIGN_2026_11.md](./RESEARCH/COLABS_INBOX_NOTES_DESIGN_2026_11.md) | Design for T217: colabs, inbox and notes, with usage numbers and outside evidence |
| [RESEARCH/HIDE_COMPARISON_2026_11.md](./RESEARCH/HIDE_COMPARISON_2026_11.md) | Hide compared with Exegol and what came of it |
| [RESEARCH/LOBEHUB_COMPARISON_2026_12.md](./RESEARCH/LOBEHUB_COMPARISON_2026_12.md) | LobeHub read against Exegol: coding CLIs from a chat workspace, acceptance with evidence, PR merge as acceptance, trusted review feedback |
| [RESEARCH/ROMA_ANALYSIS_2026_11.md](./RESEARCH/ROMA_ANALYSIS_2026_11.md) | Roma (a to-do list for agents over MCP) compared with Exegol: elements to weigh for the Commander |
| [RESEARCH/WEBGPU_RENDERER_2026_10.md](./RESEARCH/WEBGPU_RENDERER_2026_10.md) | WebGPU vs WebGL terminal rendering (wraithterm), benchmark and the atlas churn guard |
| [RESEARCH/PERF_AUDIT_2026_10.md](./RESEARCH/PERF_AUDIT_2026_10.md) | Performance audit: renders, bundle, requests, DB, assets and packaging, with ids to pick from |
| [RESEARCH/KEEP_MOUNTED_PROJECTS_2026_10.md](./RESEARCH/KEEP_MOUNTED_PROJECTS_2026_10.md) | Keep the last projects mounted on a switch: what breaks, cost, phased design |
| [RESEARCH/COMPETITIVE_UPDATE_2026_10.md](./RESEARCH/COMPETITIVE_UPDATE_2026_10.md) | October competitor review (48 repos) feeding T200 |
| [RESEARCH/COMPETITIVE_UPDATE_2026_11.md](./RESEARCH/COMPETITIVE_UPDATE_2026_11.md) | November competitor review (48 repos) feeding T213 |
| [RESEARCH/EXEGOL_REVIEW_2026_09_05.md](./RESEARCH/EXEGOL_REVIEW_2026_09_05.md) | Latest whole-app review feeding the board |
| [ARCHITECTURE/OWL_FLEET_WATCH.md](./ARCHITECTURE/OWL_FLEET_WATCH.md) | Dashboard fleet + Watching design |
| [RESEARCH/CODE_HEALTH_AUDIT_2026_07.md](./RESEARCH/CODE_HEALTH_AUDIT_2026_07.md) | Code audit feeding Wave 2.6 (T149–T152) |
| [RESEARCH/COMPETITIVE_REVIEW_2026_07.md](./RESEARCH/COMPETITIVE_REVIEW_2026_07.md) | Market analysis behind the moat thesis (Pipelines → Evidence → Undo → Scoring) |
| [RESEARCH/BENCHMARKS.md](./RESEARCH/BENCHMARKS.md) | Performance baselines tracked over time |
| [GUIDES/FEATURES.md](./GUIDES/FEATURES.md) | Everything the app does, by area (the README keeps the highlights) |
| [GUIDES/KEYBOARD_SHORTCUTS.md](./GUIDES/KEYBOARD_SHORTCUTS.md) | App and terminal shortcuts |
| [GUIDES/RELEASE.md](./GUIDES/RELEASE.md) | Release & distribution guide |
| [GUIDES/SIDE_INSTANCE.md](./GUIDES/SIDE_INSTANCE.md) | Run a second Exegol beside the installed one (`EXEGOL_DATA_DIR`) |
| [GUIDES/DICTATION_BENCH.md](./GUIDES/DICTATION_BENCH.md) | Compare speech models on kept dictation recordings (dev script) |
| [PROJECT_DEFINITION/README.md](./PROJECT_DEFINITION/README.md) | Vision + problem statement + document map |

## Writing rules

1. **No .md files at project root** except `README.md` (+ its Spanish copy `README.es.md`, kept in step), `CLAUDE.md`, `AGENTS.md`, `CONTRIBUTING.md`, `SECURITY.md` and `CODE_OF_CONDUCT.md` (plus `LICENSE`)
2. **UPPERCASE** doc subfolders (`RESEARCH/`, not `research/`); UPPERCASE_SNAKE_CASE for new doc files
3. **TASK_TODO.md is pending-only** — completed tasks move to `TASK_COMPLETED/YYMM.md` (dated sessions), user-facing changes to `CHANGELOG.md` per version
4. **Archive, don't delete** — obsolete docs go to `ARCHIVED/` with a note in `ARCHIVED/README.md`
5. **Research feeds tasks** — analyses live in `RESEARCH/` and are cited as `Source:` by board tasks
6. **Legacy filenames inside `ARCHIVED/` keep their original casing** — link integrity from historical work logs beats convention there
