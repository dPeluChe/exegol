# Generative UI (T240): pilot

December 2026. Status: pilot built and tried once; redesigned after that try. Kinds: checklist, form and table.

## What was built

An agent calls the Exegol MCP tool `ui_show` with a `kind`, a `title` and a JSON `spec`
(validated in shared, `types/gen-ui.ts`: 50 items or 20 fields at most, lengths capped, ids of
letters, digits and `_ . -`). Exegol shows it in a small always-on-top floating window per
project (floating type `ui`, `main/gen-ui/window.ts`, `renderer/FloatingGenUi.tsx`), titled with
the project, with one tab per session that asked (its name) and Show session, which brings that
session's pane up in the main window. Agents of one project share the window and never stack
windows; other projects get their own. Only the shown tab mounts; the others keep their drafts, so a half-filled form survives a
tab switch. Everything the agent sent is rendered as plain text: no HTML, no Markdown, no links.

The person checks items (with a note each) or fills the fields, then Send, or Dismiss with an
optional reason (Esc dismisses; closing the window counts as closed). Main checks the answer
against the spec (`checkGenUiAnswer`: only offered ids, required fields, types) and turns it into
words plus JSON (`genUiOutcome`). The agent receives both.

One UI per session: a new `ui_show` replaces only that session's tab (the old one ends as
`replaced`). Answering or dismissing closes the tab, and the window goes with its last tab;
closing the window closes every tab in it. The window answers only for its project's UIs (sender
checked per IPC call), and its ids (`genui-<project>`) are reserved to main: the renderer's
`floating:open` and `floating:close` refuse them and the `ui` type. State is in memory
(`main/gen-ui/state.ts`); the session's token revoke closes its tab.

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
as the person's answer to that UI. The message is words only and capped at 8,000 characters, under
the 12,000 a message holds, with "[cut]" and a pointer to `ui_wait`, which returns the full answer
and its JSON for an hour (10 per session). If the message cannot be queued, the tab stays open and
says so, so the person can send again. `ui_wait` on an open `wait: false` UI is refused.

The "needs you" item never replaces another of that session's alerts (an approval, a browser
request), and on load the main window drops items left from a UI that is no longer open.

Logs: kind, item count, wait and the outcome status. Never the title, items or answers.

## After the first live try (2026-12-08)

Antonio tried it on macOS: the window could not be moved, the generic floating title bar put
"EXEGOL" under the traffic lights, the window was mostly empty, and it needed more design.

- The `ui` window skips the generic title bar and draws its own header
  (`components/gen-ui/GenUiHeader.tsx`): the whole header is the drag region (buttons and tabs
  opt out), 76 px kept clear for the traffic lights on macOS, a 3 px band in the project's color,
  its avatar (`ProjectAvatar`) and name in larger text, then "from" and a pill per session that
  asked, with a count when there are several.
- Placement (`main/gen-ui/bounds.ts`, `genUiBounds`, pure and tested): centered on the display
  that holds Exegol's main window. Once the person drags it, that spot is kept per project while
  the app runs (a move that does not match the bounds main last set is the person's). The page
  measures its content with a `ResizeObserver` and sends `genui:fit`; main clamps the height to
  220-720 px and the display's work area, keeping a placed window inside it.
- Checklist rows are cards with hover and an accent checkbox; the note is an icon that opens a
  box under the row; the footer counts "N of M selected". Forms put labels above fields, mark
  required ones, and keep Send off with a hint while one is empty (errors show after a try).
  Cmd+Enter (Ctrl+Enter off macOS) sends, Esc dismisses.
- Kind `table`: `{ columns: [{ id, label, type?: text | number }], rows: [{ id, cells }],
  select?: none | one | many }`, 12 columns, 200 rows, 500 characters a cell, cells only for
  known columns. A sticky header, radio or checkbox per row, a note per row. The answer is the
  selected row ids and notes, each row named by its first cell in the words the agent reads.

## Next

- Diagram; HTML only in a sandbox (no network, CSP, own partition), like the Files
  preview.
- Keep shown UIs in the session's history, if the pilot says it is worth it.
- A Company placement once its style is decided.
