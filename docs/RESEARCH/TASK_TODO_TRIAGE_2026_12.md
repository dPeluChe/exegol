# Exegol — Triage of `docs/TASK_TODO.md`, 29 Dec 2026

> Base: `main` at `8499c87d`. Read-only review of the backlog, cross-checked against the code,
> `docs/TASK_COMPLETED/`, `docs/ARCHIVED/`, PR #726 (T260, the Dec 25 audit) and Issues
> #732, #733 and #734. The category A features were implemented in separate PRs (list below). This document is PR [#741](https://github.com/dPeluChe/exegol/pull/741).

## How it was classified

- **A — apply now**: small or medium scope, clear spec, no pending product decision, low risk
  and likely testable on Linux.
- **B — viable, needs a decision from Antonio**: changes behavior, touches the person's
  configuration, is large (L), depends on another decision or needs live validation before choosing.
- **C — drop, parked or already done**: parked by Antonio, superseded by another task, live
  verification only, or already covered by an open PR/Issue.

Effort: XS < S < M < L. Value: high / medium / low according to what the backlog itself records
(priority and measured usage).

## Summary

| Task | What it asks for (pending) | State in the code | Cat. | Effort | Reason in one line |
|---|---|---|---|---|---|
| T257 | Choose which CLIs to update in the notice | Not done | **A** | S | Clear spec, renderer only → PR |
| T210 | Filters and sorting in the Projects view | Partial (compact cards and search since 2026-11-07; sidebar filter in #716) | **A** | S | Reuses the sidebar filter → PR |
| T259 | `browser_screenshot` with no response in 30 s | No limit of its own on `capturePage` | **A** | S | Defensive limit and retry → PR; still needs a live repro |
| T185.21 | Archiving tasks can overwrite `tasks_completed.md` | Confirmed: any read error rewrote the file | **A** | XS | Data loss, small fix → PR |
| T258 (`in_reply_to`) | Store `in_reply_to` in `messages` | Only in memory and in the header | **A** | S | Additive migration → PR |
| T237 (`[Stall]`) | Don't count a span with system suspension as a stall | Only ignored spans > 10 s | **A** | S | Diagnostics, no product change → PR |
| T244 | Narrow-pane bars | Not done | A (next) | S-M | Clear UI; worth checking by eye |
| T225 | Company chat: what each tool did | The chat only stores names | A (next) | S-M | Antonio's request; take care not to show outputs or content |
| T235 | OSC 7501 details (`msg`, `error`, `kind=auth`) | The Rust parser ignores `msg` and `error` | A (next) | S | Touches Rust and the native module does not build on this box |
| T242 (×N notices, file sizes) | Small ideas | Not done | A (next) | S | Low risk, low value |
| T179.3 | Recent commands on top in the palette | Not done | A (next) | XS | Small |
| T185.16 | Settings defined three times | Still the case | A (next) | S | Refactor with tests; risk of drift |
| T193.4 | `spawn-helper` without the execute bit | No `afterPack` hook | A (next) | XS | Only verifiable in a macOS DMG |
| T258 (GPT-6 prices) | Price of the Codex GPT-6 models | `gpt-6-*` stays unpriced | B | S | The Codex ids (`gpt-6-astra`, `gpt-6-mini`) don't match the official page |
| T258 (rest) | Per-project MCP, batched messages, `wake: false`, per-session context | Not done | B | S-M | Changes message delivery and cost; Antonio left it "on record" |
| T256 | Live sessions with no use | 12 h suspension done (#713) | B | S per item | "Analyze before deciding" |
| T255 | Agents without an interactive shell | Not done | B | M | Changes the startup of every CLI; needs live verification |
| T252 | Native MCP bridge | Not done | B | M | New binary to sign on 3 systems |
| T253 | MCP servers via npx | Not done | B | S-M | Measure first |
| T227 | Restart: resume only what is visible (C3) | Awaiting decision | B | M | Changes behavior |
| T226 | Ollama and project search with no use | No UI | B | S | Wire up or remove |
| T213 | Restructure and unused sections | Phases 1-6 done | B | L | Decide whether to hide or remove Pipelines, Parallel Runs, QA, Prompts |
| T142 | GitHub token for agents, merge guards, comments | Partial | B | M | Security decision pending (GH_TOKEN to agents) |
| T173 | MCP identity per session | opencode and Gemini done | B | M | Devin and agy need live measurement before closing the gap |
| T203 | iOS simulator | Draft PR #359 | B | L | Private API, third-party binary |
| T206 / T207 / T208 | API client, Docker, database | Not done | B | L / M / L | "Next big feature" for Antonio to choose |
| T228 | Views phase 2+ | Phase 1 done | B | M per phase | Candidate for the next big feature |
| T230 / T229 | Assistants, agendas, remote workers | Analysis | B | ? | Undecided |
| T233 / T234 | Terminal tools, OSC 7577 | Not done | B | M-L | Guards and trust rules to be decided |
| T238 | Harden CI and releases | Partial | B | M | Update signing and branch protection belong to the owner; overlaps with #733/#734 |
| T240 | Generative UI | Pilot done | B | M | Antonio needs to try the redesigned window |
| T212 | Monaco find does not close with Esc | Not reproduced | B | S | Needs a repro in the app |
| T218 / T219 | Recover after an API error; survive an update | Partial | B | M | T219 waiting on Windows |
| T222 / T201 | Voice and dictation | Partial | B | M | Licenses and engine choice |
| T224 | Commander | Partial | B | M | Several open decisions |
| T165 / T174 | Messaging and competitor ideas | Many partial | B | M | Design and decisions |
| T185.10 | Git and PR polls | Partial | B | M | Medium-high performance impact, changes refresh |
| T195 | Universal build | arm64 | B | M | Are there Intel users? |
| T254 / T249 / T217 | Kanvas, LobeHub, colabs | Ideas | B | M | Low priority or measurement pending |
| T231 / T250 | Agent browser, external text | Partial | B | S-M | Security, needs design |
| T260 (PR #726) | Dec 25 audit | #728, #729, #730, #731 address it | C | — | Already in open PRs |
| BUG-29 | Tokens per session at 0 | Issue #732 | C | — | Already filed |
| Vulnerable dependencies | — | Issue #733 | C | — | Already filed |
| Bundle, scrollback, CI cache, log-parser | — | Issue #734 | C | — | Already filed |
| T239 | Per-hunk review | Analysis done | C | — | Parked by Antonio (2026-12-07) |
| Parked | T73, T71, T97, T114, T154, T46, T92, T60, T153, T188, T189, T122, T93, T94, T134-T139, T58 | — | C | — | Parked; do not reopen unless asked |
| Verify live / platforms | Verification checklists | — | C | — | These are checks for Rigo, Neptali or Antonio, not features |

## Category A: implemented

| Task | PR | What it does |
|---|---|---|
| T257 | [#735](https://github.com/dPeluChe/exegol/pull/735) | Per-CLI checkbox in the updates notice; only the checked ones are updated and restarted; one left out does not reopen the notice, and stays unchecked, until a newer version |
| T210 | [#736](https://github.com/dPeluChe/exegol/pull/736) | Filter (reuses `ProjectsFilterMenu` and `passesFilter`), group and sort (the sidebar's order, last activity, name) in the Projects view; the Cmd+n badges keep following the project id |
| T259 | [#737](https://github.com/dPeluChe/exegol/pull/737) | 12 s (visible) and 22 s (full page) limit, 25 s for the whole call, one retry on a capture error, actionable error for the agent |
| T185.21 | [#738](https://github.com/dPeluChe/exegol/pull/738) | Archiving never writes over an archive it did not read whole; Create TODO.md opens an existing `docs/TODO.md`; shows errors in a toast |
| T258 | [#739](https://github.com/dPeluChe/exegol/pull/739) | Migration `w3_054` adds `messages.in_reply_to`; it is stored on enqueue |
| T237 | [#740](https://github.com/dPeluChe/exegol/pull/740) | Nothing between `powerMonitor`'s suspend and resume is logged (comparing clocks does not work on macOS) |

Note on T257: the backlog says both "the rest stay offered next time" and "a CLI left out is not
asked about again until a newer version". The second was followed, as it is the more specific.

### A next (not implemented in this round)

T244, T225, T235, T242 (repeated notices ×N), T179.3, T185.16 and T193.4 are small and clear, but
T244 and T225 need visual review, and T235 and T193.4 touch Rust or macOS packaging, which cannot
be validated on this box.

## Category B: proposals and decision requested

1. **T258 GPT-6 prices.** OpenAI's official pricing page (read 2026-12-29) lists
   `gpt-6.3-astra` (8 / 40 USD per 1M, short context), `gpt-6.2-sol` (2 / 10), `gpt-6.1-terra`
   (1 / 5) and `gpt-6-luna` (0.10 / 0.50). The `model-lists` test shows that Codex uses
   `gpt-6-astra` and `gpt-6-mini`. **Decide**: confirm with a real Codex session which ids it
   writes in its logs and which official model each one maps to before setting prices. Meanwhile,
   "unpriced" is more honest than a wrong price.
2. **T258 messages.** Deliver waiting messages together, and `wake: false`. **Decide** whether
   it is acceptable for replies to interleave differently and who may send without waking.
3. **T256.** Show idle live sessions in Monitor > Resources, with Suspend. It is low risk and
   display-only; detecting orphan processes with ppid 1 is separate. **Decide** whether to build
   the view.
4. **T255.** Capture the login environment once and start the CLI without an interactive shell,
   falling back to `-ic`. Saves ~0.4-2.5 s per startup and the orphaned powerlevel10k zsh processes.
   **Decide** after testing with each CLI and on Linux.
5. **T252.** Native Rust bridge for the MCP (~0.5 GB less with 30 sessions). **Decide** whether it
   is worth the cost of signing and packaging one more binary on three systems.
6. **T226.** **Decide** whether to wire up project search (notes, palette) or remove `search`,
   `indexer`, the Ollama block and the Doctor check.
7. **T213.** **Decide** whether to hide (S, reversible) or remove (M) Pipelines, Parallel Runs, QA
   Tests and Prompts, which had 0 rows.
8. **T227 C3.** **Decide** whether a restart resumes only what is visible, pinned, and the Commander.
9. **T142.** **Decide** whether agents receive the stored token as `GH_TOKEN`.
10. **Next big feature.** The order suggested by the reviewer: T228 phase 2, T207 Docker, T208
    read-only SQLite, T230 agenda UI, T203 simulator (draft #359), T206 API client.
    **Decide** which goes first.
11. **T240.** Antonio tries the redesigned window and the table type before continuing.
12. **T212.** Reproduce in the app the search widget that does not close with Esc.
13. **T238.** Update metadata signing and branch protection: owner steps.
14. **T195.** Universal build only if there are Intel Macs to support.

## Category C

- T260 and Issues #732, #733, #734 are already filed; #728-#731 address part of T260.
- T239 parked by Antonio.
- Parked ideas (list in `TASK_TODO.md`): do not reopen unless asked.
- The "Verify live" and platform lists are checks, not features.

## External research

- GPT-6 prices: <https://developers.openai.com/api/docs/pricing> (2026-12-29).
- The backlog itself already summarizes how similar tools (Orca, Rex, Athas, Kanvas,
  LobeHub, gentle-shell-gpui) do it in `docs/RESEARCH/`; nothing was found that changes the classification.

## What could not be validated

- Nothing was run in the app: the box is Linux with no display and no macOS. The UI of T257 and T210,
  the real behavior of `capturePage` on hidden panes (T259) and real system suspension (T237)
  are left to be tested on Antonio's Mac.
- The native Rust module does not build on this box (`pkg-config` is missing); the JS tests run without it.
