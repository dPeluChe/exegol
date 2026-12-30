# What agents spend their tokens on (2026-12-18)

> Measured on 14 days of Claude Code transcripts (one Mac, about 47,000 model calls) and Exegol's
> own tables, read-only. Costs are API list prices, to compare changes, not what a plan bills.
> Savings are estimates or ceilings, per 14 days. Review rounds are not to be limited (Antonio).

## Where it goes

| Started by | Turns | Cost | Steps per turn |
|---|---|---|---|
| The person | 1,278 | $1,718 | 13.6 |
| A background task notice (Claude Code's own) | 1,496 | $730 | 6.3 |
| Another agent's message | 1,307 | $620 | 6.1 |
| Subagents | | $875 | |

- Total $3,956. Reading the context again on each step is half of what main sessions cost: the size of the session and the number of steps matter, the length of a message hardly does. A step in a turn started by a message costs about $0.08.
- **Fixed context is the lever.** Each 10,000 tokens every session carries cost about $110: $70 in reads and $42 written again at 243 compactions, 221 returns after the cache expired and 63 starts.
- The first call after a compaction carries 100 to 125k tokens (median), not the ~28k Claude Code reports: instructions, tool lists and skills load again. That is why compacting earlier barely pays: replayed at 200k it nets about $11, at 250k about $156, and loses detail.
- Coming back after the cache expired (over an hour) cost about $290. Only $14 came from gaps under an hour, so Exegol's suspends and CLI restarts add next to nothing.
- Messages: 87% of those sent were followed by one back within an hour, 165 s at the median.

## Changes, by savings against effort

| Change | Saves | State |
|---|---|---|
| Usage priced Opus 5.5 at Opus 4 rates and never read subagents | nothing, but nothing could be measured | done 2026-12-18 |
| `CLAUDE.md` from 120 KB to an index; detail in `docs/ARCHITECTURE/` | ~$40 in this repo | done 2026-12-18 |
| Messages to Claude Code pasted whole up to 5,000 characters (2,500 before) | ~$14 | done 2026-12-18 |
| `agent_send` loaded up front (`anthropic/alwaysLoad`) | ~$15 | done 2026-12-18 |
| Tool prompts: concrete requests, reviews by diff, limits the schema did not say | a step less per message would be ~$100 | done 2026-12-18, measure |
| MCP servers chosen per project (exists, no project uses it) | ~$50 | T258 |
| Waiting messages delivered together (410 waited behind another agent's turn) | up to $29 | T258 |
| Messages that do not wake (356 of 886 with no reply expected led to no work) | up to $32 | T258 |
| Context size and idle time per session in `agents_list` | not estimated | T258 |

Discarded: compacting earlier (above), and keeping the cache alive with a small turn every 55 minutes (nets $60 to $135, but adds turns nobody asked for to idle sessions).

## Exegol's tools in use (21 days)

2,916 `agent_send`, 936 `session_read`, 710 `messages_check`, 138 `agents_list`. What failed most:

- `browser_screenshot`: 28 of 224, 11 of them with no answer in 30 s (T259)
- `inbox_close`: 16 of 43, 10 for a resolution over 200 characters, a limit the schema did not state
- `agent_send`: 25 of 2,916, 6 sent with `to` instead of `target` by sessions that had not loaded its schema

## How to compare

Two weeks after the change, with the same prices: steps and cost per turn a message starts, context of
the first call of a session and after a compaction, cost per merged PR, and useful findings per review
round, to confirm reviews did not get worse.
