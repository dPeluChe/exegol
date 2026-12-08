# Generative UI (T240): pilot

December 2026. Status: pilot built, waiting for Antonio to try it. Kinds: checklist and form.

## What was built

An agent calls the Exegol MCP tool `ui_show` with a `kind`, a `title` and a JSON `spec`
(validated in shared, `types/gen-ui.ts`: 50 items or 20 fields at most, lengths capped). Exegol
opens a small always-on-top floating window (floating type `ui`, `main/gen-ui/window.ts`,
`renderer/FloatingGenUi.tsx`) that names the project and the session and has Show session, which
brings the session's pane up in the main window. Everything the agent sent is rendered as plain
text: no HTML, no Markdown, no links.

The person checks items (with a note each) or fills the fields, then Send, or Dismiss with an
optional reason (Esc dismisses; closing the window counts as closed). Main checks the answer
against the spec (`checkGenUiAnswer`: only offered ids, required fields, types) and turns it into
words plus JSON (`genUiOutcome`). The agent receives both.

One UI per session: a new `ui_show` replaces the open one (the old one ends as `replaced`) and the
window refreshes in place. The window answers only for the session main opened it for (sender
checked per IPC call); the renderer cannot open a `ui` window. State is in memory
(`main/gen-ui/state.ts`); the session's token revoke closes its window.

Placement: a floating window, because Antonio works in terminal panes. Company stays for later,
once its visual style is settled.

## Waiting

The MCP shim gives every call 30 s before it calls it lost. A single call held for ten minutes
would fail in the client, so `wait: true` follows `browser_wait_for_user`: `ui_show` returns within
25 s, with the answer or `status: waiting` and an id, and the agent calls `ui_wait` with that id
until the UI ends, ten minutes at most (`timed_out` closes the window). An answer that lands
between two polls is kept for the next one. While it waits, the session carries a "needs you"
attention item (the orange icon), cleared when the UI ends.

`wait: false` returns `status: shown` at once; the answer reaches the session later as a system
message (the agent message route, so it waits for the prompt and never lands on a draft), labelled
as the person's answer to that UI.

Logs: kind, item count, wait and the outcome status. Never the title, items or answers.

## Next, after the pilot

- Table, then diagram; HTML only in a sandbox (no network, CSP, own partition), like the Files
  preview.
- Keep shown UIs in the session's history, if the pilot says it is worth it.
- A Company placement once its style is decided.
