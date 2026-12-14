# LobeHub compared with Exegol (2026-12)

[LobeHub](https://lobehub.com) ([lobehub/lobehub](https://github.com/lobehub/lobehub), formerly LobeChat, 86k stars), read from its site and docs on 2026-12-14; the code was not read. Licence: LobeHub Community License, Apache 2.0 plus a commercial licence for derivative works: ideas only, never code.

LobeHub is a cloud chat workspace (web, desktop, mobile) that grew into "Super-Agents on your team": agents live in Slack, Discord or Telegram, pick up requests, hand coding to Claude Code or Codex on a connected computer and bring back work to accept. Paid plans run $20 to $200 a month on its own credits. Exegol is a local desktop where the person drives the CLIs directly; the overlap is the coding hand-off, not the chat product.

## How it reaches coding CLIs

- **Execution devices**: the desktop app registers its computer, `lh connect` adds another one, a browser tab can pair with fewer tools. The chat can run on one machine and the agent on another.
- **Connect External Agents**: scans a device for 13 coding CLIs (Claude Code, Codex, Amp, Cursor, Droid, Devin, Grok Build, OpenCode and others) plus two personal agent platforms, and makes each one a LobeHub agent. The person chats in LobeHub; the CLI's tool calls, diffs and questions show there "where the integration supports them". No terminal: resume depends on each CLI, and the docs warn that a native feature may be missing.
- A plain terminal panel exists beside the chat, but the agent does not run in it.

Exegol leads on the session itself: real terminals, sidecar that outlives the app, worktrees, hooks, the Company view. LobeHub leads on reaching an agent from anywhere.

## Where each one leads

| Topic | Leads | Why |
|---|---|---|
| Live view of each session | Exegol | Real PTY per session, Company desks, Watching; LobeHub shows a chat rendering of what the CLI reports |
| Sessions across restarts and crashes | Exegol | Detached sidecar, ring buffers, auto-resume |
| Worktrees, oplog, claims between agents | Exegol | No equivalent described |
| Agent browser | Even | Both drive a visible browser the person can take over; Exegol adds host allowlist, request guard and permission bars |
| Work from outside the machine | LobeHub | Web and mobile drive a connected computer; team chat channels (Slack, Discord, Telegram, WeChat...) |
| Tasks as tickets | LobeHub | Backlog, Running, Scheduled, Pending review, Completed, with a comment thread that resumes the agent; Exegol has the inbox and the task queue, not one ticket per run |
| Acceptance with evidence | LobeHub | Criteria per task, the agent runs the real app and attaches screenshots, recordings and logs per check; send back one check, keep the rest |
| PR merge closes the task | LobeHub | GitHub App: merge accepts the delivery, failing CI and review feedback wake the agent that opened the PR |
| Trusted review feedback only | LobeHub | Only owners, members, collaborators (and Codex's review bot) wake an agent; at most 3 CI wakes per PR; drafts never wake |
| Memory and "self-evolving" | LobeHub | Reviewable memories with weight; Labs feature turns each correction into a lesson and tracks how often the agent follows it |
| Multi-agent groups | Even | Sequential, parallel, iterative and debate with an orchestrator, for chat agents; Exegol has pipelines and colabs for CLI sessions |

Not worth copying: the credit billing, the 40 model providers (Exegol uses each CLI's own), cloud sandboxes (T229 holds that question), the marketplace.

## Ideas for Exegol

1. **PR watch trusts any commenter** (security). `integrations/github/pr-watch-reactions.ts` `buildReviewMessage` sends every new review and comment, from any GitHub user except the person's own login, into the session with "address what applies", without an untrusted marker. On a public repo (Exegol's own) a stranger's comment becomes an instruction to an agent with write access. LobeHub's rule fits: read `authorAssociation` (OWNER, MEMBER, COLLABORATOR) from the same `gh pr view` call, drop the rest, and wrap bodies as untrusted data like the inbox does.
2. **Acceptance per task**. A pipeline step or a PR could carry criteria the agent checks against the running app with the agent browser (`browser_screenshot`, Views), one report per check, accepted or sent back one by one. Fits T88's evaluator gate and T228's Views.
3. **Merge closes the loop**. When a watched PR merges, close the inbox thread or task that started it and say so in the thread. Today PR watch only stops.
4. **Corrections as lessons**. Notes already keep decisions; a note kind for "the person corrected this" that the session line lists first, with a count of how often it was broken, is a small step toward LobeHub's lesson list.
5. **Remote reach** stays a question: the inbox capture link and the Commander are the closest pieces; a phone or chat channel into the Commander is T230's ground.

## What came of it

| Item | State |
|---|---|
| PR watch: only trusted authors, bodies as untrusted data | Not on the board |
| Acceptance per task with evidence | Not on the board |
| Merge closes the thread | Not on the board |
| Corrections as lessons | Not on the board |
