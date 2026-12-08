# Review per hunk (T239): analysis

December 2026. Status: parked (Antonio, 2026-12-07: he reviews in the PR or the deploy). Nothing built.

## The constraint

The CLIs write files themselves. Exegol sees an edit either before it happens, only where the
CLI calls out to something Exegol runs, or after, in the working tree.

## Before the write: only Claude Code

Claude Code runs a `PreToolUse` hook before every tool call. Exegol already uses one: the claim
guard (`mcp/exegol-claim-guard-bin.ts`, matcher `^(Edit|Write|MultiEdit|NotebookEdit)$`, set in
the per-session settings file by `spawn-env.ts`), which asks the app over the MCP socket and
refuses a write to a path another agent holds. A review gate is the same path with a person
answering instead of a rule.

What the hook gets and can answer (Claude Code hooks reference, checked 2026-12-07 through a
summary; to re-read before building):

- Input: `Write` has `file_path` and `content`; `Edit` has `file_path`, `old_string`,
  `new_string`, `replace_all`. `MultiEdit` and `NotebookEdit` input is not documented there.
- Answer: `hookSpecificOutput.permissionDecision` `allow`, `deny` (its reason reaches Claude) or
  `ask`; exit 2 also blocks with stderr as the reason.
- `updatedInput` replaces the tool input with `allow` or `ask`: accepting some hunks of a
  `Write` means returning the content with the rejected hunks put back.
- Timeout per hook, default 600 s for command hooks; on timeout the call goes through unless the
  hook says otherwise.
- Not documented: whether the TUI stays usable and Esc cancels while a PreToolUse hook waits.
  Must be tried live before promising anything.

Flow: a session with Review edits on gets a second PreToolUse entry. The gate sends the
proposed change to main; main computes hunks against the file on disk (an `Edit` is one hunk in
its context, a `Write` is a full diff) and shows a review card on that session's pane. The
person accepts all, rejects all with a reason, or picks hunks (and can comment on each). The
answer goes back as allow, deny with the comments as the reason, or allow with `updatedInput`.
Like the claim guard it fails open: no app, no socket or the person away past the timeout lets
the edit through, and the pane says so.

## Before the write, other CLIs

- Codex: Exegol writes global `SessionStart` and `Stop` hooks only. Whether Codex runs a
  pre-tool hook around `apply_patch` is not verified (UNKNOWN). Its own approval mode asks in its
  TUI, which Exegol can show but not answer per hunk.
- Gemini, OpenCode, the rest: no hold Exegol can use today. After the fact only.

## After the write: every CLI

The branch chip's last-turn diff (`TurnDiffPanel`, `agents/turn-snapshots.ts`, Undo of the whole
turn) is already per session and per turn. Add:

- Revert one hunk: reverse-apply it to the working tree, refused when the file changed since the
  turn ended (the person or another agent edited it).
- A comment per hunk; Send puts them in one message to the session through `queueFollowUp`,
  each with its file and line, so the agent fixes them in its next turn.

## Proposal

1. After the fact, every CLI (S-M): per-hunk revert and comments in the turn diff panel, keys
   j/k between hunks, r revert, c comment, Enter send.
2. Before the write, Claude Code only, opt-in per session (M-L): the review gate above, on a
   toolbar toggle, off by default. First a live spike: does the TUI freeze, does Esc cancel,
   what `MultiEdit` sends.

## Questions for Antonio

1. Start with 1 only, or both?
2. For 2: review every edit of a session with the toggle on, or only some files (outside the
   worktree, config files, a pattern list)?
3. Where the card shows: over the session's pane, or in the branch chip's drop panel as now?
