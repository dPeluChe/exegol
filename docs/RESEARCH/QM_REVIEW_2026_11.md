# qm compared with Exegol (2026-11)

qm (yc-software/qm, MIT) read from a local clone of its source on 2026-11-30. Nothing was run: what follows is a reading of its code, not a measured result, and no idea here has been tried in Exegol beyond items 1 to 3 below.

## What qm is now

qm is no longer only a team server. It now ships a desktop app that drives native macOS apps (computer use) with a good deal of care, and a lot of mature logic for agents that work on their own for long stretches without losing their way. Its memory and voice go through cloud services; there Exegol, which keeps both local, is ahead.

The license is MIT, so prompts and patterns can be copied with attribution.

## Ranked list

### First: low effort, fits directly

| # | Idea | qm | Exegol today |
|---|---|---|---|
| 1 | **Idempotent `agent_send` and `inbox_post`.** The agent sends a `requestId`; a retry with the same content gets the original message, the same key with other content is an error. Delivery state is per recipient and expires at 6 h with a log line. A CLI that retries a call after a timeout could otherwise send a message twice | `src/sessions/session-syscalls.ts` (`hashId` over session, run and `requestId`), `src/idempotency/idempotency-store.ts` | Done (see Status) |
| 2 | **Cap per causal chain, with a lossless fallback.** Each message an agent causes adds 1 to a counter that travels with the chain; input from the person resets it. At the cap the message stays in the mailbox and the sender is told why: never dropped silently. Complements the inbox's 20 agent messages in a row | `src/sessions/session-syscalls.ts` (`SESSION_MESSAGE_DEPTH_CAP = 8`, `leaveMail`) | Done (see Status) |
| 3 | **Handoff wording between agents.** A session handed a task reads "do it now, after your current task, or decline it", and a reply wakes nobody beyond the sender. Close to verbatim for `agent_send`, and for the Commander's notices | `src/sessions/session-mailbox.ts` (`PEER_TASK_BANNER`), `src/agent/agent-tools/record.ts` | Done for `agent_send` (see Status); Commander notices not yet |
| 4 | **Local security log.** A table of what happened without the content (action, agent, resource, outcome, metadata): tokens minted and revoked, claim conflicts, browser blocks, refused secret saves. Answers "what did session 3 try to do?" without breaking the rule that logs carry no content | `src/audit/audit-log.ts` | `agent_events` for browser actions, `commander_log` for the Commander; nothing app-wide |
| 5 | **Hide secret values in what agents see.** Real values of injected variables are replaced, also base64 or URL-encoded, in MCP results, browser logs and messages between sessions | `src/security/secret-masking.ts`, `src/credentials/credential-injection.ts` | `redact()` in bug reports only |

### Next: medium effort, high value

| # | Idea | qm | Exegol today |
|---|---|---|---|
| 6 | **Goal mode with an independent governor.** A session works toward a goal. At each prompt Exegol sends the continuation with an audit ("check each requirement against the current state"). Every so often a separate model decides whether it continues, is done, should step back or needs the person, and then calls `alert_person`. The agent cannot declare itself done. The largest gap against qm; deserves a design doc before code | `src/agent/goal.ts`, `src/agent/agent-tools/goal.ts`, `src/loops/governor.ts` | Stuck turn alert, Commander feed |
| 7 | **Process watches as an MCP tool.** PR watch made general: "wake me when this dev server or these tests print X, finish, or stay quiet for 3 min". Cheap because Exegol owns the PTY. At least 60 s between notices, delivered at the prompt boundary | `src/monitors/`, `src/processes/` | PR watch only |
| 8 | **Approval gate for destructive Exegol MCP tools.** One-time approval bound to the hash of tool + arguments, and Exegol itself runs what was approved, so an agent cannot ask for X and then do Y | `src/core/orchestrator/approvals.ts`, `src/core/approval-id.ts` | Access modes; no per-call approval |
| 9 | **Pipeline and cron health.** Each one is healthy, degraded, failing or quarantined by failures in a row, how many outputs were rejected and whether a cron has gone long without firing. It tells only when health gets worse, and hands that to the Commander. Each cron firing leaves a note for the next one and carries fixed rules: "report what was verified, not what was started"; "if the numbers did not move, it is a blocker" | `src/loops/governor.ts`, `src/loops/loop-fire.ts`, `src/loops/success-evaluation.ts`, `src/cron/` | Pipeline evidence, scheduler; no health state |
| 10 | **Notes captured at a session's end, and a scheduled cleanup.** Notes are proposed under rules: only what the person said, directives word for word, that something exists and why but not its internals. Then duplicates and stale ones are merged or retired, skipping folders with no change | `src/memory/`, `src/loops/loop-store.ts` | `note_write` by the agent; no capture or cleanup |

### Loose ideas worth keeping

- **Tab predicts the next message** in Company's chat ("merge it", "status?"). Its prompt can be reused almost as is: `src/agent/next-prompt-prompt.ts`.
- **`expect` on browser actions** (gone, value is, title is), answered verified, already or unmet. More precise than Exegol's `changed`: `desktop/desk/PROTOCOL.md`, `desktop/runtime.js`.
- **Commander voice**: a summary of what is running at start; spoken progress, spaced out; never say "done" until the session confirms it; a spoken "yes" never approves a tool: `src/voice/voice.ts`.
- **Check before installing an update** whether a dictation is running or drafts are unsent. On macOS the risk is low because the sidecar survives; on Windows it matters, since `installUpdate` stops the sidecar: `desktop/updates.mjs`.

## What to discard

- Multi-tenant machinery: tenant tokens, ACLs between scopes, principal links (`src/tenants/`, `src/acl/`). Exegol is one person's machine.
- Full native computer use. Well built, but a project of its own; if agents ever need to work outside the browser, the reference is `desktop/desk/`.

## Status

Items 1 to 3 shipped together, since they touch the same code (messaging between sessions); what was built and where is in `docs/TASK_COMPLETED/2611.md` (2026-11-30). Next proposed: item 4 in its own PR; item 6 starts with a design doc.

Exegol now has three limits on agents talking without the person: `MESSAGE_DEPTH_CAP` (agent messages that wake sessions in a row), `INBOX_TURN_LIMIT` (agent messages in a row in one thread) and `NOTICE_AGENT_TURNS` (colab notices). They count different things and stay separate for now. A generic request table in `callExegolTool`, so every writing tool answers a retry with its first result, is a possible follow-up; not built.
