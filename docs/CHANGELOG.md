# Changelog

All notable changes to Exegol are documented here. This file is meant to be
release-oriented (what a user cares about per version), not a commit log.
For day-to-day development history, see `git log`.

The format loosely follows [Keep a Changelog](https://keepachangelog.com/),
and the project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Security

- Electron 41.10.7 (from 41.0.2) and patched versions of the libraries that download updates, read YAML, draw Markdown and diagrams, and build the installers: the dependency audit goes from 200 advisories to 71, with none critical
- What the window and the agents send is checked with zod 4 (from 3.25), which fixes an advisory about memory exhaustion while checking long lists

### Changed

- PRs and issues are asked for less: every 2 minutes for the project on screen and every 10 for the others (was 2 for all). A click on a project's PR or issue count, or Refresh in the GitHub menu, updates it at once, and both say when it was last checked
- Sessions with long output slow the app less: their text is saved to disk every 5 to 60 s, by its length, instead of always every 5 s, a fifth of the writing with 15 busy sessions. A session that ends, and every session when you quit, is still saved whole
- Messages between agents cost the receiver less: up to 5,000 characters arrive whole in Claude Code (2,500 before, then a pointer to fetch), `agent_send` is ready without a tool search, and its description asks for concrete requests and reviews by diff
- Idle sessions are suspended after 12 hours by default (was 7 days), set in hours in Settings > General (Off, 6 h, 12 h, 1 to 14 days); a value chosen before carries over
- The window opens reading a third less code: the Markdown formatter of chats, inbox and notes loads a moment later
- A session gets only the API keys its CLI can use, not every key saved: Claude Code the Anthropic one, Codex the OpenAI one, Gemini and Antigravity the Google one; Aider, Goose, OpenCode, Kilo Code, Crush, Droid and CLIs you added still get all, and the CLIs that use their own account get none

### Added

- Simulator pane (macOS with Xcode): see and drive an iOS Simulator inside Exegol. Pick a device, boot it, and the pane shows its screen live; click to tap, drag to swipe, and type while the pane has the focus. The toolbar has Home, copy or save a screenshot, Open in Simulator.app, and boot or shut down. Open it from the launcher's Simulator button (key S), right-click a pane > Split with Simulator, or the Command Palette; the pane reopens on the same device after a restart. It needs AXe, a free open-source tool: install it with `brew install cameroncooke/axe/axe` (the pane shows the command to copy when it is missing, and never installs it for you)
- Right-click on a URL, in any terminal or chat, to pick where it goes: Open in Exegol Browser, Open in Default Browser or Copy URL
- Settings > Terminal > Links: what a click on a URL in a terminal does. Exegol's browser as until now, the default browser, or ask each time with that same menu; Cmd+click goes to the other browser
- The Projects view filters by live agents, waiting on you, suspended sessions or group, and sorts by last active or name; it combines with the search, starts in the order the sidebar shows, and after a search or filter Enter opens the first project shown. Esc in its filter menu, or any menu like it, closes only the menu
- The CLI updates notice has a checkbox per CLI (all on): Update and restart updates and restarts only the checked ones, and a CLI left unchecked stays unchecked until it has a newer version
- Images in a file preview zoom and pan: trackpad pinch, Ctrl or Cmd + wheel, double click, corner buttons or + - 0; drag or scroll to move around
- An alert when a session, or a project's sessions together, holds more than half of the machine's cores for 5 minutes, naming the program (Settings > General > Sessions: Off, 25%, 50%, 75%). Shorter spikes never alert and nothing is stopped
- Sidebar Projects filter beside the order button: all, with live sessions, with suspended sessions, waiting on you, nothing open; remembered across launches
- Sidebar project rows: suspended sessions show a yellow pause icon, working and background sessions share one activity icon, every icon has a tooltip (the waiting-on-you and interruption icons had none), and a count of 1 shows the icon alone
- An alert when one session's terminal uses too much memory (8 GB by default, Settings > General > Sessions): a desktop notification and an attention item name the session and the program, before macOS runs out of memory

### Fixed

- A long URL that wraps in a terminal opens whole: only its first row was the link
- A right-click, or Ctrl+click on macOS, on a terminal link no longer opens it
- Esc that closes a menu no longer reaches the terminal behind it, where it interrupted the agent's turn
- Undoing a past operation, or restoring a snapshot, while another git command holds the repository changes nothing, instead of adding a commit that the files on disk do not match
- Pausing or cancelling a pipeline whose agent does not stop says so and keeps the run as running, instead of showing it paused or cancelled with the agent still working; and the exit of an agent you stopped never starts the next step
- Quitting asks first when Exegol cannot check for open agent sessions, instead of quitting as if there were none
- Settings are never replaced by the defaults after a failed read: if the database does not answer, the change is refused, and settings that cannot be read keep a copy before anything is written
- Exegol's entries in `~/.codex/config.toml` and the MCP files of each CLI are written whole or not at all: a crash or a full disk in the middle leaves the file as it was
- The Command Palette says when the projects could not be loaded, instead of finding none
- The file tree says 2 KB where it said 1.5K, and a pipeline step over an hour says 1h 5m instead of 65m 0s
- A failed read of the running processes no longer leaves their command lines in the log
- A Dashboard card that sizes its session uses its whole width after A- or A+: at some sizes the text wrapped one column early until the next change
- History, the parallel run comparator and Scoring show the tokens and cost of each session: they always said 0. A resumed session shows in each run only what that run spent, a model with no known price says unpriced instead of $0.00, and tokens count the cache, as the Usage page does
- The log no longer reports `[Stall]` lines while the machine sleeps
- Resuming a session whose conversation Claude Code already deleted (after 30 days unused, by default) starts an empty one in the same pane and says why, instead of failing every time. Doctor shows how long yours are kept
- Tasks board: archiving never overwrites a `docs/tasks_completed.md` it could not read whole, Create TODO.md opens an existing `docs/TODO.md` instead of replacing it with the template, and both show an error instead of failing silently
- An agent's browser screenshot of a pane that draws no frame (hidden tab, background project) now answers within 25 s with a hint to use a snapshot or show the pane, and retries once on a transient capture error, instead of timing out at 30 s
- Company chat: pasting an image that cannot be saved shows an error instead of doing nothing
- An image pasted into a terminal is saved where only you can read it, and removed after a week: those files were never cleaned
- Git actions in a pane check that their folder belongs to an open project, as file actions did
- An agent's call to Exegol always counts as the session its token names. When a CLI passes the token of another session in the same folder, the call is refused and says what to do, instead of guessing who is calling
- Installing a skill copies only the files of its repository, and one with links inside, more than 1,000 files or more than 25 MB is refused with the reason
- Importing skills from your other CLIs copies only those the import list shows
- Reading a CLI's version runs its binary directly instead of through a shell, so an unusual folder name on PATH is never interpreted
- The daily cleanup runs every day (it skipped some), and removes the config files Exegol writes for each session once it ended over a day ago: they were kept forever, and the MCP one holds the session's token
- Resuming a session shows its name in Exegol and in its CLI everywhere: the launcher's chips, Continue last (all CLIs), "Resume a session by name" and Recent sessions. Claude's own titles were missed in most sessions and the first message shown instead
- Continue last in Claude Code opens exactly the session it names, never one a live agent is running
- Automatic Claude runs (`claude -p`, the SDK) no longer fill the resume list or count as the last session to continue
- The Usage page priced Claude Opus 5.5 at Opus 4 rates (about 5 times its API price), Sonnet 5.5 too high and Fable at nothing, and left out what subagents spend. Prices follow Anthropic's current table, stored usage is repriced, and subagents of the last 30 days are added on the first import after updating. Monthly limits and budgets read the corrected figures
- The sidebar pause count and Suspended filter leave out shells kept suspended by auto-resume, and refresh at once after an auto-resume, a close or archive, or a resume from the launcher (they waited up to 2 minutes)
- Sidebar Projects filter: "With live agents" and "No agents" leave plain terminal panes out; the suspended count uses a circled pause icon, readable at row size
- The sidebar pause count no longer counts an old row of a session that was resumed since (a working session showed as suspended); counts sit left of their icon
- The sidebar pause icon now shows suspended sessions of every project; before, a suspended (stopped) session never reached the project row

- A Codex session's Exegol token no longer shows in the process list: it travels in the session's environment instead of its command line
- The Activity panel and the per-session memory alert read real memory on macOS (the footprint Activity Monitor shows): the agents figure summed resident size, which counts shared pages in every process and read about twice the real use
- No more "High terminal memory usage" / "Terminal memory limit reached" warnings: terminal buffers at their cap are the normal eviction at work
- Switching the agent in an ended pane, or starting a new session there, keeps the session's name: other agents keep reaching it by the name they know, only the CLI changes (the launch form shows it, and you can still change it)
- After a reboot your sessions come back again: the terminal host gets up to 20 s to start (it took 6.6 s on a cold boot, past the old 5 s, and Exegol ran without it), and sessions lost with a host that is gone are offered to auto-resume even when the new one did not come up
- Quitting Exegol while it ran without its terminal host no longer logs crashes: sessions it stops on the way out leave their rows for the next launch
- Terminals survive a single stray SIGTERM to the session host: macOS's Force Quit panel sent one and ended every session at once. It is logged; a second within 10 s still stops it
- Sessions lost with the terminal host come back on the next launch too: quitting Exegol before auto-resume finished no longer leaves the rest for you to resume by hand
- A CLI quit with Ctrl+C (exit 130) ends as stopped, not failed, and sends no failure notice
- A Claude session at its prompt no longer reads as working when its screen redraws or a background subagent prints: messages to it are delivered at once instead of waiting for its next turn
- Text from outside reaches agents marked the same way everywhere: a thread sent to a session carries its title inside the data block, the browser hand-back carries the page address as data, and the inbox tools give titles, links and closing lines written by others as untrusted fields
- Watch PR only passes on review feedback from people with a role on the repo (owner, member, collaborator), and marks it, like titles, check names and the failed CI log in GitHub tasks, as data rather than instructions: on a public repo anyone could comment on a watched PR
- The inbox list, Done since you left and scheduled runs read their rows through indexes instead of scanning, and the database keeps a larger cache and refreshes its query statistics daily and on quit
- Faster with big changes and searches: the structured diff (parallel run comparisons) shows a file over 1 MB as too large instead of walking every line, file search reuses its read buffer per thread
- Many terminals printing at once no longer freeze the app for a moment every 5 seconds: their scrollback is saved one terminal at a time
- Quitting no longer leaves background checks running against a closed database, and an MCP server that fails to start up properly is stopped instead of left running
- Usage import: the background import every 30 minutes reads only what was added to each Claude Code, Codex and Aider log since the last one, instead of every active transcript from the start (some reach hundreds of MB), and no longer keeps every parsed record of the last 30 days in memory
- A terminal running a long job (a dev server) no longer makes Exegol read the process list every 3 seconds for as long as it runs, and the first launch no longer stalls up to 5 seconds when a CLI check arrives before the login shell's PATH is read
- Less redraw work on every session update: Company desks, tab bar tabs, Views cards and the always-mounted command palette no longer re-render for status changes that do not concern them, terminals in hidden tabs no longer refit until shown, and tabs without a browser pane no longer watch their layout for one
- Command Palette: the arrow keys keep the selection in a long list: scrolling the highlighted row into view under a still mouse pointer moved the selection back to the row under it, so only a click worked. The pointer selects again once it really moves
- macOS: the terminal host no longer keeps an open handle for every session that ended (node-pty's exit watcher), and its log warns when the system's terminals near their limit (80% and 95%), before new ones fail. Terminal host 1.7.4, compatible: it loads on the first launch with no live terminals, or with Restart terminals
- Less work on the app's main thread: agent hook events, saved terminal history and the disk numbers in Resources are read without blocking it, a slow metrics read no longer overlaps the next one, the updater library loads only in installed builds, and startup no longer rewrites the browser cookie settings every time
- Resizing or closing a terminal whose session already ended no longer leaves the app waiting 10 seconds for an answer, which could raise a false "terminals not responding" warning. Terminal host 1.7.5, compatible
- Sessions that print a lot in small pieces no longer slow the app down as their output piles up, and an attention notice reads only the end of the output

## [0.6.1] — 2026-12-11 — Terminals stop using up ptys, sessions restart onto updated CLIs, suspended sessions say why

### Added

- Edit project > Worktrees: a dependency folder ending in `/` (`node_modules/`, `apps/web/.venv/`) in "Copy into new worktrees" is cloned whole into each new worktree with copy-on-write, so a session starts with its dependencies and no extra disk (APFS, Btrfs, XFS; skipped elsewhere)
- Launch agent from a terminal pane: the launcher's form opens over the terminal, in the folder the terminal is in, and the agent starts in the same pane connected to Exegol (MCP, hooks, its own name); the terminal closes. A CLI typed in a terminal shows Not connected, and once it exits to the prompt, Relaunch connected starts it again from the launcher continuing its conversation
- `[Stall]` lines also name IPC handlers by channel and the startup phases, and watch from the moment the app is ready; creating `~/.exegol/profile-startup` saves one CPU profile of the main process's first 15 s to `logs/startup.cpuprofile`
- The log names the code that ran when Exegol's main process stopped answering for 100 ms or more (a check every 50 ms that came that late, or tracked code that ran that long), apart from the tasks only waiting then: `[Stall] main blocked Xms | ran: ... | waiting: ...`
- Generative UI: an agent can show you a table (`ui_show` kind `table`): rows to compare, with none, one or many to pick and a note per row.
- Sidebar projects: a faint green activity icon counts sessions at their prompt whose terminal still runs something of theirs (a dev server, a build, a background command); hovering lists each one with its program names.
- Generative UI pilot: an agent can show you a checklist or a form (`ui_show`) in a small window over Exegol, one per project with a tab per session that asked; you check, fill, add notes or dismiss, and the answer goes back to it in words and as JSON. With `wait` it stops until you answer and the session shows as needing you.
- Updates can be checked against Exegol's release signing key before they download, once releases are signed. If a new version fails to start twice, Exegol offers to download the version you had and does not fetch the failed one again by itself.
- `EXEGOL_DATA_DIR` runs a second Exegol beside the installed one with its own database, terminals, sockets and logs, leaving the CLI configs to the installed app (`docs/GUIDES/SIDE_INSTANCE.md`).
- Render monitor (Command Palette > Start Render Monitor): every 30 s the log gets how long each part of the window took to render (sidebar, tab bar, status bar, each Dashboard view, each pane type), the pushes that reached it, long frames and terminal output. Region times need a test build.
- Settings > General > Sessions: "Restart onto an updated CLI after idle" (30 minutes by default, Off available). A session whose CLI has a newer version installed (Claude Code updates itself) restarts in the same conversation once it has been idle that long, a few at a time and without a toast, so sessions you have not opened are current when you come back. Only sessions that resume their own conversation qualify; one on screen, working, waiting on you, with a typed draft or a queued message, Watch PR, in a pipeline, or with a server or job in its terminal is left alone
- Branch chip menu: "Changes vs origin/main" shows everything the session's branch holds over its PR's base, else the repo's default branch (its commits since the fork point plus uncommitted edits to tracked files; new untracked files are not in it), dropped under the chip like the turn diff, with no turn needed; the Repo root explanation folds behind its row
- Terminal toolbar: the branch chip holds where the session works (a session in the repo's own checkout tints it amber with a warning icon, the menu says why) and what its last turn changed: a file count beside the branch opens the diff right under the chip, with Undo turn, also reachable from the menu; the separate Repo root and "N files changed" chips are gone
- Settings > Storage > Worktrees: "Clean the safe ones" lists the worktrees of closed sessions that are safe to remove (clean, only build output ignored, every commit on a remote) with their size, and what stays and why, before removing them; once a day a toast warns when those worktrees pass a size (5 GB by default, "Warn above" there, Off available)

### Changed

- After a restart, sessions come back more slowly while the machine is busy: they wait while the one-minute load is above 1.5 times the cores, 30 s at most per restart, so a reboot with many sessions no longer starts them on a saturated machine
- Less work in the background: a terminal scrolled or switched out of view stops receiving output after 1.5 s as intended (it stopped at once and paid a full repaint on return); terminal output goes only to the windows showing it, through one listener per window; Git, Oplog and branch polls of the Agents area pause under the Dashboard and the other sections; the stall watch ticks once a second while no Exegol window has the focus; a dictation that timed out no longer keeps the speech model loaded; the voice player releases the audio device when it finishes; focusing a pane re-renders only the two panes that changed
- The window an agent's checklist or form opens in now moves by its header, opens centered on the screen Exegol is on (where you drag it is kept for that project while Exegol runs), fits its height to what it holds, and says which project asks with its icon, color and name and which session in a pill. Checklist rows are cards with a note button, forms show required fields and keep Send off until they are filled, and Cmd+Enter (Ctrl+Enter off macOS) sends.
- Sidebar projects: open sessions show as a layout icon and a number with no badge, sessions in a turn as a green activity icon with their count, and a session waiting on you as an orange question icon instead of a dot. Hovering a count lists what it counts: the sessions working or open by name, and each PR or issue with its number and title.
- The pane's right-click menu groups the tabs a pane can move to under one Move to Tab entry, and has Restart Session for a live agent. The restart questions open over the pane being restarted, not in the middle of the window, and leave the other panes usable
- A session's toolbar shows its git and GitHub in one chip: the branch, uncommitted files and the branch's open PR with its CI state. Its menu holds Watch PR and opens the PR or the repo in a pane or your browser, where Watch PR, the branch and two repo links used to sit apart

### Fixed

- A suspended session says why under its pane, with the date: for inactivity, to restart (on a newer CLI or because you asked), by you, or left suspended by a terminal restart (idle 3+ days, or no pane to reopen in).
- OpenCode updates are detected again: 2.x is published only as GitHub releases, and Exegol still compared it with the npm package, which stopped at 1.x, so no update ever showed.
- Suspended sessions show in the sidebar (the pause count only ever counted live ones) and never as "Needs you"; their pane says when they were suspended and that Resume continues the conversation, and the chip no longer shows the stop's exit code
- A restart (to update a CLI, or Resume) that cannot start the session again says why on the session that stays ("Could not start again: …"), and the row that failed is archived instead of left behind
- macOS: terminals no longer use up the system's ptys. node-pty 1.1.0 kept two ptys open for every session it ever started, so after days of use (511 is the macOS limit) new terminals, restarts and updates failed with `posix_spawnp failed`. Patched (`patches/node-pty@1.1.0.patch`); run Restart terminals once after updating
- Browser panes present as the Chrome they run on: the user agent no longer carries `Electron/41` and the app name, which some sites (Kitsu) read as an old browser and refused
- A message that waits for a reply also gives the shell command to answer with (`exegol-agent send --reply-to <id> -- <sender id> -`, the reply on stdin), for a session whose CLI lost its Exegol tools: an Antigravity session resumed after a CLI update said for hours that it could not reply
- The CLI updates notice no longer comes back while its update runs: once the sessions of the other CLIs restarted, it asked again for the one still updating (Codex), and a second Update and restart opened another terminal running the same install. One update per CLI runs at a time, from the notice or any session's Update; asking again while its terminal is open says so
- "Launch agent" and "Relaunch connected" keep the terminal's name: once the terminal closes, the session that replaced it takes its name.
- A CLI typed in a terminal and exited before a restart now comes back at its shell prompt, so "Relaunch connected" shows instead of "Not connected".
- A session closing in a subfolder no longer deletes the Exegol MCP config of another live session there (a relaunched agy lost its MCP when the terminal it replaced closed).
- Antigravity sessions resume their own conversation again: agy now prints `agy --conversation=<id>`, which Exegol did not recognize
- Command Palette: the arrow keys walk the rows in the order shown and Enter runs the one highlighted; before, grouping by category could leave Enter on another command, and scrolling a row into view under a still pointer moved the selection back
- Idle restart and idle suspend no longer count Claude Code's caffeinate or Devin's and opencode's own helpers (in the exact form each CLI runs them) as work in the terminal.
- Idle restart and idle suspend no longer restart an agent session's idle clock when its pane comes on screen: the repaint and the terminal's replies counted as activity. An agent's clock is now its turns and the person's own input.
- Branch chip: a session that ended keeps its last turn's diff and Undo in its pane (the 50 most recently ended sessions), also on a detached HEAD; the branch diff says new files not yet added to git are not counted, and the chip reads as expanded while the branch diff it opened is shown.
- Idle restart and idle suspend skipped every Claude Code session as busy: Claude Code's own local port, the idle zsh forks shell plugins leave behind and Codex's own helpers counted as work in the terminal.
- Quitting with unsaved edits in a Files pane now asks first; before, only open agent sessions did, and the edits were lost.
- A closed session's worktree whose PR merged is removed within the half hour instead of a day later, also when its branch was deleted on GitHub; removing a worktree (session exit, Delete in the worktrees list) no longer holds the app while a large `node_modules` is deleted
- The design mode issue bubble in a browser pane always fits inside the pane (below the picked element, above it, or over it when the element is taller than the page) and can be dragged by its header
- An agent's `browser_open` wakes the project's browser pane already on that site when the project is not among the kept mounted ones, instead of opening another pane or a floating window, and a pane an agent opened stays its own (it can close it) after its project was unmounted and shown again
- The git pane's PR read keeps a failure for a minute like an answer, for up to 64 folders, instead of asking GitHub again on every poll; the hourly `[GitHub]` log line says which kinds of gh call made the count
- A turn's file changes (and the other diff views) name binary files such as images, which showed as empty rows
- Closing the last Views pane of a project stops its capture pass, instead of letting hidden windows keep loading pages. Moving the pane to another tab or switching projects does not stop it
- Exegol asks GitHub less: the GitHub menu reads each repo's PRs and issues in one call instead of two, a PR watched by several sessions is read once, and background polls slow down past 80% of your GitHub rate limit and pause past 95% until it resets. Your saved GitHub token still reaches only Exegol's own `gh` calls, never the agents
- Two agents reviewing each other's work no longer get stopped after 8 messages: the cap on agents waking each other with no word from you now counts only fast chains, more than 6 messages within 15 minutes. A slow review loop, where each side works between messages, goes on
- Two OpenCode sessions no longer share one identity toward Exegol: OpenCode 2 runs every session's MCP servers and settings from one background service, started with the first session's environment, so the second acted as the first and ignored its own model combination. Exegol now starts OpenCode 2 with its own server (`--standalone`; 1.x has no such service and refuses the flag). Gemini CLI removes any variable with TOKEN in its name before it starts MCP servers, so its sessions fell back to a file shared by the folder; the session's token now also travels under a name it keeps
- A cloned repo no longer runs its own commands unseen. The hooks in `.exegol/lifecycle.yaml` and `exegol.yaml` and the actions in `.exegol/actions.yaml` run only after you review and allow that exact list; a change to any of them asks again. The approval covers the text of those lines, not the scripts they call. Until then the hooks are skipped with a Review notice, and the launcher shows a Review chip in place of the actions. Hook log lines no longer carry the command text.
- Browser panes no longer pile up disk cache: each launch empties the HTTP and code caches of every project's browser (Chromium caps neither; one project had 437 MB). Logins, cookies and site data stay. Settings > General > Browser keeps the cache instead
- A GitHub token can be saved in Settings > API Keys, and every `gh` call Exegol makes uses it (the GitHub menu, issues, PR state, Watch PR, Send as issue); with none, `gh`'s own login as before. A token `gh` refuses is not saved. Agents' environments do not get it
- Switching a skill off in Prompts & Skills now keeps Exegol from adding it to the sessions the project starts, an always-on skill too, and the launcher no longer offers it (a CLI that finds skills in the folder by itself still sees it)
- A budget's hard stop now does what it says: while a project has used up a budget marked for it, its scheduled runs are skipped with that reason. A budget can be removed from its card (Remove while editing)
- A message to an agent waited until the person typed there after a numbered question Exegol saw on its screen had gone, when the session was already at its prompt: the question's hold now leaves with it. And a message to a Codex session no longer gets two extra Enter while Codex works on it: its hooks report no turn start, so the one its terminal reports is used
- The terminal host no longer leaves idle terminal history on disk: a session that ended, or a terminal host that stopped (a reboot, Restart Terminals), kept its saved buffer in `~/.exegol/ring-evicted` for good, 187 MB over a month on one machine. A session now takes its file with it, and a new terminal host removes what an ended one left. Terminal host 1.7.2, compatible: live terminals keep running and it loads on the first launch with none

## [0.6.0] — 2026-11-30 — Commander, colabs with inbox and notes, Company dashboard

### Removed
- Memory and Knowledge: notes replace them. The `memory_search`, `memory_list`, `memory_save` and `knowledge_get` tools, both Context sections and the memory and knowledge blocks added to a new session's prompt are gone; the `memories` table stays with its rows
- `Cmd+.` no longer stops the focused session: one stray key ended it with no warning. Stop Agent stays in the Command Palette

### Added
- Restart Terminals… is now in the Command Palette and the Help menu (the title bar's menu off macOS), not only in the banner shown when terminals stop answering. Before anything stops, it shows which terminal process runs (pid, version, uptime, the app it runs from, and whether it predates this build), which live sessions end (mid-turn, waiting, shells), the programs and dev servers in them that will not come back (names and ports), how many sessions resume by themselves and how many stay suspended. Useful after an update, to move your terminals to the new build.
- Agent messages and inbox posts are sent once: `agent_send`, `inbox_post` and `inbox_reply` take a `request_id`. A CLI that retries after a timeout with the same key and content gets the original back (`duplicate: true`) instead of a second message; the same key with different content is refused with a clear error. Without a key, the same message repeated within a minute is also sent once. `exegol-agent send` takes `--request-id`.
- Sessions can no longer wake each other forever: after 8 agent messages that woke sessions one after another with nothing from you, the next one waits in the receiving session's queue instead of being pasted. The sender is told why, you get a notice after a minute, and it goes through as soon as you type in that session's terminal or write in its chat; the sender can also withdraw it.
- A colab can tell sessions when a thread has news: a new switch in a colab's Settings, off by default. With it on, the session a thread is for (else the project's main session) gets one line saying how many threads have news and in which colab, and to review them when it has no active work. It arrives only while the session rests at its prompt and you have not written to it for 10 minutes, at most once every 5 minutes, and stops for a thread once agents have answered each other 6 times in a row, until a person writes.
- A session can read its own message history: `messages_list` gives the messages a session sent and received (who, when, length, delivery state, the first 200 characters) and one in full by its id, for when a summarized context no longer holds what was said, including what was written before a resume and with a session that has since closed. Read-only: nothing is marked read or consumed.
- `exegol-agent`, the Exegol tools from a shell: every session has `exegol-agent` on its PATH: `send <session> <message>` (with `--reply-to`, `--no-reply`, `--request-id`), `status <message-id>`, `call <tool> '<json>'` and `tools [<tool>]`, as that session and with its own token. For a CLI whose MCP client drops a call's arguments (Devin sessions sent over a thousand empty calls and had worked out the internal socket by hand). The instructions every session gets and the "no arguments arrived" answer name it.
- Views pane: a new pane (V in the launcher) shows every view of the project's running web app as a tree of captures on a canvas you pan and zoom. Routes come from the app's page files (Next.js, SvelteKit, Astro, Nuxt), its sitemap and the links of each page; each page is loaded by a hidden window on the project's browser session (so a login done in a browser pane counts), captured from the top down to 1,920 px at a 1920 x 1080 screen, and never clicked. A card says when a view redirected (a login), failed, is in the sitemap or is kept out by robots.txt; selecting one draws its links to other views (dashed when they open a new tab) and lists the sites it links out to, with Open live, Copy capture and Copy file path. Captures are disposable files under `~/.exegol/views`, deleted on a new pass, with the trash button and when Exegol quits.
- An inbox thread can be for one session: under a thread, Assigned to lists the open sessions of its project, by their Exegol name and the CLI's own session name. Pick one and the project's other sessions no longer count that thread as theirs at their start, while they can still read it. Agents address one with `to_session` in `inbox_post`, and `inbox_list` says which threads are for another session. When no open session has that name, the thread counts for the whole project again; renaming a session keeps its threads.
- Terminals from before your last macOS login are named: when macOS starts a new login session (a crash at wake, a logout that left the terminals running), the terminals Exegol kept alive lose the pasteboard, name resolution and the keychain: a copy from a CLI goes nowhere, `git push` cannot find the host, a CLI asks to log in again. Exegol now says so in a banner on start, with Restart terminals.
- Inbox: a thread closes once every project that wrote in it agreed. Any session's close is its project's agreement, with its line, and one that answers instead keeps it open. The thread shows who agreed and who it waits for (To confirm), with Confirm and Keep open; you can still close any thread yourself and Reopen a closed one, which shows its date
- Terminal pane menu: Send Interrupt (Ctrl+C) for any terminal, and Restart Terminal for a plain one: a new shell takes the pane in the same folder and the old one stops
- Agents: `colabs_list` shows a session its colabs with each member as main dev or user dev; `inbox_post` takes the only colab or another member's name, and answers where the thread landed, who finds it and similar open threads; `inbox_list` filters by `colab`; `agents_list` by `project`
- Colabs: create a colab in the Dashboard Colabs tab, with a purpose and members (a project, or a repo inside a workspace). Members are a room of project cards (icon, a note, remove) with a searchable picker of projects by name. Each has a role: one Main dev, who makes the changes, and User devs, who use it and report; sessions are told theirs. The first project added is the main dev until you pick another
- Colabs: the Inbox menu has New colab, which opens the Colabs tab on a new one with that project as its first member. The Colabs tab explains how colabs work in five steps (Hide this, and How they work to bring it back)
- Colabs tab in the Dashboard, read like channels: on the left All threads, Personal and each colab with how many of its threads are pending. A colab shows its purpose and members in its header and its threads, pending or archived, as a feed of cards (whole title, who wrote last and how that message starts) that fills the width. A click opens the thread in a side panel that closes back to the feed; the colab's settings and New thread (for all of it, one member or one session there) open in the same panel. Under a thread: Reply, Close, One last turn, Assigned to (the one session it is for) and Send to (paste it into a session now, or a new tab). A Company room shows how many threads wait on it
- Monitor > Resources: Processes by session. Every live session with how many processes it runs and their memory, for this project or all of them; open one to see its CLI, the Exegol bridge, each of your MCP servers by name and the rest. It replaces the Active Agents table, whose memory counted only part of a session
- Edit project (right-click a project in the sidebar) has tabs: General, Browser, Worktrees and MCP. MCP lists your MCP servers from Claude Code's configuration, says which start a process in every session, and lets a project load only the ones you check; Exegol's own tools always load
- Commander chat: the names of live sessions and of projects in its replies and feed are links that open that session or project; Copy still copies the plain text
- Commander chat: typing `@` offers the names of projects and live sessions (arrows, Enter or Tab to pick, Esc to close), so a request names exactly which one
- Chat: a Copy button under each reply of a session (Company, the Commander and its floating chat) copies it as written
- Main session: a Main control in a session's toolbar marks it as the project's main one, or clears the mark so the first session opened is main again; the mark survives a resume or CLI restart, the Commander sees the same one, and Company desks and the Commander's fleet show a Main badge where a project has two or more sessions
- Commander: it sees which sessions write to each other, reads their messages as short previews with the length before asking for one in full (`session_messages`), and its feed says when one session wrote to or answered another
- Commander: replies it ended while you were not looking at its chat are counted on the Commander and Combined tabs and on the sidebar's Dashboard button, and the chat marks where they begin; they are read once its chat (the panel, its terminal view or the floating window) is in view
- Commander voice: music or video playing on the machine pauses while a reply is read aloud and resumes when the reading ends, as it does for a dictation (same setting, Settings > Dictation > Pause media)
- Commander: rate how a reply was read aloud. A thumb beside the speaker button marks it Good or Bad with an optional note on what it said wrong; Settings > Models > Voice lists the notes with the text as it was spoken and copies them as Markdown. Stored on this machine only.
- Commander voice: while a reply is being read, the feed waits. What changes meanwhile reaches the Commander as one message when the reading ends, so it answers once instead of once per change. Its brief asks for replies written to be heard
- Commander voice: a reply that arrives while another is being read waits its turn instead of cutting it off (up to 5 wait; Speak on a reply, Stop or a dictation still stop the reading and drop the ones waiting)
- Dashboard: a Combined tab to try beside Commander and Company. It is Company with the Commander's chat as a third column next to the selected session, so you talk to it and to a session without changing view. On a narrow window the two chats share one column behind a Commander | Session switch. Commander and Company stay as they were.
- Commander voice: the audio of each reply is made as soon as the Commander finishes it, so Speak plays at once, and a reply already read plays again without waiting. Kept in memory only, the newest ones (about 8 minutes of speech).
- Commander tab: its chat sits beside a Fleet panel with the sessions that need you, are stuck, unread or working, each one click from its layout. The floating chat has the Voice toggle and shows the Commander's calls. On a wide window the panel takes up to half the width, in two or three columns.
- Commander voice: its replies read aloud on your machine (Kokoro, downloaded once in Settings > Models > Voice, about 130 MB; nothing leaves the machine). Voice toggle in its tab for every new reply, a Speak button on each reply, voices in Spanish and English and a speed. Speech stops when you start a dictation.
- Commander: it continues a session that stopped on an API or network error (up to 3 times an hour per session, never for a login or account problem), it leaves alone the sessions you are writing to yourself and reports on the rest, and it asks you how to go on when a session has waited 15 minutes at its prompt with no reply.
- Commander calls you: a chime, a desktop notice and a toast with its line when something cannot wait, at most once a minute; one click opens its chat. With notifications off in Settings only the toast shows.
- Commander: Float opens its chat in a small always-on-top window, so you can talk to it while working elsewhere.
- Commander history: everything the Commander changes (messages to sessions, threads, notes, suspends, restarts, projects added, and what was refused) is kept for good and shown under History in its tab; it reads the same history when a new conversation starts.
- Commander feed: Exegol tells the Commander when a session ends its turn, waits on you, closes, is suspended, restarted or resumed, or gets stuck, and when a thread arrives, so it reports without being asked (at most every 3 minutes and 10 times an hour; Feed on/off beside its chat). It can also restart a session onto a newer installed CLI.
- Commander (Dashboard > Commander): one conversation about every other session. It reports what needs you, hands your requests to the right session, answers a session only as you allow, and never a tool permission. Start it on the CLI and model you pick.
- Inbox capture: `exegol inbox add <text or url>` and `exegol://capture` links open a dialog in Exegol to pick the place (Personal by default) and add a line; nothing is saved until you confirm.
- Inbox: Forward a thread to another project, colab or Personal (the origin is kept), Save as note from any thread, and Send as issue to a GitHub repo of the project after reviewing the text.
- Notes view in Project > Context: read, write, edit, retire, restore and delete the notes of the project, its colabs and your own, with search and the folder one click away.
- Notes: agents keep decisions, reminders and what they tried as files under `~/.exegol/notes` (per project, colab and personal) with the `note_` tools, an index Exegol writes, and limits; a starting session is told the project's note titles.
- Colab inbox: threads to a colab or to one member project, from the inbox menu or `inbox_post`; only members reach them, Send to session offers sessions in member projects, and a starting session is told its colabs.
- Inbox menu: an Inbox button in the tab row, after the terminal button with layouts and GitHub (Cmd+Shift+I). One tab per inbox (the project, each colab it is in, Personal, always there to write to) with its count, status as a filter under them, the same thread actions as the Colabs tab, and New thread (which also takes a session) in the tab shown; Send to session lists the sessions in the thread's repo first
- Projects view: narrower cards in an auto-fill grid, a search box (Enter opens the first match), a repo count with the folder names on a workspace, and Cmd+Shift+A to open it (pressed there, Add Project).
- Inbox: a thread sent to a session always carries its messages and names the Exegol inbox, `inbox_reply` says to close the thread, and agent messages show the session name.
- A session is told how many inbox threads wait for its project when it starts, resume and quick launch included, with no prompt and no turn
- Updates keep live terminals when the new version can still talk to the running terminal host; it is replaced once a launch finds no live session
- Unread sessions: a turn that ended while you were elsewhere gets its own group in Company, the sidebar and the status bar, apart from what needs an answer
- Company chat: a working row with animated orbs says what the session is doing during a turn
- Agents no longer act on a browser pane another agent is driving and can close the panes they opened. `browser_open` takes a pane already open on the same site (host and port), with your login, instead of opening a second one, unless you took it over, typed in it in the last seconds, or another agent is using it; a pane on another site is left alone, and `new_pane` still opens a new one
- Agents get usage instructions from Exegol's MCP server and three new browser tools: wait for text or a url, hover, and scroll; they can also go back, forward or reload and take a full-page screenshot
- Company chat loads earlier messages, opens links and file paths on click, and shows the CLI and time on each turn; Chat and Terminal keep their own panel width, and the panel sits left or right
- The Dashboard reopens on the tab you left
- Antigravity in the Company chat reads as a conversation: prompts, activity and formatted answers. Long replies are no longer cut short
- The Company chat has a dictation button, and dictation no longer goes missing while its status has not loaded
- Company chat reads opencode and Devin from their own databases: real turns and tools, earlier messages too. The session panel has text size controls for Chat and Terminal
- Company chat has a Send button and says when a message was typed in the terminal; using the panel keeps it on that session
- Company chat takes pasted images and files, pasted or dropped, keeps a draft per session, and Option+Up/Down or Option+N move between sessions while typing
- Company desks are compact rows: icon, name and badges, then state; plain terminals take less and show what they run; tabs of a project sit in dotted groups, and rooms pack without gaps
- Sidebar and rooms show open PRs and issues with their own icons
- Company chat renders Markdown (tables, lists, code) and its panel resizes with a bar; rooms and sessions list what needs you first, then the most recent
- Company chat: the selected session reads as a chat beside its terminal, with messages from other agents and their delivery state; type at the prompt or queue for the turn end, answer a question with its buttons (the input waits meanwhile), copy a summary. Claude Code and Codex read from their transcripts, other CLIs from terminal text
- Company replaces the Dashboard home: a room per project, a desk per session with its state, activity and badges, a Today strip, P for the next one that needs you, Enter to open it in its layout. Watching and the full session list stay as modes
- GitHub in the top bar: open PRs with CI state and open issues of the project; assign one to an open session or a new tab with its own worktree, and Fix CI sends the failed log. It also works in workspaces whose root has no remote: PRs and issues of every repo inside, grouped by repo with a filter, and tasks run in that repo's folder and worktree; with nothing to show, the button says why (no gh, not logged in, no remote)
- Two new agent CLIs: Grok (`grok`, sessions listed and resumed by id) and Cursor (`cursor-agent`), with YOLO, model and install or update from Settings
- Sidebar: open PRs and a needs-you dot per project; Edit project sets how much a project may interrupt (All, Only what needs me, Nothing); Activity shows warnings and the resource meters; Prompts lives in Project
- Monitor > Usage: Global or per project, by CLI, model and session, models without a price apart, and a monthly limit per CLI that warns at 80% and 100%; budgets now warn after each import, without opening the page
- One top bar: layout tabs, launcher, Project and Monitor share a single 40 px row, so terminals gain height; a tab shows "Needs you" for any session in it, and Project groups its sections into Context and Automation
- Browser camera menu: Copy full page, to paste the whole page into a chat or an issue
- Token usage now imports from Claude Code and Codex logs in the background (every 30 min), with cache tokens, and models without a price are reported as unpriced instead of billed at the Sonnet default
- Agent status from the CLI's own terminal reports (OSC 9;4 progress, OSC 7501 program status): Exegol answers the 7501 support query, so pi and Claude Code report working, waiting on you and done; hooks still take priority
- New worktrees get the checkout's local `.env` files (patterns per project in Edit project, never overwriting), and a daily janitor frees node_modules and build output from Exegol worktrees idle for a day (Settings > General > Worktrees)
- Alert when a turn runs too long: Settings > General > Sessions can raise a desktop notification and an attention item once per turn when an agent runs past a limit you pick (30m to 4h or custom, off by default), or shows no output for 10 minutes
- Browser panes search from the address bar: `?react hooks`, or words that are not an address, open a Google search; `localhost:3000`, `example.com` and full URLs still go straight there

### Fixed
- A paste or message over 8 MB into a terminal was dropped by the terminal process without a word, and the write timed out about 10 seconds later. It now goes in chunks, in order
- A tab names its sessions, not only its first: a tab with one agent session reads as that session; with more it reads as the first plus a count ("lupus +2") and lists them all on hover. Browsers, files and plain shells add nothing. A tab name can no longer be one its own sessions carry, and the sidebar, the pane switcher and the tabs overview name tabs as the tab bar does.
- No lasting Needs you after a reported turn end: a CLI that reports its own turns (Antigravity, and any with hooks, OSC 7501 or OSC 9;4) ending one was still taken for a question, so its tab said Needs you until its next turn, across restarts. Only CLIs with no signal of their own get that guess now; the others raise attention when they say they ask.
- Terminal toolbar fits a narrow pane: it no longer runs under the pane's hover actions (float, split, close): it leaves that edge free and clips, and in a pane under 56rem wide its chips (Watch, Queue, Mute, Suspend, Main, Watch PR, Restart, Files, Chat, the isolation badge) show only their icons, with the title as before.
- A dragged path reaches a shell as one path: a file whose path holds `$`, `&`, `(` or `;` was dropped into a terminal unquoted, so a shell expanded or split it. On Windows, rewriting the Codex hooks file and an MCP token file waits out a moment when another program holds the file.
- Views works where Exegol finds no server: with no running server found (always on Windows, where ports cannot be read yet), the Views pane takes a port typed in its bar and runs the pass on it.
- Smaller fixes for Windows and Linux: a desktop notice or a Commander alert still opens Exegol when clicked after a while (Windows kept the notice after Exegol had let it go); the tray menu opens once on a right click; a model download and Claude's folder trust no longer fail when Windows holds the file for a moment; a project or colab named `con`, `nul` or `com1` gets a notes folder Windows accepts; texts say "this computer" instead of "this Mac", and MCP settings show the endpoint, a named pipe on Windows.
- CLI copies, ports and session processes read right on Linux and Windows: Settings > CLIs and update checks no longer need `which` (missing on some Linux installs) or Windows' `where`, and on Windows they find npm's `.cmd` copy, so its version shows. On Windows, idle suspend no longer stops a session whose server is running (ports cannot be read there yet, which read as "nothing listens"), the dev servers card says ports cannot be read instead of "no server", session CPU shows n/a instead of 0%, processes are named `codex` and `node` instead of `"C:\Program`, and closing a terminal no longer waits on the process read.
- Hook events are not lost, and Codex outside Exegol is left alone on Windows: the script that reports Claude and Codex events started with `/bin/bash`, which NixOS and similar systems lack, and wrote its file in place, so a watcher on Linux could read it empty and delete it (the session's id for resume, its folder and its tool were lost). It now runs through `env bash` and moves a finished file into place. On Windows Exegol no longer adds its hooks to `~/.codex/hooks.json`, which every Codex session on the machine reads and which may not run through Git Bash there, and takes out the ones an older build added.
- Keys behave on Linux and Windows: the dictation shortcut recorder took plain Ctrl keys (Ctrl+C, Ctrl+Z), which then no longer reached the terminal, and named the wrong clash (it compared macOS keys). AltGr+Shift, which Windows reports as Ctrl+Alt, no longer fires app shortcuts while typing characters like "Ą". A terminal's right-click menu shows Ctrl+Shift+C and Ctrl+Shift+V. Claude Code gets an image paste on Alt+V on Windows. The global hotkey recorder saves the Windows/Super key instead of Ctrl, and PowerShell and cmd keep their own word keys.
- History, resume and usage find their sessions on every system: Claude Code's folder for a project was worked out with the wrong rule, so a project whose path holds a dot or a space (the Commander's own, a Windows user name like `john.smith`) showed no Claude history, resume list or usage. On Windows, Codex, Goose and OpenCode history came back empty (their stores escape the backslashes), usage in a project's subfolder counted for no project, the resume list missed a folder written with another letter case, `exegol-agent` was not on a session's PATH (Windows spells it `Path`), and the launcher, "Copy relative path" and dragging a file to a terminal used `\` where a folder list and a CLI mention take `/`.
- A message no longer waits behind an approval that was already given: a session that asked for something and then reported its turn ended kept the mark of waiting on an approval, so messages from other sessions and notices stayed queued until you typed something there. A turn end the CLI reports now clears it; a dialog only redrawn on screen still holds messages back.
- A resumed session no longer stays "running" until you write to it: a session resumed and left alone ends no turn, so nothing told Exegol it was at its prompt, and it could not be restarted to update, counted as busy and was never suspended for being idle. A program that reports it started at its prompt and begins no turn within 5 seconds is now set to waiting.
- Views no longer stops again after you log in: once logged in, the login page and the root both lead to the app's home, and the pass took two views sent to one page for a wall, pausing on every Retry. A page you answered for now pauses the pass again only while it still asks for a password, and the root and the login page leading to the home are not counted.
- A browser pane keeps its page when the panes around it change: splitting a pane, opening one beside it or closing a neighbour reloaded every browser pane of the tab as a new page, so an app that keeps its login in the tab (`sessionStorage`) was logged out, and scroll and forms were lost. A browser pane now stays mounted while it stays in its tab; only its place and size change.
- Views sees a login kept in the tab's own storage: an app that keeps its login in `sessionStorage` (per tab, so a new window starts logged out) sent every view to its login page although the browser pane beside it was logged in. A capture window now starts with what the project's browser pane on that origin holds, as a duplicated tab would.
- No false "not submitted" for a CLI without hooks, and no retry Enter over the person's typing: the extra Enter after a pasted message, and its warning, now wait only on CLIs that report every turn start (Devin reports some, so 15 delivered messages were logged as not submitted while each was processed). An extra Enter is not sent once the person has begun to type in that session or a dialog came up.
- A message sent from the chat shows without `<pasted_content>` tags: Claude Code wraps a pasted message in them in its transcript, and the chat showed them around what the person wrote. The same tags no longer open a session's title in History.
- A tool call that arrives with no arguments says so: an Exegol MCP tool that gets none of the arguments it needs now answers that none arrived, which ones it needs and that the connection works, instead of its own "requires target", which an agent read as a broken transport and retried eleven times. Arguments sent as JSON text, or one level too deep, are read.
- Views pane on an app with its own router: a Vite or React Router app keeps components in `src/pages`, and each was listed as a route; page files now count only for Next.js, Astro, Nuxt and SvelteKit (from the app's package.json), and other apps are mapped by their links. Capture again doubled the list each time and never finished: a pass now starts from its own empty list.
- Full page screenshot on a page with smooth scrolling: Save Screenshot's full page stopped after the first screen on sites that set `scroll-behavior: smooth`; the capture now scrolls at once.
- Copy and Paste in a terminal's right-click menu, and a CLI's own copy reaches the clipboard: the menu had no Copy or Paste. And text selected with the mouse inside a CLI that draws its own selection (Claude Code, opencode) reached the clipboard only if the CLI's own copy command worked; Exegol now writes it too.
- A terminal could come back blank after reopening Exegol on a machine just awake: its history was asked for once, and a slow answer left the view empty until the next restart. It is now read again a few seconds later and the view repaints
- A terminal that had ended with no output and no saved history (a plain shell keeps none) stayed on "Starting shell..." with no way out; it now shows as ended
- A thread for a whole colab now counts on each member project: the Inbox button, Company room badges and the Colabs project filter missed it
- A colab just created opened with an empty name and purpose
- Dictation: stopping right as you finish speaking no longer drops the last word; the microphone stays open until you go quiet (0.6 s at most) for every stop, hold-to-talk included
- Inbox capture: a link sent as plain text (a share sheet, `exegol://capture?text=`) is captured as a link, not as text
- A browser pane no longer reloads when you switch to another project and come back: the page, a half-filled form and its scroll stay as they were, for the last 3 projects shown (it used to unmount while its project was hidden)
- Dictation and readings pause what plays again when the track's title has characters outside Latin-1 (Japanese, emoji, curly punctuation): the Now Playing query failed on them and nothing was paused, in any browser or app. A failed query now leaves a warning in the log
- CLI restarts after an update start with the session you are in, then the rest of its project, and each toast names the project ("Restarting argon · Website"). A session in the middle of a turn still waits for it, and a toast now says so for each one ("onyx · Website is mid-turn: it restarts when free")
- Commander voice: "PR #37" is read as "PR 37", without naming the sign
- Starting a dictation stops a reply being read even when its audio was already made
- A message for a session no longer waits on a draft each time its terminal is visited: focus, arrows and clicks no longer restart the 10 quiet minutes
- A turn started in the background (a task notice, the CLI's own queue) no longer drops the protection of the text still in the prompt
- The Commander's feed notice shows its closing line apart from the last item
- Chat: a message Exegol typed into a Claude Code session shows once. A long one appeared twice, as its card and again as a raw bubble starting with `<pasted_content>`
- A message from the Commander or another agent held at a session's prompt now says why: the sender is told (unsent text in its prompt, a dialog on its screen, an approval), and the log keeps the reason. A session already at its prompt gets the message 4 seconds after it goes quiet, no longer a full minute.
- Commander voice: it reads replies in the installed app. Every reply failed with "The voice could not read this reply": the speech engine handed its audio back in a way Electron refuses.
- Commander: Claude's "trust this folder?" prompt no longer stops it. The gate took its first message's Enter as "No, exit", and a resumed conversation stopped there again; the Commander's own folder is now trusted before every start. A queued message waits behind any such gate in every session, and a chat whose session sits on one says so with a link to its terminal instead of showing it as thinking.
- Commander voice: the Voice toggle shows as soon as the voice finishes downloading, without reopening the tab.
- A message or follow-up no longer lands on text you are typing in a session: it waits until you send it
- Windows: installing an update stops the terminals first and offers them for resume, agent memory, disk and worktree sizes read real numbers, the POSIX-only CLI install is hidden, JetBrains Toolbox and Goose sessions are found. Linux: Goose honors `XDG_DATA_HOME`. Doctor lists what is still off on Windows and Wayland, macOS-only text is gone elsewhere, and the default terminal font falls back to the bundled Meslo
- Safety guards know PowerShell and cmd commands and Windows and Linux credential stores, bug reports redact Windows and Linux mount paths, and a lost Linux keyring no longer sends ciphertext as an API key
- Windows: CLIs installed by npm start from the app, skills with required binaries load and link without admin rights, task boards read CRLF files, the unpushed-commits check works, hooks run in PowerShell, no console windows flash, and notifications are tied to the installed app
- Windows: subfolder sessions, resume in the last folder, Open in IDE, worktree cleanup, New file and path labels follow the system instead of assuming `/`
- Windows: drive and backslash paths are links in terminals, Devin's chat reads its store under `%APPDATA%`, Claude transcripts are found directly, dropped files get double quotes, and two sessions in one folder keep their own MCP identity
- Linux: `/mnt`, `/media` and gvfs folders never wake a network mount from a printed path, and the deb and rpm packages require `lsof`
- A question picker is read in consoles that draw `>` as the selection, and paths with accented names are links
- A question a CLI asks in its own picker (Devin, Claude) marks the session as needing you and alerts, also in CLIs with no hook for it
- Company: Cmd+1 and any return to the view keep the session and the Chat or Terminal view you left
- Terminal paths: a path outside the project, a folder and a path wrapped over rows are now links; outside the project or on a folder a click shows it in Finder, nothing is read or opened
- A window saved a few pixels off its monitor no longer reopens small and unmaximized, which resized the terminals on screen
- Agent browser results stop reporting success for what did not happen: a failed load, a click covered by another element, a click the page ignored, a popup that was blocked or a load held up by a resource that never ends; clicks and typing fire the events real input does, so menus and custom widgets respond, and screenshots of pages with no background are no longer black
- An agent can no longer message a plain terminal: `agent_send` and `agent_link` refuse it (the text would have run as a command) and `agents_list` shows only who can read messages, in your project by default
- GitHub counts in the sidebar and the GitHub menu skip sub repos you cannot push to, such as an open source project cloned for reference
- Full-screen CLIs such as opencode no longer show old shell text in their blank areas when you come back to their pane
- Browser pane: a failed load with an unparsable URL no longer crashes the pane
- Browser full-page screenshots no longer repeat the visible area (seen at device sizes such as 390x844) and include pages that scroll inside their own app shell; fixed and sticky bars appear once
- A pane's "Add a browser beside" / "Add a terminal beside" menu (globe or terminal icon in its corner toolbar) closed when the pointer moved down to it, so To the right and Below could not be clicked. The toolbar's Float button now shows only when the pane has something to float, as in its right-click menu
- The "What's new" dialog shows the update's download progress (a bar and the percent), as the title-bar button does, instead of only "Downloading"

### Changed
- Every inbox thread in a list shows its id (`inb_12`, the name agents use for it) and how many messages it has; the thread view shows the count too
- A message from another session now tells the receiving agent to do the work now, after its current task, or decline it (saying so to the sender), and not to reply just to acknowledge
- Release packages carry only their own system's files: the Windows installer no longer ships the macOS menu bar images or the `exegol` shell script it cannot run
- A waiting restart asks before it is cancelled: clicking "Restarts after this turn" used to cancel the restart with no word, so a second click undid the first. It now opens a dialog that says how long the session has shown as working and offers Restart now (cutting the turn), Keep waiting or Cancel the restart. The small "Now" link beside the chip is gone.
- Views keeps one view per kind of page: a list of 40 rows led to 40 captures of the same detail page (`/errors/219`, `/errors/220`...). Paths that differ only in a value (a number, a UUID, a generated id) are now one view; its card says how many more like it were found and left out. A pass also starts only once its pane is on screen.
- Views waits for the page, and its captures can be read: a view was captured half a second after it loaded, so an app that fetches its data showed skeletons and the links of its lists were never found. A view is now read once the page stops changing and shows no loading placeholder (6 seconds at most). Captures are kept at the window's own width (1920 px): Enlarge, or a double-click on a card, shows one at full size over the canvas, Copy capture and Copy file path use it, and the canvas zooms to 400%. Capture again in a view's details loads that one view again.
- A long reply is read whole: the limit on what is read aloud went from 1,500 to 6,000 characters (about 6 minutes), since audio is made and played sentence by sentence. The read button says how many words it will read before any audio is made, and when that is only the first part, and shows the count while it reads. A reading longer than 10 minutes keeps what plays on the machine paused.
- Views pane waits for a login: when a view ends on a page that asks for a password, or two views end on the same other page, the pass pauses with its windows closed and asks: Open that page, I logged in, continue (loads those views again) or Continue without it. A view sent elsewhere is no longer captured (the page it was sent to is a view of its own), views waiting their turn pulse and the one loading spins, and the header spins while a pass runs.
- A session shows the name it has inside its CLI beside its Exegol name when the two differ (pane toolbar, Dashboard cards, Company): Claude Code's `/rename`, Codex's thread name, and the titles of Devin and OpenCode. Only a Claude rename replaces the Exegol name, so its pane, the sidebar and what other agents address it by follow; the other three keep their own titles in the same field, so theirs is shown, never applied. The name is read a moment after Enter at the prompt and when the session comes to rest, also for a session resumed and left alone. Agents get both: a message between agents names the sender's CLI name when it differs, and `agents_list` returns it as `cli_name`
- Adding a project to a colab says so: the picker under a colab's members lists only the projects that are not in it yet, and each one added shows a short confirmation. A workspace with only some of its repos in stays listed.
- Inbox threads take 20 agent messages in a row, and fold their earlier messages: a thread stopped at 6 agent messages in total, so sessions working through several tests or issues had to open a new one. It now stops at 20 with none from a person between them, and a reply of yours starts the count again. A thread shows its newest message open and in view, the earlier ones as one line each that a click opens, with Expand all.
- Commander: `fleet_status` lists the repos inside a workspace project, and says which one each session works in, so work on a repo goes to a session in it and a new repo shows up there
- Inbox: Send to under a thread names each session by its alias and the name it has inside its CLI (Claude Code's `/rename`), and says the project when the sessions belong to several
- Settings > MCP Server > Activity lists every live agent session with its project, CLI and whether its bridge is connected, and events name the session; the Server tab counts connected bridges. A session's bridge now reports in as soon as it connects, so its plug is right after an app restart without waiting for a tool call (sessions started before this version catch up on their next call)
- After a restart, sessions come back more gently: the next one starts once the previous CLI is at its prompt with its Exegol tools connected and has stayed so for 2 seconds (10 at most), and shells take their turn too
- Chat input: the message box grows upward with a long message (up to about ten lines, then it scrolls) instead of staying two lines tall
- Inbox: a thread's messages show as formatted text (Markdown, with links that open in the browser on a click), a long one in its own box that scrolls and can be dragged taller, and the top bar panel opens a little shorter
- Log files write your home folder as `~`

## [0.5.28] — 2026-10-26 — Terminals look right after a restart and a GPU crash, less background work, smaller app

### Changed
- Watching cards have the pane toolbar's Restart / Update for their CLI and a Refresh button (also in their right-click menu)
- A terminal printing colors that never repeat (gradients, `lolcat`, btop graphs) no longer slows every terminal on screen: it moves to the lighter renderer for 30 s, longer if it keeps doing it
- Less background CPU: metrics pause while Exegol is hidden, idle terminals stop polling the process list, Git panes in hidden tabs stop polling, and Git status reads are shared for 2 s
- Fewer database writes while agents run (a status or step that did not change is not written, a step at most once a second), lighter agent reads, and faster agent and project deletes
- Fewer re-renders with many agents: a status update redraws only what shows that agent instead of the whole window, the 30 s agent poll redraws nothing when nothing changed, and Send to menus are built only while open
- Smaller app: it no longer ships packages only the interface uses, source maps, type definitions or non-English Electron locales (unpacked macOS app about 490 MB to 306 MB)

### Fixed
- Sessions pinned to Watching could show a broken screen after restarting Exegol until their project was opened: the Dashboard card now asks the CLI to redraw on its first showing, as a pane does
- A refresh that reached a session from its pane and its Watching card at once (Refresh Terminal, a GPU crash repaint) made the CLI repaint twice; now it repaints once
- A resumed session could show cut and overlapping lines after restarting Exegol until its CLI redrew: its terminal size was never saved, so the restart rebuilt the screen at 120x30
- After a GPU process crash, agent and shell terminals stayed black with a few letters until Cmd+R: the new WebGL renderers reused the glyph atlas the crash had wiped. Every terminal now lets go of it first, so the repaint draws a fresh one
- Switching projects no longer repaints the terminals' letters: a terminal off screen keeps its GPU renderer until another one needs it, one that must rebuild it stays hidden until it has drawn, and closed renderers free their GPU context at once. A terminal that only finds a GPU slot later is refitted to its narrower cells
- Dialogs fit their text: a long URL, path or name wraps inside the dialog instead of running past its edge and under the close button, long titles stop at two lines, tall dialogs scroll, and every dialog keeps a margin from the window edges

## [0.5.27] — 2026-10-21 — Terminals keep their place, Add Project checks the folder, trs digest

### Changed
- Switching back to one of your last 3 projects no longer rebuilds its terminals: they stay open in the background with its files and git panes. Browser panes still reload, and hidden projects stop polling git
- Add Project checks the folder before you submit: one already in Exegol shows its name and a Go to project button (no more database error), a folder with no git repo can be initialized and added in one click, and a folder inside another repo offers to use that repo's root instead

### Fixed
- Knowledge: the project digest now comes from trs (`trs ingest`) when it is installed. Exegol called a `trs digest` command that does not exist, so it always used its own short summary, and generating the digest no longer freezes the app while trs runs. On Windows an npm-installed trs works too
- Terminals: CLIs that redraw their answer in place (Antigravity and other bubbletea apps) no longer write over earlier lines or spill past their boxes while streaming. Emoji now take two cells, as the CLI expects, and a line feed keeps the cursor's column like in other terminals

## [0.5.26] — 2026-10-20 — Windows and Fedora builds, Linux and Windows parity

### Added
- Windows (experimental): an installer (`Exegol-<v>-x64.exe`) attached to each release, updating itself like the Mac app. Not signed yet: on first run SmartScreen asks, More info → Run anyway
- Windows: terminals and agents start in PowerShell 7, else Windows PowerShell, else cmd.exe, with prompts quoted for that shell; the terminal host and the agent tools server listen on per-user named pipes; Claude Code status comes from its hook file events; VS Code style `.cmd` launchers open from Open in IDE. Port and dev server detection, process stats and the "CLI typed in a terminal becomes an agent" watcher are off on Windows for now
- Linux: an `.rpm` package for Fedora and openSUSE (`sudo dnf install ./exegol-<v>.x86_64.rpm`), updating itself like the `.deb`
- Linux and Windows: a menu button at the left of the title bar opens the menus the macOS menu bar has (File, View, Window, Help with Report a Bug… and Open Logs Folder)
- Linux: Doctor warns when `playerctl` is missing (Pause music while dictating needs it)

### Fixed
- Linux AppImage: agent terminals, Exegol MCP tools and the claim guard keep working after Exegol quits and reopens; they pointed into the AppImage's temporary mount, gone once the app closed
- Linux Wayland: the global hotkey asks the desktop to bind it (GlobalShortcuts portal) instead of silently doing nothing, and the log says when the desktop has no portal or refused it
- Linux without `lsof`: idle auto-suspend no longer takes a missing lsof for "no dev server running" and skips agents instead; process folders come from `/proc` without it
- Linux and Windows: New Tab, Close Pane, Open Location and Reload keys (Ctrl+Shift+T, W, L, R) now work while a page in a browser pane has the focus, and Ctrl+Shift+R reloads the window when no browser pane is focused, as Cmd+R does on macOS
- Linux and Windows: Ctrl+Shift+= / Ctrl+Shift+- zoom Exegol, Ctrl+Shift+Alt+0 resets the zoom and Ctrl+Shift+Q quits; the menu button lists the keys
- Linux and Windows: `exegol .` opens the folder when Exegol was not running (it only opened the app)
- Linux and Windows: "Reveal in File Explorer" (Windows) and the detected file manager (Linux, "Files" by default) instead of "Reveal in Finder"; Settings > Shortcuts descriptions show Ctrl+Shift keys there
- Files "Open" reveals Windows (.exe, .bat, .ps1, .js, .lnk, .msi, .scr...) and Linux (.desktop, .deb, .rpm, .AppImage, .run, .fish...) launchers instead of running them
- Install 'exegol' CLI says when its folder (such as ~/.local/bin) is not on your PATH, with the line to add
- Windows: file claims between agents now block a write inside a claimed folder, orphaned worktrees are recognized for cleanup and their work saved, Claude trust is inherited by worktree folders, speech models unpack with the system tar, and the project indexer skips nested `node_modules`

## [0.5.25] — 2026-10-20 — Linux tray reopens the window, Send to from Claude Code, CLI updates beside the session

### Added
- Help > Report a Bug… and Open Logs Folder (macOS menu), also in the tray menu, so the logs can be found and sent without hunting for the bug button
- Send to after selecting text inside Claude Code (or another CLI that selects with the mouse and says "copied"): the Send to button appears with what it copied, also in the right-click menu, for 20 seconds

### Fixed
- Linux and Windows: after closing the window, clicking the tray icon (or its Show Exegol, Open Dashboard, an agent, or a notification) opens it again; before, nothing happened and the icon stayed with no way back but quitting
- A full-screen CLI (Claude Code, opencode) no longer comes back without its mouse scrolling, paste mode or full screen after a reload or a project switch when the program turned those on in one combined sequence or the sequence arrived in two pieces
- A new or resumed agent's terminal no longer loses two rows a second after it opens: the toolbar is there from the start instead of appearing with the first output
- A CLI's Update from a session's toolbar runs in a terminal beside that session, not in a new tab; for a CLI you typed in a terminal and closed, it runs right there and Continue then starts the new version
- A terminal running `opencode upgrade`, `claude update` or a `--version` check no longer turns into an agent session
- Agent hooks, MCP configs (per agent, in the project, Codex's block) and the `exegol` command link follow the app when it moves: started from a new place (the disk image, then Applications), Exegol points them at the new copy. Started from the disk image or a translocated copy, it offers to move itself to Applications
- "Restarts after the update" no longer stays forever when the update installs nothing newer: it gives up 30 s after the update's terminal ends (10 min at most) and says so

## [0.5.24] — 2026-10-17 — Terminals that stop redrawing on switch, browser zoom and screenshots

### Added
- Browser pane zoom: zoom out, the percent (click to reset) and zoom in in the address bar, or `Cmd+=` / `Cmd+-` / `Cmd+0` while the pane is focused (`Ctrl+Shift+` the same keys on Linux and Windows). Each pane keeps its zoom across page loads and restarts; elsewhere the keys still zoom Exegol
- Browser pane screenshots: the camera button saves the visible area or the full page as PNG or JPEG (by the extension you pick), or copies the visible area to the clipboard. Also in the pane's right-click menu

### Fixed
- A terminal in another tab no longer opens about 5% narrow and widens a moment later when you switch to it (`130 -> 137` columns): it was measured before its GPU renderer came back, whose characters are a fraction of a pixel narrower
- The first terminal shown after starting Exegol no longer opens a few columns narrow and widens a moment later: the terminal font now loads at startup instead of when the first terminal asks for it
- A message from another agent that stayed in the receiver's input box (its Enter swallowed while the paste was still processing) is now submitted: when no turn starts within 4 s, Exegol presses Enter again, up to twice, and logs it if it still did not go through. Only for agents whose hooks report a turn start, such as Claude Code
- A terminal shown again after a project or tab switch no longer starts two rows too tall and redraws a moment later: its toolbar now appears with it instead of a few milliseconds after, so the terminal is sized once. A shell prompt with text on the right broke on that second resize until the next repaint
- A terminal shown again opens at the size it had, and its history is written at the final width instead of at 80 columns and rewrapped a frame later

### Changed
- A link clicked in a terminal opens in the browser pane the tab already has, instead of splitting a new one beside it. The tab's link preview pane still comes first; a browser floating in its own window is left alone
- The log (and bug reports) now says when a terminal's size kept changing after it appeared, from what to what and how long it took (`settled 130x8 -> 137x6 after 42ms`), to track terminals that redraw badly after a project switch
- The log (and bug reports) now says what each project switch cost: how many terminals mounted in the active tab and in hidden tabs, how long until all had their history, its size and how many were rewrapped (`[ProjectSwitch] … mounted 5 terminals (1 in the active tab, 4 in hidden tabs) in 212ms`), to decide whether recent projects should stay mounted

## [0.5.23] — 2026-10-16 — Dev server helper ports behind +N, element picker grouped by tab

### Changed
- The browser's element picker (Design mode) names each agent the way Send to does, with its CLI icon and session name ("argo · exegoldev"), grouped as This tab, Other tabs of the project, and Other projects (folded). Before it showed only the codenames of the project's agents, with no way to tell which session was which
- The browser bar and the sidebar show only a dev server's pages as port chips. The other ports it opens for itself (the Node debugger on 9229, Cloudflare's workerd, ports the system assigned such as 57425) sit behind "+N", a list that says what each one is ("Internal port of node, same process as :3141"); the sidebar shows them on hover. A new browser pane no longer opens the debugger port when it happens to be listed first

## [0.5.22] — 2026-10-15 — Site permissions in browser panes, dictation pause and vocabulary, Dashboard menus

### Added
- A page in a browser pane that asks for your location, camera, microphone, notifications, MIDI devices or to open another app now asks you in a bar in the pane: Allow once (until the page leaves that site), Always allow on this site, or Block (Esc or × denies this time). Saved answers are per project and site, listed in Edit project > Site permissions, where × forgets one so the site asks again
- Location works in browser panes on macOS: the first Allow asks macOS for Location Services access for Exegol (a page that was waiting may need a reload after you answer). If macOS has it turned off, a notice says where to turn it on
- Canary 180M flash (NVIDIA, CC-BY-4.0) in Settings > Models: a 154 MB dictation model for Spanish, English, German and French with punctuation. It runs in the new Settings > Dictation > Language (English by default, or Spanish), so speech in another language comes out translated into it
- Right-click on the Dashboard opens a menu. On a Watching card: Go to session, Copy and Send selection to (when text is selected in it), Collapse or Expand, Fit session to card, Smaller and Larger text, Float to window (when the session has a pane) and Unpin. On a pin whose session ended: Resume, Open project and Unpin. On a fleet card: Go to session, Watch or Stop watching, Mute and Suspend while it runs, Resume and Archive once it ended. A right-click in a card no longer reaches a full-screen CLI that tracks the mouse
- Pause a dictation and pick it up again: Cmd+P (Ctrl+Shift+P on Linux and Windows) or the Pause button on the card, also from a browser page or the Settings window. While paused nothing is heard or recorded, the timer and the longest-dictation limit stand still, the waveform goes flat and the card says "Paused"; music stays paused. Resume keeps the same text and target, and Insert or Esc work while paused
- Settings > Dictation > Input: choose the microphone (System default first; names show once the mic was allowed). If the chosen one is unplugged, the dictation uses the system default and the card says so; the card's footer shows which input is in use
- Settings > Dictation > Recordings: "Keep recordings for model testing" (off by default) saves each dictation that ends with text inserted or copied, its audio and the text, in `~/.exegol/dictation-audio` on this Mac, to compare speech models later on your own speech. Recordings are deleted after 5, 10, 15 or 30 days (10 by default); turning the setting off keeps what was saved. The card shows how many there are and their size per project, with Open folder and Clear recordings; Settings > Storage lists them too. Developers can score every installed model on them with `bun apps/desktop/scripts/dictation-bench.ts` (word and character error rate, speed)
- Settings > Dictation > Input: a Test button shows a live level bar for the chosen microphone (up to 15 s; the mic opens only when you press it and closes when the test ends, you leave the tab or the window hides)
- A dictation that heard nothing (the mic gave no signal, or no words were recognized) now says "Heard nothing from <input>: check the input in Settings > Dictation" with an Open Settings button, instead of a vague notice
- Settings > Dictation > Vocabulary: a list of terms (one per line, up to 200) that dictation should recognize as written, such as "worktree", "pull request" or your project's names, plus extra terms per project used when you dictate into that project, and a Boost (Light, Normal, Strong). Parakeet TDT v3 (the default model) and Qwen3-ASR use it; Whisper, Nemotron and Moonshine ignore it, and the section says so when the current model is one of them
- Spoken punctuation (on by default, Settings > Dictation > Vocabulary): say "coma", "punto", "punto y coma", "dos puntos", "abre/cierra interrogación", "nueva línea", "nuevo párrafo" or "comma", "period", "question mark", "colon", "new line", "new paragraph" and the mark is written, with the spacing and the capital after a sentence end fixed. "punto" and "period" count only at the end of a sentence (so "punto de venta" stays), and after "el", "la", "una", "the", "a"... the word stays a word ("añade una nueva línea")
- Dictation vocabulary starts with common dev terms (worktree, pull request, linter, typecheck, sidecar, Claude, Codex...), editable in Settings > Dictation
- Editing the dictation vocabulary or dictating into another project no longer reloads Parakeet TDT v3 (about a second) on the next dictation: its terms now go with each dictation
- Settings > Dictation > Auto insert after silence (off by default): once you have spoken, a pause of 5, 7 or 10 seconds inserts the text, never pressing Enter. The card counts down the last 3 seconds ("Inserting in 3…"); speaking resets it, a click on it keeps this dictation going, Esc cancels, and a paused dictation never inserts. It replaces "Stop on its own after a pause of"; a pause you had set there turns it on at the nearest delay
- Settings > Models ranks the speech models for your dictation language: public word error rate and speed (Handy's FLEURS benchmark, NVIDIA's paper, with links) and, once you run the dev bench with `--save`, your own results with how many clips you corrected (a model scored against its own saved text is marked "self-scored"). Models are grouped into Installed (downloads in progress included) and a collapsible Available to download

### Changed
- The launcher in an empty pane and the one in an ended session's pane now fit their pane: in a short pane (a bottom split) the folder, agents and folder actions sit in one or two rows from the top and the pane scrolls instead of cutting them off, and in a narrow pane the agent tiles and buttons stretch to fill its width (two tiles a row, each with icon and name, at about 230 px) and reflow as you drag the split. Large panes look as before
- The menu bar icon's menu groups running agents by project (the ones needing you first), names each by alias and task ("argo · Claude Code") with its state and age ("Working 3m · up 2h" under it on macOS), says how many need you, work or idle, and adds Open Dashboard and Settings. "Needs you" and "Working" submenus list those agents across projects, and "Plan limits" shows Claude's and Codex's 5-hour and weekly use with time to reset (the readings the status bar widget already has)
- Send to names each session by its alias and its CLI session name ("argo · exegoldev", the CLI's icon beside it) and terminals by folder ("Terminal · web"). The list keeps the text it was opened with, so a TUI repainting under it no longer sends nothing
- Send to lists the sessions of the pane's own project first; other projects sit behind "Other projects (N)", closed until you open it (remembered while the window is open) and open by itself when your project has nothing else. Arrow keys, Enter and Esc work in the list
- The chosen microphone is found again when the system gives it a new id (replugged, another port): the one input with the same device group or name is used and the setting follows it; with two inputs of that name it counts as not connected. A missing microphone is used again as soon as it is back
- A microphone unplugged mid-dictation no longer ends it: the system default takes over in the same dictation (pause, text and target kept) and the card says "<name> disconnected, using system default". A new input picked in Settings while recording applies from the next dictation

### Security
- The MCP config Exegol writes in a project folder for Antigravity, Devin, OpenCode, Gemini and codex (`.agents/mcp_config.json`, `.devin/mcp_config.local.json`, `opencode.json`, `.gemini/settings.json`, `.mcp.json`) no longer holds the agent's token, so committing it leaks nothing: the token sits in `~/.exegol/mcp/tokens/` (readable only by you) and the file names its path. A config file Exegol creates is also added to the repo's `.git/info/exclude` (never your `.gitignore`), so `git add -A` skips it. Sessions started by an older version keep working until they end
- Pages in browser panes no longer get location, notifications, MIDI, idle detection, window management or external app links silently: they ask (see Added), and screen capture, USB, serial and HID are refused. While an agent drives the pane nothing asks: the request is denied, and camera and microphone stay off even with a saved Allow

### Fixed
- A session resumed or restarted in its pane (Restart to update, Resume) starts at that pane's size instead of 120x30 and a redraw a moment later
- Typing into Antigravity (agy) after switching back to its pane no longer scatters letters at the start of the line or leaves gaps when the line wraps: a pane rebuilt from its saved screen now puts the cursor exactly where the CLI left it
- Opening Exegol a second time no longer pushes the running session's log aside: the bug report's "this session" log showed only the short-lived second copy, and five extra launches deleted the real one
- Opening Exegol again while it is already running (from the app menu or a launcher, mostly on Linux) now brings its window back, also when the window had been closed into the tray or minimized. Before, the second copy started halfway, then quit, and the running one stayed hidden until its process was killed
- Cmd+1 now gives the Dashboard the keyboard: the Watching card you last typed in (or the first open one) takes the focus, as a project terminal does on Cmd+2..9
- Pressing Enter or the dictation shortcut right after your last word no longer loses it: the audio still on its way is sent before the stop, the card says "Transcribing…" until the whole text is ready, and only then is it inserted, once (more Enter or shortcut presses meanwhile are ignored, Esc still cancels)
- Dictation with a vocabulary (Parakeet TDT v3) no longer writes a term over and over ("Claude Claude Claude...") where you said a short "ok", hesitated or stayed silent. A short phrase is now decoded without the vocabulary, a phrase that comes back repeating itself is decoded again without it, and any word or short phrase repeated 3 or more times in a row is written once ("no no" stays). The Boost levels are now Light, Normal (default) and Strong at a lower strength; a setting from the old scale goes back to Normal
- The dictation card sits centered over the pane you dictate into in a split tab. A spot you dragged it to is now kept relative to the pane, so it no longer ends up at one side of a narrower pane; a spot saved by an earlier build goes back to the center
- Links and file paths printed by Claude (or any TUI that uses the mouse) open again on click, with Cmd+click and Cmd+Shift+click as before
- A clicked file opens in a window over the workspace that you can move and resize, with the session still visible and typable behind it. Esc or Cmd+W closes the window, never the session; "Files pane" and "Editor" open the file there instead
- The launcher's folder list closes on a click outside it, on Esc wherever the focus is, and with its own close button
- Selecting text in Claude (or any TUI that uses the mouse): hold Option while dragging (Shift on Linux and Windows) to select in the terminal itself, so Copy and Send to have it; a plain drag is the TUI's own selection. The selection now stays while you move the mouse to Send to (Claude's mouse tracking used to clear it); a click, a key or the wheel still clears it
- Right-clicking a selection in Claude (or any TUI that uses the mouse) kept only the word under the pointer, or nothing on an empty spot: the selection now stays as it is, and "Send selection to" sends all of it
- The `[GPU]` startup line in the log and bug reports showed every feature (WebGL included) as disabled: it was read before the GPU process reported. It is now written once the GPU process is up
- `bun run package:local` (development) builds the Rust module first when it is missing, so a test DMG made in a fresh worktree keeps worktrees and the Rust git/diff
- Switching projects quickly (2, 3, 4 and back to 2) no longer leaves repeated characters in the terminal you land on. Output that arrived while a terminal was loading its screen was drawn twice, and output still being processed could go missing; each terminal now takes exactly the output its screen does not already hold
- Terminals in a hidden tab or behind the Dashboard stop drawing until you look at them again, and a terminal no longer sends its program a passing size while the layout settles or after you have left it (the program redrew at each one). An agent in a full-screen view (opencode, Codex, vim) that comes back with a blank screen is asked to redraw
- The terminal in view after an app start no longer draws for about 10 rows more than its pane until you switch pane or tab. It was sized before the bundled terminal font (MesloLGS NF and the other Nerd Fonts) had loaded, so it used the fallback font's shorter rows; it now refits once the font is in

## [0.5.21] — 2026-10-13 — Folder-first launcher, sessions that survive a lost sidecar, idle auto-suspend

### Added
- Drag the dictation card by its header when it covers what you need to see. It stays inside the pane (or the window), keeps its spot for the next dictation and follows the pane when it resizes; the Center button in its header (shown once you moved it) or a double-click on the header puts it back in the middle. Typing keeps going to your pane while you drag, and Enter and Esc work as before. The title-bar pill does not move
- The dictation card is laid out by what you look at: the header shows the timer, the Center button and where the text goes (the session and its project), then the waveform and the words, and the footer has Esc cancel on the left and Insert on the right. The word count is gone
- `bun run package:local` (development): a signed local test build named `Exegol-TEST-<version>.dmg` in `apps/desktop/dist/local/`, versioned `<next patch>-test.<commit>`; the app shows a "TEST <commit>" badge in the title bar and the commit in About and Settings, and updates to the next real release
- An ended session's pane (Ctrl+C, /exit, a crash) is now a launcher for that session: "Claude Code ended · name · project / folder" with its status and exit code, Resume (same conversation, model, YOLO, mode and name) or Restart, "New Claude Code session here" in the same folder or worktree, a switcher to start another agent there, and Terminal, Files or Browser in place of it; the session output stays one click below. A closed terminal offers "Reopen terminal here" in its last folder. Keys when the pane has the focus: R, N, T, F, B and 1-9
- Sessions idle for days stop holding memory (an idle Claude session keeps 500-780 MB). With no output and no typing for 7 days, an agent is suspended (Resume picks it up with the same model, YOLO and mode; its worktree stays as it is, nothing is committed or pushed) and a terminal sitting at its prompt is closed. Never touched: a working agent, one pinned in Watching, with Watch PR on, waiting on your answer, in a pipeline, queue or parallel run, with uncommitted worktree changes, or with anything besides the agent in its terminal or a server listening on a port; and a terminal running anything (dev server, `tail`, a background or disowned job). Idle time survives an app restart. Change or turn it off in Settings > General > Sessions (Off, 1, 3, 7 or 14 days). A toast says what happened ("Suspended 2 idle sessions, closed 1 idle terminal") with each one as a link, "nyx (Argos)" or "Terminal (Postino, closed)", that takes you to it. The sidebar marks suspended sessions with "Suspended"

### Changed
- Installing this version ends every open terminal and agent once (the background process that keeps them alive is replaced). Agents come back marked crashed with their history and can be resumed in their panes; plain terminals reopen fresh. This also retires every session started before 0.5.20 without a UTF-8 locale (where `pod install` failed and copies pasted garbled), so no "restart for UTF-8" notice is needed
- The empty pane's launcher is built around a folder: "📁 project / folder ▾" at the top (the project root by default, no longer a pinned command's folder; / or Cmd+F opens a filter over the project's folders, each marked git, node, xcode, swift or expo) and remembered per pane. Agents, Terminal, Files, Git, Browser, Finder, the editor and the folder's commands all start there. Keys while the pane has the keyboard and no field is typing: 1-9 the agents in grid order, T Terminal, F Files, G Git, B Browser, O Finder (file manager), E editor, each shown as a keycap. The editor button is the project's IDE, else the one in Settings, and only when it is installed
- Picking an agent (click or number) turns the pane into its launch form instead of a dialog: "Claude Code in web" with Esc to go back, session (New, Continue last, a past one), model, mode, YOLO, Here / Worktree and the prompt; Enter launches (Shift+Enter for a new line). The agent can be switched there and in the Launch Agent dialog without losing the folder, prompt or mode. Sessions and "Continue last" are those of that agent in that folder; with none there, the project's are shown and marked so. An agent started in a folder resumes there later
- The pane's launch form is a centered card (it scrolls when the pane is short) with Cancel (Esc) next to Launch. The model's Default says which model that is when the CLI's settings tell ("Default · opus (from ~/.claude/settings.json)"; also ANTHROPIC_MODEL, Codex's config.toml, Gemini's settings). Name sits under Session and is asked only for a new session; a resumed one shows its name in the accent color, as the session chips now do
- The folder's commands (dev, build...) run from the launcher with Option+1..9 (Alt+1..9 on Linux and Windows), shown as keycaps. Every launcher key follows the platform: Cmd+F and Cmd+Enter are Ctrl+F and Ctrl+Enter off macOS
- Confirm dialogs (close pane, delete, restart terminals) show their keys: Esc cancels and Cmd+Enter (Ctrl+Enter off macOS) runs the action from anywhere in the dialog; Enter still presses the focused button. The Launch Agent dialog shows Esc on Cancel
- A new tab (Cmd+T, the + in the tab bar, the palette) takes the keyboard, so its launcher keys work at once
- After the terminals were lost (a restart, a reboot, an update like this one), sessions come back gradually instead of all at once: 3 at a time, the ones on screen first, then the most recently used. Sessions untouched for more than 3 days stay suspended (Resume in their pane) and one notice lists them with links. Relaunching 36 agents at once had taken memory from 11 to 15 GB
- Terminals reopen in the folder you last were in (when it still exists in the project), not at the project root
- One terminal printing a flood of output (pulling many repos, a long build log) no longer freezes typing in every other terminal: only the session producing the output waits for Exegol to catch up
- Reopening Exegol with many agents is faster: panes not on screen reload only the last 1 MB of their output (from the last screen clear when there is one), and terminals keep bracketed paste, mouse scrolling and a hidden cursor after a long session
- With many busy agents, the oldest output of the largest ones is trimmed (each keeps at least 2 MB) instead of memory growing past the limit

### Fixed
- Terminals no longer stay blank after the graphics process crashes while Exegol is on another Space or hidden: every terminal rebuilds its renderer and repaints as soon as the window is seen again (a full-screen TUI is asked to redraw). Only terminals on screen use GPU rendering (at most 8 per window; panes in hidden tabs or under the Dashboard give it up), and after 3 graphics crashes in 10 minutes terminals switch to plain rendering for the rest of the session. The log records what was open and any recent sleep or display change with each crash
- The log no longer fills with "event loop blocked for 3600s" while the Mac sleeps: a system sleep or dark wake is not counted as a stall, real stalls are still logged
- The hooks Exegol adds to `~/.claude/settings.json` and `~/.codex/hooks.json` no longer start a script in every Claude and Codex session on the machine: they now do nothing outside Exegol, and Claude sessions Exegol launches get them from their own per-session file. The old entries are replaced once at startup (a copy of the file is saved next to it as `.exegol-backup`), other tools' hooks are left untouched, and the files are not rewritten when nothing changes
- A web page's `alert()`, `confirm()` or `prompt()` in a browser pane no longer opens an Exegol dialog that blocks the whole window: it shows as a bar inside that pane ("localhost:3000 says", OK / Cancel, a text field for prompt) and the rest of the app keeps working. `prompt()` works now (it used to return nothing). While an agent drives the pane, alerts close on their own and questions are cancelled, and the agent is told so. A page that keeps opening dialogs can be blocked until it navigates. Pages can write to the clipboard; reading it needs your own click or key in the page first and is never allowed while an agent drives it
- A pane opened with Cmd+D, Cmd+Shift+D, the split buttons or the pane menu now takes the keyboard: its launcher keys (T for a terminal) work at once, without clicking it first. Cmd+] and Ctrl+Tab into an empty launcher focus it too
- When the process behind the terminals stops while Exegol is open (killed, out of memory, shut down), sessions no longer end as "failed" with their shells deleted on the next start: they come back marked as interrupted and resume right away, 3 at a time, the same way as after a restart
- Sessions pinned in Watching follow their session through any resume (from the pane, the automatic one after a restart, or two in a row): the card stays in its place with its settings and shows the live terminal. Pinned sessions come back first and are never left suspended. A pin whose session cannot continue shows what it was (name, CLI, project, last state and when) instead of "session gone": it expands like any card, with Resume first (back in its own pane, or a new tab of its project), Open project and Unpin; collapsed, its name takes you to the project and the accent icon resumes it
- A terminal interrupted by the background process stopping keeps its pane and reopens there, in the folder it was in, instead of turning into the empty launcher
- Retry on the "terminals not answering" banner no longer repeats or drops a few characters of output: only terminals that actually missed output are redrawn
- A reconnected terminal no longer starts with a stray replacement character (�) at the top of its history
- Opening the Dashboard right after starting Exegol no longer leaves an agent pane drawn at the wrong width when you come back. A watched card set to "fit session to card" could keep the session at the card's size while it was still reconnecting, and the pane's own size was ignored until you switched tabs

## [0.5.20] — 2026-10-09 — Move panes between tabs, every folder in Run in, clean copies from agents

### Added
- Move a pane to any other tab of the project: right-click it > Move to Tab: <name> (or New Tab when it shares its tab), drag it by the grip before the session name (or the one in its hover bar) onto a tab, or use "Move Pane to Tab" in the Command Palette. It lands beside that tab's focused pane, or replaces an empty launcher, and the session keeps running. A tab left empty closes. Works for single-pane tabs too

### Fixed
- Text an agent copies (Claude Code's copy, `pbcopy`) no longer pastes garbled elsewhere: a table drawn with "│" pasted as "‚îÇ" and "ó" as "√≥". Exegol opened from the Dock or Finder gave its terminals no locale, so the clipboard took UTF-8 as Mac Roman; terminals now get a UTF-8 encoding (`LC_CTYPE=en_US.UTF-8` on macOS, `C.UTF-8` on Linux) when you have not set one: your `LANG` or `LC_*` always wins, and the language of messages does not change
- Files: a text file that is not UTF-8 (Latin-1, Windows-1252) opens read-only with its accents shown right. Before, it showed broken characters and saving it replaced every accented letter for good
- The launcher's "Run in" lists every folder of the project again, like an `ls`: repos and folders with commands first, then the rest. It stopped at 12, so a repo created later in a workspace of many never showed, even after Refresh; a new launcher also lists the folders fresh instead of reusing the last minute's list

## [0.5.19] — 2026-10-09 — CLI install health, Codex launch fix, cleaner sidebar and focus

### Added
- Settings > CLIs shows how each CLI is installed (Homebrew, Homebrew cask, npm, bun, pnpm, yarn, pipx, uv, official installer) and its version. When a CLI is installed more than once, the card says which copy runs (the first on PATH), lists every copy with its method and version, and gives the command to remove each extra copy. Nothing is uninstalled for you. The launcher marks such a CLI with a small badge
- When a CLI updates itself and exits (Codex: "Update ran successfully! Please restart Codex."), the pane now says "Codex updated to 0.162.1" with a Restart session button that resumes the conversation in the same pane with the same model, YOLO, access mode and name, instead of looking like the session failed

### Fixed
- The update Exegol offers for a CLI now matches how the copy you run was installed: `brew upgrade --cask codex` for the Homebrew cask, `npm install -g @openai/codex@latest` for npm, the official installer for a standalone install. Before, Codex always got the official installer, which added a second copy next to a Homebrew one
- Codex sessions failed to start (exit 1 at once) after the Codex app rewrote `~/.codex/config.toml`: Exegol added its MCP entry again on every launch and Codex refused the duplicate. Exegol now keeps exactly one entry and removes the copies, wherever the Codex app moved them
- A closed session no longer lingers in the sidebar's Agents view as "Waiting for input" under a second card for the same project. Each project now has one card; a live session no pane shows is listed in it under "No pane"
- Opening a pane now leaves the keyboard in it: Cmd+Y, Split with Terminal, the new terminal button, T in an empty pane, launching an agent, and Split with Browser (the address bar) no longer lose the focus once the terminal starts

## [0.5.18] — 2026-10-09 — Split with Terminal, terminals that stop answering, idle Claude sessions

### Added
- Terminals that stop answering are now noticed: if keystrokes get no reply from the terminal process for a few seconds, Exegol checks on it and shows "Terminals are not responding" with **Retry** (reconnects to the same terminal process, every session keeps running) and **Restart terminals** (last resort, after a confirmation: every live session ends, Exegol restarts and the sessions come back as crashed with their history, ready to resume). The banner goes away by itself once the terminals answer again. Keys typed during the stall are not re-sent. The log now records the stall, how long it lasted, the terminal process's CPU and memory, and when Exegol's own main process was blocked for over a second
- Split with Terminal: a pane's right-click menu opens a plain shell beside it, in the folder that pane works in: a shell's current folder, an agent's worktree, the folder of the file open in Files, or the project root. Cmd+Y (Ctrl+Shift+Y on Linux and Windows) does the same for the focused pane, or opens the shell in it when it is an empty pane; the command palette has "New Terminal in Split" and, on an empty pane, "Open Terminal Here"
- Quick terminal from the launcher: press T in an empty pane (nothing typed into a field) to open a terminal in the selected "Run in" folder; the Terminal button shows the key

### Fixed
- Claude Code sessions sitting at their prompt no longer show as running: a cleared session now reads as waiting for input at once, and a session started or resumed without a prompt, or a turn you interrupted with Esc, a minute later (when Claude sends its idle reminder). The idle reminder still never counts as a question, so dictation into an idle session keeps working
- A terminal closed while a mouse button was held in a TUI (vim, htop, Claude's mouse mode) no longer leaves "Cannot read properties of undefined (reading 'dimensions')" errors on every later click
- The quit log line now says how many agent sessions were open and how many were working, instead of calling every open session "working"
- A pane whose session was deleted (a closed shell, for example) showed "Cannot read properties of null" after a restart, and then "Failed to start"; it now goes back to the launcher. Since 0.5.17

## [0.5.17] — 2026-10-08 — Model roles and presets, sidebar views, HTML preview, dictation pauses music, title bar widgets

### Added
- Settings > Dictation > Overlay position: "Over the target pane" (default) or "Title bar", which always shows a recording as a one-line pill in the title bar
- Title bar widgets: the title bar now has a left and a right zone for status bar widgets (the center stays the project name). Settings > Bars (was Status bar) gives each widget one placement, hidden or a zone of either bar (the project widget stays in the status bar), with up/down to order it inside its zone. Nothing moves on update: your status bar stays as it was and the title bar zones start empty. The title bar's own buttons, the project name and the window controls stay where they are; widgets in it stay clickable while the empty space still drags the window
- Dictation pauses your music: when a recording starts, whatever is playing pauses (Spotify, Music, a YouTube or YouTube Music tab in the browser) and resumes when it ends (inserted, cancelled, failed or Exegol quit). Only what Exegol paused is resumed, and not if you played, paused, skipped or moved it meanwhile. On by default, in Settings > Dictation. macOS uses the system's Now Playing with no permission prompt; "Also control Music and Spotify directly" covers those two apps if macOS stops sharing Now Playing, and asks once per app for Automation access. Linux: any MPRIS player, through `playerctl` when it is installed
- Worktree work is saved before cleanup: when an agent in a worktree ends (and before the daily sweep checks a worktree), Exegol commits what is pending and pushes the agent's own branch, then tells you "Saved <alias>'s work to <branch> and pushed". It never commits ignored files, refuses likely secrets and files over 10 MB, never touches the default branch, never forces a push, and keeps the worktree whenever it cannot save. Settings > General > Worktrees turns it off
- Less disk left behind: once a day Exegol removes the hook, MCP and model settings files of sessions that no longer exist (session history is kept), and its own worktrees left behind (a missing folder's entry, or a worktree whose sessions were all archived over a day ago) when nothing in them is uncommitted, untracked, unpushed or ignored other than build output; a session you can still resume keeps its worktree, and any other worktree is kept. For developers, packaging ends by removing old build folders (keeps the newest two and the current version) and stale caches; `bun run clean:build` shows what it would remove, including agent worktrees whose PR merged or closed
- Files: HTML files get a Code | Preview toggle. The page renders with its CSS, images, fonts and scripts from the project folder, read-only and offline in its own isolated session: nothing outside the project's files loads, dotfiles such as `.env` and `.git` are never served, scripts stay off until you tick "Run scripts" for that pane, and a link to a website you click shows its host in a bar and only opens (in a browser pane or your browser, without its query and fragment) when you pick it there. Reload, or saving the file, refreshes the preview
- Launch Agent: "Model roles and presets" sets a second model per job for CLIs that take one at launch. Claude Code: an Advisor it consults at key decisions (`--advisor`; Opus or Sonnet, which count toward a subscription's limits; Fable is not offered because it bills usage credits) and a Subagents model; Codex: subagents and review models; OpenCode: plan agent and small-task models; Kilo: plan agent and subagents; Aider: editor model (turns on architect mode) and weak model; Goose: subagents; Droid: spec mode model. A pairing Claude Code would refuse (Fable or Haiku as advisor, any advisor under Fable) is flagged and not passed. Presets set the main model and the roles in one click: three built in for Claude Code (Opus plans and Sonnet builds with `opusplan`, Sonnet with an Opus advisor and Haiku subagents, Opus with Sonnet subagents) and your own with "Save as preset". A resume, a restart and a saved layout keep the roles; `opusplan` joins the suggested Claude models

### Changed
- Launcher model picker: in Combination every role (Advisor, Subagents, Plan agent, Small tasks...) is a dropdown like Main, with the suggested models and the ones the CLI lists for your account (OpenCode and Kilo Code fill them with provider/model ids), plus "Other" to type one. Claude's advisor only offers models it accepts. Presets sit in an even grid, the fields in two aligned columns with short labels (the flag or variable is in the tooltip), and Name has its own row
- Sidebar view selector: each view has an icon (the same as the collapsed rail) and only the selected one shows its name, so the three fit side by side; counts are in the accent color (amber while Needs attention has unread items). Cmd+Shift+B (Ctrl+Shift+Alt+B on Linux and Windows) moves to the next view and opens the sidebar if it was collapsed; the command palette has "Next Sidebar View" and "Show Agents / Projects / Needs attention in Sidebar"
- Dictation keeps recording when you switch to another app, so you can narrate what you see elsewhere; it only ends when you insert or cancel (the longest-dictation limit, now kept by the app itself so a background window cannot delay it, and "stop after a pause" still apply). While it records out of sight the menu bar (macOS) or tray shows "● REC 0:42". A hold-to-talk press cut short by switching apps keeps recording: press the shortcut again, or use Insert or Cancel. Back in Exegol, Enter inserts only while the pane the dictation started in still has the focus; in another pane Enter is that pane's, and Insert copies the text with the reason, as before
- Esc on a dictation with 15 seconds of speech or more copies the text to the clipboard ("Dictation cancelled, text copied") instead of discarding it
- Dictation overlay: the Insert and Esc keycaps sit in the top row next to Listening and can be clicked; the separate shortcut line and the Cancel and Insert buttons are gone. The footer shows where the text goes and a word count. Screen readers hear each finished phrase once instead of every streamed word
- Sidebar: one selector with three views, Agents, Projects and Needs attention, each using the full height and showing its count (Agents counts live sessions). Agents gets an "Active only" filter for the sessions working right now or waiting on you. Projects no longer shares the sidebar with a resizable split. The collapsed rail offers the same three views, and the view you pick is remembered
- The dictation overlay is easier to read: a recording pill with a pulsing dot and the time, live level bars in the accent color that glow while you speak and settle when you are quiet, larger transcript text with a soft caret while it waits for the next phrase, where the text goes as a chip (the agent's icon, its name and the project) and the shortcuts as keycaps on their own line. Error and microphone states have their own look. Animations stop with the system's reduce motion setting
- Launch Agent: YOLO ("skip this CLI's own confirmations") starts checked for new Claude Code sessions; a resume keeps what its session had
- Launch Agent: for a CLI with model roles or presets, the Model field starts with a choice, "Single model" or "Combination". Combination shows the presets as cards with what each sets ("sonnet main · opus advisor · haiku subagents"), then the main model and every role field, and "Save as preset"; Single model is the plain model select and clears the roles. The choice is remembered per CLI. Past-session chips also show the session's own name inside its CLI (Claude Code's /rename name or its AI title; Codex, OpenCode, Kilo, Devin, Droid, Gemini and Goose titles), for example "raven · X equal Dev"

### Fixed
- After reopening Exegol, the session in view (a Claude Code conversation, for example) is drawn whole again; it could stay half painted until you switched project and back
- macOS menu bar: Exegol's icon shows as its hexagon mark instead of a white square
- Dictation: the log says when Exegol loses or regains the focus during a recording, and which app took it, to track down an Esc that never reached Exegol
- Dictation: Esc in the main window also reaches the dictation through the main process while recording (it was missed live with the overlay open); an Esc that does not cancel now writes why to the log (phase, IME, open dialog; never the text)
- Esc in the Settings window, a floating pane or a browser page inside one now cancels a running dictation too (before, only the main window's Esc did). In the main window an open confirm or popover takes Esc first, and the next one cancels
- The dictation's Insert and Esc keycaps are set apart and look different (Insert in the accent color, Esc plain), so one is not clicked for the other
- Switching project, tab, section or view while dictating no longer throws the dictation card into the top-left corner: while its pane is off screen the recording shows as a one-line pill in the title bar, next to the project name and clear of the window buttons, and the card slides back over the pane when it is on screen again
- A suspended or stopped session's pane could turn into the empty launcher after a restart (the cross-project list of live sessions arrived first and the pane took the session as gone). Its Suspended / Resume view now stays. A pane already lost this way: the session is still in that project's launcher under recent sessions, and on the Dashboard with "Show all agents", both with Resume
- Files: switching to another project and back lost the file you had open. A files pane now keeps its open file, expanded folders, Code or Preview mode and the editor's cursor and scroll position, and they survive a restart too
- Long dictations scroll: the overlay's transcript stops growing after about six lines and keeps the newest words in view, for phrase-by-phrase and streaming models alike. Scroll up to reread and it stops following (a "Latest" button jumps back); a soft fade marks text above the view
- Launch Agent "Continue last" no longer fails on a folder with no previous session. It is hidden when the CLI has none there and when "isolated worktree" is on (a new worktree has nothing to continue); for a CLI Exegol cannot check it shows a note, and if that CLI exits at once with nothing to continue, the agent starts again fresh in the same pane, once, with a notice. Devin and Kilo Code are now checked through their own session listing, and OpenCode too (its sessions moved to a database in 1.x and were missed); Gemini sessions in its newer folder layout are found again
- "Continue last" for OpenCode and Kilo Code continues the newest session of that folder: their own `--continue` could pick another worktree's session, or outside git another folder's. Amp no longer offers it: `threads continue --last` reopens the account's last thread from any folder (past Amp sessions still resume by their thread id)
- Dictation into a Claude Code session that had been idle for a minute went to the clipboard instead of the terminal: Claude's "waiting for your input" reminder was read as a question. Only Claude's permission prompts, questions and input requests (forms, links, subagents asking) now mark a session as waiting on you, which also ends the amber dot on idle Claude sessions. Reminders already in the inbox are cleared, and sessions started before the update no longer block dictation either. When dictation copies instead of typing, the toast says why (waiting on a question, not running, or the focus moved)
- Droid: the model picked at launch now goes where Droid reads it (`sessionDefaultSettings.model` in the per-session settings file); it was written as a top-level `model`

## [0.5.16] — 2026-10-08 — Voice dictation, model manager and storage, safe Cmd+W with reopen, faster start

### Added
- Empty-pane launcher: Finder (Explorer on Windows, File manager on Linux) and Open in IDE buttons next to Terminal, Files and Git open the selected "Run in" folder, the root or a subfolder; the Run-in folders sit centered in the launcher's width under a "Run in" heading with a refresh button (finds folders and commands again), and past 12 folders get a filter and a "+N more" toggle
- Voice dictation, on this machine: press Cmd+Shift+Space (Ctrl+Shift+Space on Linux and Windows) to start and again to insert, or hold it while you talk; Esc cancels. The text goes only into the focused pane: pasted into a terminal (an agent or a shell) without pressing Enter (a setting can press it), typed into a browser page's focused field (never a password field, and only on the page you started on) or at the code editor's cursor; with nothing focused, or while an agent waits on a question, it is copied instead. Switching to another app cancels it. A small overlay over the pane shows a live waveform, the time and, with the Nemotron streaming model, the words as you speak. Audio never leaves the computer and is never saved. Settings > Dictation: shortcut, microphone status (a button to System Settings when macOS denied it), press Enter, longest dictation, stop after a pause, free the model after a while idle, and the history of your dictations (copy, delete, clear, kept 30 days or 500 by default). A Dictation mic button joins the status bar, on by default once the microphone was allowed. With no model downloaded, the overlay offers Parakeet v3 with its size
- Settings > Models: local speech-to-text models for the coming voice dictation. Each shows what it is best for, its languages, download and disk size, license and credit. Download (resumes after a dropped connection, checked against a pinned SHA-256 before it is unpacked), cancel, retry, delete and set as default. Parakeet TDT 0.6B v3 is the default; also Whisper large-v3-turbo, Nemotron 3.5 streaming, Qwen3-ASR 0.6B and Moonshine v2 (English, Spanish). Moonshine Spanish is non-commercial: it carries a warning and asks before download or set as default
- Settings > Storage: what Exegol keeps on disk (models, terminal scrollback, screenshots, logs, database, worktrees, browser panes, other) and the free space left. Open each folder, clear screenshots, clear old logs, delete a model, or clear one project's browser cache (cookies and logins stay). Worktrees are only shown, with a Show in Dashboard button to clean them from its Worktrees card
- More IDEs, and Exegol knows which ones you have: VS Code Insiders, Antigravity IDE, Sublime Text, Nova, IntelliJ IDEA, WebStorm, PyCharm, GoLand, RustRover, Neovim and Vim join VS Code, Cursor, Zed and Devin Desktop. Settings > General lists the installed ones first; the others are greyed with a "Get it" link to their download page. Files open at their line with each IDE's own syntax, and Neovim or Vim open in a new terminal tab
- Edit project can pick the IDE for that project ("Same as Settings" by default); Open in IDE, the pane toolbar and Cmd+click on a file path use it

### Changed
- Dictation with no speech model now lets you choose one instead of starting the Parakeet download: three recommended models (Parakeet v3, Whisper large-v3-turbo, Nemotron streaming) with size, languages, what each is best for and license, what happens next (download, the macOS microphone prompt, how to insert), a free disk warning when space is short, and progress with time left. A model already downloaded is offered with Use. More models opens Settings > Models
- Dictation shows text phrase by phrase with every model: Parakeet and Whisper transcribe each phrase when you pause, so stopping only waits for the last one. Enter inserts while the overlay is open (it never reaches the terminal or page below; an IME composition keeps its Enter), the overlay says where the text goes ("Inserts into lupus · claude-code (no Enter sent)"), clicks on it no longer do anything, and its border uses the accent color
- The speech model loads as soon as a dictation starts, while the microphone opens, instead of waiting for the first words. Downloaded models keep only the files dictation reads plus their license files; models already installed lose only their test recordings and READMEs
- Settings > Storage has tabs. Overview: what Exegol uses and the free space, a bar by category and the list with Open and Clear. Speech models: download, set as default or delete any model from here. Browser: each project's browser size, Clear cache keeps cookies. Worktrees: each one's size, project, branch and whether it has uncommitted changes, with Show in Dashboard to clean up. Other: what "Other" holds, its largest files and folders with sizes and Open. The last tab is kept while Settings stays open
- Windsurf is now Devin Desktop (renamed by Cognition on 2026-06-02): new name and the Devin mark; it opens with `devin-desktop`, or the old `windsurf` command, or straight from the app when neither is on your PATH. A saved "Windsurf" setting keeps working
- What's new is easier to scan: filter chips at the top (All, Added, Changed, Fixed, with counts) show one kind of change, each entry reads as a one-line headline that expands on click, and Expand all opens every entry
- Sidebar Agents: one card per project instead of one block per tab. The card shows the project and its Cmd+n number (click it to go back where you left the project); with several live tabs, each tab gets a small header (click to open that tab, the active one is marked) with its sessions under it. Dragging reorders projects, and your previous order is kept
- Status bar Resources reads as the whole machine: `CPU 61% · RAM 70%` with labels instead of a gear and "mem". Settings > Status bar can switch it to Values (`RAM 22.4/32 GB`). Its tooltip shows the machine's use, what Exegol and its agents use, and why high RAM only matters with swap

## [0.5.15] — 2026-10-06 — Agents in the browser pane, status bar widgets, Ctrl+Tab, queue and steer, undo a turn

### Added
- Follow-up queue and Steer: Queue in a terminal's toolbar or on a Dashboard Watching card holds prompts for the agent's next turn (typed when the turn ends, one per turn; removable until then). Your follow-ups go ahead of messages from other agents. Steer (Claude Code and Codex) interrupts the turn with Esc, waits up to 20 seconds for the prompt and types your message; a second Steer while it waits joins the first; if the prompt does not come back it stays queued and you are told
- Watch PR: a session's toolbar can watch its branch's pull request. Failing checks (with links), new review comments or requested changes, and merge conflicts are sent to the agent at its next turn and show in Needs attention, with caps so it never loops
- Undo a turn: after a Claude Code turn that changed files, the terminal toolbar shows "N files changed". It opens what that turn changed and offers Undo turn, which asks first, lists the files, and puts back only the files that turn changed. A file edited since the turn ended is left alone and named in the result; nothing is committed on your branch, and a safety snapshot in the Oplog makes the undo itself undoable
- Answer an agent's question without opening its pane: when it waits on a numbered prompt (Claude's "Do you want to proceed? 1. Yes / 2. Yes, always… / 3. No", Codex's approval), the Dashboard card and the attention queue show the question, what it wants to run and each option as a button. Exegol presses it only if that same question is still on screen
- Status bar: each CLI's plan usage, 5-hour and weekly with the time to reset, amber at 70% and red at 90%. Codex's comes from its own session logs; Claude's is read with Claude Code's login once you click "Show plan usage". The token count and platform that showed nothing useful are gone (tokens stay in Monitor)
- Status bar widgets: Settings > Status bar (or the bar's gear button) turns each widget on or off, puts it left, center or right and orders it, with a preview. On by default: project and branch on the left, agents in the center ("⚠ 2 need you · ▶ 3 working · 4 waiting"; click for the sessions in those groups with their project, time in state, queued follow-ups, PR problems and unread alerts, and click one to go to its pane), plan usage on the right. Opt-in: tokens and cost today, CPU and memory, CLI updates, Exegol update, unread alerts, the focused session (model, access mode, YOLO, worktree), git state (changed files, ahead/behind, PR), reconnect progress at start and a clock. A widget with nothing to show hides itself
- Agents can use the browser pane with you: through the Exegol MCP tools an agent lists its project's browser panes, opens a page (or "dev" for the running dev server), reads it (text and clickable elements), takes screenshots and reads the page's console errors and failed requests; in write mode it also clicks, types, presses keys and picks options. Running JavaScript in the page (browser_eval) is off until you allow it per project in Edit project. It only sees its own project's panes and only opens local hosts (localhost, 127.0.0.1, *.localhost) plus the hosts you list in Edit project > Agent browser hosts (`.local` names too, only if you list them). While it drives a pane, requests and navigations to other hosts are blocked, popups never open windows, and a banner says "<name> is using this browser" with Take over and Hand back. Agents are told never to type passwords, and Exegol refuses fields it recognizes as passwords (a safeguard, not a guarantee): at a login page, SSO, captcha or 401/403 it asks you, you get an alert that opens the pane, and it carries on when you click "Done, hand back" (handing back when it was not waiting tells it in a message)
- Ask agent in a browser pane's bar (when the project has live agents): pick the agent (the last one that used the pane by default), add a note and optionally pick a part of the page; it gets the URL, title, your note and the element at its next turn
- Exegol tools status: a plug in each agent's terminal toolbar and Dashboard card shows whether its Exegol MCP tools are connected (the tooltip says why not, and what it may do with the browser), plus an opt-in status bar widget "MCP: N/M"
- Cmd+L in a browser pane (or the floating browser) selects its address bar, ready to type a URL; Ctrl+Shift+L and Ctrl+Shift+R on Linux and Windows
- Links in terminals open inside Exegol: click a URL in an agent's or a shell's output and it opens in a preview pane beside the terminal (one per tab, reused for the next link). Click a file path (`src/app.ts:42:7`, `./foo/bar.tsx`, `~/notes.md` or an absolute path) and it opens read-only over the terminal at that line; images show as pictures and PDFs or documents open in their app. Only files inside the session's project and its worktrees become links. Cmd+click (Ctrl+click on Linux and Windows) opens the URL in your browser or the file in your IDE at that line, Cmd+Shift+click shows the file in Finder, and hovering shows what each click does. Scripts, apps, archives and web or location files are shown in Finder instead of opened. A bare domain needs `www.` or a path, so `install.sh` stays a file. Works on Dashboard cards too, opening in the project's workspace. The preview pane uses the project's browser session (your logins there) and the project's agents can drive it like any other browser pane
- Pane switcher: hold Ctrl and press Tab to see this project's tabs (most recently used first) with their panes: agents with their name and status, browser pages, files, git. Tab and Shift+Tab move, releasing Ctrl goes there, Esc cancels, a click picks one. Works from a terminal or a browser page

### Changed
- Cmd+2..9 and Cmd+0 (Ctrl+Shift on Linux and Windows) now always go to a project, never to a single tab: one number per project with live sessions (numbers set in Edit project first, the others in the sidebar's order), and the project opens on the tab and pane you left it on. The sidebar shows each project's number once. Inside a project, use Ctrl+Tab, Cmd+Shift+] / [ or Cmd+Option+1-9 for tabs
- Ctrl+Tab no longer steps to the next pane of the tab: a quick press goes back to the pane you used before (like Cmd+Tab between apps), holding Ctrl opens the pane switcher. Cmd+] / Cmd+[ still step through the tab's panes
- Each project's browser panes now have their own browser session, shared with that project's agents and no other project. On the upgrade, your existing cookies for local hosts are copied into each existing project once, so you stay logged in; when you add a host to a project's Agent browser hosts, your cookies for that host are copied into it; localStorage and IndexedDB do not move, so a site that keeps its login there asks you to log in again once per project
- How long a session has worked or waited survives an app restart (it is saved with each status change); before, every session read "waiting 0m" after a start
- CLI updates name every session they restart, with its project, in the notice; Restart to update and Update in a terminal's toolbar ask whether to restart only that session or all of the CLI's sessions, and list the others
- The CLI updates notice and the restart-scope question show those sessions as compact chips grouped by project instead of a scrolling list; past 16, a "+N more" chip lists the rest on hover
- Fewer stalls while agents stream: the Tokens tab scan no longer freezes the app (it reads the CLI logs in the background and skips unchanged files), and the worktree list, diffs, project search and logging no longer block the window
- Faster start with many live agents: reconnecting a terminal rebuilds its screen without re-reading its whole history as new output (which also re-fired old status changes). Git panes no longer ask GitHub for the PR every 15 seconds (once a minute, and right after a commit, push, or a PR created or merged from Exegol), and background refreshes pause while Exegol is not the app in focus
- Opening the app reconnects the sessions you were looking at first: the focused pane, then the rest of its tab, then its project, then everything else

### Fixed
- Cmd+W closes only what is on screen: on an empty tab it could stop a live session in another tab (after a launch finished in that tab, the focus stayed there). Every tab switch now moves the focus with it, and Cmd+W, Cmd+D, Cmd+., the status bar and dictation act only on the tab you see. The close confirmation says what closes ("Close tab api?", "Close pane besalt (claude-code)?"), lists each pane and what stops, has Cancel focused, and Esc or a click outside cancels; an empty tab closes without asking
- Closing never loses a session for good: closing a tab or pane that stops sessions shows a toast for 10 s with Reopen, and Cmd+Shift+T (Ctrl+Shift+Alt+T on Linux and Windows, or Reopen Closed Tab in the command palette) puts back the last 10 closed tabs or panes in their place. Agent sessions resume with their model, YOLO, access mode and name; a shell starts again in its folder; a CLI that cannot resume starts fresh and the toast says so
- Reopening Exegol with many live agents is much faster: each agent's history used to take 1 to 3 seconds to come back, one after another (27 agents took 33 seconds); now it is a fraction of a second each (about 5 seconds for 27 in a local test)
- Right after a reload, an agent pane no longer shows its screen garbled (lines split in two, wrong wrapping) for a few seconds: when the pane's size differs from the agent's last one, the pane stays on "Reconnecting…" until the agent has redrawn at the new size (at most 1.5 seconds)
- Git pane: the Changes diff showed staged edits too; it now shows only what is not staged. A file with staged and unstaged edits is listed under both, each with its own diff
- Git pane: renamed files show as `old → new`, and staging or unstaging one moves both paths (before, it passed the arrow text to git and failed)
- Git pane: a failed stage, unstage, commit or push, or a failed worktree delete, shows git's own error instead of doing nothing; Agent Ops no longer offers Undo on a worktree creation it cannot undo
- After an app restart, Claude Code, Gemini, Codex and Crush sessions show working and waiting again from their terminal title, as they do before the restart
- Agents in a worktree or pipeline folder of a project you trusted in Claude no longer stop on Claude's "trust this folder?" prompt
- Agents launched from an Exegol started inside another Claude session (a dev build in an agent's terminal) kept that session's markers, and Claude silently stopped saving their conversation; they start clean now
- A pane or Dashboard card that hits an error shows it in place with "Show it again", instead of blanking the whole window
- The commit message button (Sparkles) works without an API key, through your logged-in Claude CLI
- The CLI updates notice came back after restarting a single session from its pane (it counted the sessions behind); it now returns only for a newer version
- Scheduled tasks: cron jobs never fired (an invalid timezone option threw on every schedule). A run that hangs now times out (30 minutes, or the task's own limit), its agent and what it started are stopped, and it is recorded once as timed out; a new tick never starts a second run of the same task, and a run that finds every slot busy waits in a queue that survives a restart
- Monitor now counts Claude Code usage: Scan Logs read almost nothing from Claude's transcripts, so its cost showed near zero. Each reply counts once, cache reads and writes are priced, Claude and Codex sessions count for the project when run in its folder or one of its worktrees (others are left out), and a rescan of thousands of replies no longer stalls the window
- Opening the app with many live sessions: a terminal whose session was still reconnecting showed "Failed to start" until it came back; the app now reconnects several sessions at once, visible ones first, and a terminal says "Reconnecting" until its own session is back
- Opening the app: a terminal whose session had just reconnected stayed black and ignored typing until something redrew it (its screen was read before the session's history was loaded); it now shows its screen and takes the keyboard as soon as its own session is back
- Opening the app: the sidebar's Agents list stayed empty until every session had reconnected; it now lists them at once, each marked as reconnecting until it is back, with a "Reconnecting N sessions" note
- Switching projects: a project's own number (Cmd+n set in Edit project) opened its first tab with a live agent instead of the tab you left it on; it now shows the project as you left it. Coming back to a project also puts the focus back on the pane you last used there, not the tab's first pane

## [0.5.14] — 2026-10-02 — Projects view and sidebar order, terminals that close cleanly

### Fixed
- Cmd+R with a browser pane focused reloads that page instead of all of Exegol (in the floating browser, its page); elsewhere it still reloads the window
- Closing a terminal (pane, tab, Stop, a pipeline step) now also ends what it started: a dev server that ignores the hangup, a job sent to the background or a prompt plugin's worker kept running after the terminal was gone
- A terminal closed in a way its window did not see (its session deleted elsewhere) stayed in the sidebar as running and left a tab that loaded nothing; every window now hears that it ended. A finished shell also closes its tab when nothing else is in it, in whichever project it is, not only the one on screen

### Changed
- Edit project > Keyboard shortcut lists who has each number now (kept by choice, or given to a project for its live tab, or free), and what this project has while on Automatic, so you know which one you take it from. The sidebar's auto order follows the change
- The close confirmation names each pane and what closing it does: the agent it stops, the terminal and the command it stops (or that it sits at its prompt), the browser's site, the file with unsaved changes
- Sidebar Projects order themselves: the ones with a Cmd+n first (Cmd+2 to Cmd+0), then the others with something live, then the rest alphabetically. The arrows button next to + switches to ordering by hand (drag), as before
- The Projects view shows each project with its own icon and colour, what is live now (agents working, waiting for you, idle), its shortcut number and its group; the path is shortened, the full one is in the tooltip
- The Projects view opens over your workspace and has a Back button (and Esc) that returns to the project or Dashboard you opened it from; terminals are not reloaded
- Sidebar project tree: each tab lists every pane it holds with an icon (the launcher too); a shell is named by where it runs, says what it runs right now and pulses only then, instead of showing the command it was opened with long after it exited. The FILES list under the project is gone (files open in a Files pane)
- The + launch menu next to the branch lists agents in two columns and stays inside the window

## [0.5.13] — 2026-10-01 — Cmd+V images in every CLI, sturdier terminal host, floating browser address bar

### Fixed
- Cmd+V with an image attaches it in every CLI that reads the clipboard itself (Codex, Gemini, Antigravity, Devin, OpenCode, Amp, Kilo Code, Crush, Droid, as Claude already did); Aider and Kiro get their /paste command typed in; Goose still gets the image's file path
- Settings > CLIs says which CLIs are not installed on this machine, with their install command; a launch is never refused for a CLI the launcher offered (they now check the same way)
- Sessions started before 0.5.10 never offered Restart to update after their CLI updated (their version was not recorded); they are now compared by when the CLI was installed
- Clear Terminal also forgets the session's history, so reopening the app no longer brings the cleared output back
- Reopening the app no longer makes a terminal answer old questions the shell asked (cursor position, colours, device attributes) into the session
- A shell that asks for the terminal's device attributes while the app is closed (fish does) gets an answer instead of waiting ~10s
- Terminal output with accents, emoji or other non-ASCII text no longer trips the output buffer limit early, and when the app reads output slower than the terminals write it, the terminals wait instead of the terminal host growing memory without bound
- Large messages to the terminal host are read in linear time and with a size limit
- Starting the app never stops an unrelated process that happens to reuse the old terminal host's process id: the app no longer kills the terminal host by process id at all; a replaced terminal host exits by itself

### Changed
- Floating browser: same address bar as the pane (type a URL, open in your browser, DevTools, the size picker), with Sizes next to it
- Terminal toolbar: Restart is always there (the CLI starts again and resumes the conversation, with the same model, YOLO and mode); the repo link shows only the GitHub icon
- What's new: when an update brings several versions, the newest is open and the earlier ones are folded (with how many changes each has); click one to read it
- Terminal sessions restart once after this update (the terminal host process is replaced)

## [0.5.12] — 2026-10-01 — Installed CLIs and their icons, project layouts, browser sizes

### Added
- Launch Agent: the model is a dropdown that says what you get by default (the CLI's own setting) and lists the suggested models and the ones your account has (from the CLI); "Other" opens a field to type any id
- Browser pane: show the page at a device size (Desktop 1440, Laptop 1280, Tablet 768, Mobile 390, or sizes you add: "Add a size..." takes W×H and a name and keeps them) from a picker in its address bar, like Chrome's device toolbar; the page lays out for that width, a smaller pane scrolls, and the pane remembers the size. The floating browser has the picker too, opens at the pane's size, and "Sizes" shows the page at up to four sizes side by side (the first leads, the others follow its page; design mode and QA work on the first)
- Project layouts: right-click a project > Layouts... to save its current tab under a name (pane shapes, sizes, a browser's page, a file, and what each terminal runs: a shell, or an agent with its model, YOLO and access mode), then open it in a new tab or over the current one. Terminals and agents start again as they were. Layouts saved from the tab bar stay global, and now restart their terminals too

### Changed
- Exegol checks which agent CLIs are actually installed (on your PATH). The quick launchers (empty pane, tab bar, + menu, parallel spawn) offer only those; Launch Agent lists the rest under "Not installed", and picking one shows its install command, a button to run it in a terminal and Check again, instead of launching a pane that only says "command not found". The install and update commands follow your OS (macOS, Linux, Windows), from each vendor's docs; where an OS has no native install (Amp on Windows) it links the guide
- Agent icons are each CLI's own mark: Codex no longer shows the OpenAI logo (it was mistaken for OpenCode), and Devin, Aider, Goose, Amp, Kiro and Antigravity show theirs instead of letters; Gemini CLI, Crush and Droid have their current marks

### Fixed
- Browser pane: switching projects (or anything that reopens the pane) took it back to its start page; it keeps the page you navigated to, also after floating it. A page change no longer takes the cursor from the pane you are typing in, and a new pane no longer reloads on every route change
- Cmd+V with an image in a Claude Code terminal attaches it the way Ctrl+V does ("[Image #N]") instead of typing a temporary file path; other CLIs still get the file path
- A terminal shown again (switching project or tab, or after restarting the app) lost its CLI's modes: the mouse wheel did not scroll Claude, and paste and cursor keys could misbehave, until a window resize. Its screen is now restored together with the modes the CLI had turned on
- Restart sessions (CLI updates) started the session twice: the two processes fought over one conversation, one died, and the pane could land on the dead one, so nothing seemed to happen. A session now resumes once whoever asks (restart, pane, Dashboard card), and a toast says when the restart starts or fails

## [0.5.11] — 2026-10-01 — Linux fixes, bypass kept on resume, closed pins

### Fixed
- Linux with bash 5.3 or newer (Fedora 42+): every agent and terminal died at once with exit code 2 (bash rejects `--rcfile` after `-i`); they start again (reported by Rigo)
- Linux AppImage: it adds itself to the app menu (and takes exegol:// links) on launch, so it can be opened again after closing; the `exegol` CLI installed from it keeps working after a restart
- Linux .deb: the menu icon shows in every size (KDE showed none), the files are named `exegol-desktop` instead of `@exegoldesktop`, and software centers (Discover, GNOME Software) get a description, homepage and category
- Bug reports from Linux said "Darwin" for the OS
- Closing a session from its project left its Dashboard pin as a black terminal with no Resume (a sync already on its way brought the closed session back as live): a closed session stays closed and its pin goes away
- A CLI typed by hand in a terminal with `--dangerously-skip-permissions` (or another CLI's YOLO flag) or `--model` keeps them when it is suspended and resumed, or restarted onto an update; the resume used to start it without bypass

## [0.5.10] — 2026-10-01 — CLI updates, models in the launcher, Linux keys, close confirmation

### Changed
- Linux (and Windows): the app's shortcuts use Ctrl+Shift instead of Ctrl, so they work with the cursor in a terminal (Ctrl+letter stays with the shell: Ctrl+C, Ctrl+D, Ctrl+W); macOS Shift/Option variants are Ctrl+Shift+Alt. Every label (welcome tour, shortcuts list, menus, tooltips, badges) shows the keys of your platform instead of Cmd

### Added
- Closing asks first: Cmd+W, a pane's close button, the pane menu's Close and a tab's close button show what would end (the agents it stops, terminals, unsaved file edits, or just the pane) and wait for Close (Enter) or Cancel (Esc). Only empty panes close straight away
- CLI updates on startup: once Exegol has loaded, a notice lists the CLIs in use that have an update (installed → newest) or sessions still on an older version; Update and restart runs the updates in one visible tab and restarts each session once the new version is installed and its turn ends, resuming the conversation with the same model, YOLO, access mode and name. Later hides it until something newer shows up. The toolbar's Update does the same for one CLI
- CLI updates per session: when a newer version of an agent's CLI is installed (Claude, Gemini and Droid update themselves), its terminal toolbar offers **Restart to update**: the CLI restarts on the new version and the conversation resumes in the same pane, after the current turn if it is working (or Now). When a newer release is out but not installed (Claude Code, Codex, Gemini, OpenCode, Amp, Kilo Code, Crush, Aider), **Update** runs the CLI's update command in a new tab where you can answer its prompts
- Launch Agent: pick the model and give the session a name. Every CLI that can take a model per session gets the field: by flag (Claude Code, Codex, Gemini, Antigravity, Devin, Aider, OpenCode, Kilo Code), Amp by its mode (smart, rush, free), Goose through GOOSE_MODEL and Droid through a settings file for that session only; Crush and Kiro only take one from their global config. Suggestions come from the CLI itself where it can list them (Codex, Antigravity, Devin, OpenCode, Kilo Code); any id can be typed. A resume or a restart onto an update keeps the model, like the name, YOLO and access mode
- Linux (and Windows): Ctrl+Shift+C copies the terminal selection
- Esc closes the Settings window and a floating (Picture-in-Picture) window, unless a field, menu or dialog has the key; a floating terminal with the cursor in it keeps Esc for the CLI. Off macOS, Ctrl+Shift+W closes them too

### Fixed
- Watching: a pinned session resumed from Launch Agent (a past session, or a Claude session picked by name) keeps its Dashboard card, font included, instead of leaving the card on the ended session
- A terminal that was hidden (another tab) while its CLI kept drawing, like Claude's spinner, came back with lines drawn over each other and no spacing until a resize: it now redraws from the session's real screen
- Cmd+V with an image in the clipboard pastes it into the terminal again (Claude gets its file path); it only worked from pinned cards, and Ctrl+V only because Claude reads the clipboard itself
- The pane menu no longer shows a shortcut for Equalize Splits (it had none)
- A split pane's drag handle is easier to spot: outlined in the accent color on the left edge, and back in the pane's hover icons at the top as well

## [0.5.9] — 2026-09-30 — Keyboard navigation, shortcut slots, welcome tour

### Added
- Welcome tour for new users after the first-run setup: what Exegol does, projects and agents, layouts, terminals, supervising, git, help; skippable, reopen it from the command palette
- Edit project: a keyboard shortcut (Cmd+2..9 or Cmd+0) the project keeps; the other live tabs fill the free numbers, and tabs whose sessions are all pinned (already on the Dashboard, Cmd+1) go last. Cmd+0 is the ninth slot. Removing a project frees its number
- Sidebar Projects: a project shows the Cmd+n that jumps to its live tab, as its Agents group does
- Keyboard navigation puts the cursor where it lands: Cmd+2..9, Cmd+Option+1..9 and Cmd+Shift+[ ] focus the active pane's terminal, ready to type (Send to as well); Cmd+] / Cmd+[ move to the next or previous pane of the tab
- Terminal pane menu: Clear Terminal wipes the screen and scrollback and sends Ctrl+L, so the shell or CLI redraws clean (the history comes back after a reattach until the next PTY sidecar update)

### Changed
- A split pane's drag handle sits on its left edge on hover, apart from the action icons on the right
- Ctrl+Tab / Ctrl+Shift+Tab move between the panes of a tab instead of cycling tabs (tabs: Cmd+Shift+[ ]), also from inside a terminal (it no longer types a Tab or flips Claude's mode)
- Reset Zoom moves to Cmd+Shift+0 (Cmd+0 is a live tab slot)
- Sidebar Agents: a switch between the live agents and Needs attention (its count turns amber with something unread); the list shows every live agent again, the ones waiting on you marked, and the pick is remembered

### Fixed
- Browser design mode and QA recording: send only to live agents (no shells), by session name, as one paste that is submitted; Copy is a visible button and confirms with a toast
- Sidebar Agents: dragging a group shows a line where it will land (above or below the group under the cursor)
- Right-click menus (panes, files, projects, groups, agents) open upward or to the left when there is no room below or to the right, instead of falling off the window
- Trackpad scrolling in fullscreen TUIs (Claude) no longer needs repeated swipes: xterm's trackpad damping is undone while the TUI tracks the mouse; a mouse wheel and the terminal's own scrollback keep their speed
- Sidebar Needs attention cards no longer overflow: name, reason and time on the first row, the project on the second, and the hover actions float over the card instead of taking its width
- Watching: a pinned session is a plain mirror again (0.5.8 sized the session to the card, and switching between the card and its pane left Claude's lines overlapped); fitting the session to the card is opt-in per card
- Terminal "Send to" shows only while text is selected, lists live agents only (no shells) grouped by project with their session names, and pastes the selection into that agent without submitting it (a multi-line selection is one paste), then takes you there

## [0.5.8] — 2026-09-29 — What's new on update, agent message threads, accessibility

### Added
- Dashboard: an agent card shows its messages with the other agents (who, what, and whether it was delivered or read)
- Updates show what's new: the release notes of every version since yours, with their dates, from the update button (opens by itself after Check for updates), and once after installing

### Changed
- Sidebar: Projects sits at the bottom, above the reference sections, and its height is yours: drag the line above it (double-click fits it to its projects again); Agents fills the rest

### Fixed
- Accessibility: every icon-only button and unlabeled field has a name for screen readers, tabs, sidebar rows, toasts and dashboard cards are real buttons (keyboard works, no button inside a button), and a tab's close button shows on keyboard focus
- Terminal Files: a file opens over the terminal instead of in a new tab, Esc closes it (then the panel) before the CLI sees it, and the panel shows one Files header
- Sidebar: dragging an Agents group now reorders it (and Cmd+2..9 with it); grab it from anywhere, a click still jumps to it

## [0.5.7] — 2026-09-29 — Terminals that become agents, tabs with session names

### Added
- A CLI started by hand in a terminal (any agent CLI) turns that terminal into the agent: its name, rename, status, attention, Watching and Dashboard; when the CLI exits the terminal stays at its prompt with a Continue button
- A session pinned to Watching opens sized to its card at font 13 (A−/A+ adjust it)
- Agent tabs show the session's name once it has one ("lupus") and the CLI's icon, as the sidebar does
- Add project shows the icon step: images found in the folder, or a built-in icon and color

### Changed
- Exegol is now MIT licensed
- After an update or restart, each terminal appears as soon as its own session is back instead of waiting for all of them

### Fixed
- Agent terminals scroll with the wheel again in fullscreen TUIs that handle the mouse (0.5.6 blocked it along with the ↑/↓ it meant to stop)
- Edit project: an image found in the project and a built-in icon/color exclude each other; picking one clears the other's selection
- Changing the terminal font no longer leaves visible terminals on the slow renderer until they are hidden and shown again
- Resources and Tokens showed `\u00b7` instead of a dot

## [0.5.6] — 2026-09-29 — Linux packages

### Added
- Linux: an AppImage and a .deb are built for every release

### Fixed
- Linux: Settings and floating windows have the system frame (they had no close button), memory and disk report real usage, the login shell falls back to bash, and the Doctor warns about a missing keyring or `lsof`

## [0.5.5] — 2026-09-29 — Clean first launch after updates, update button, files beside the terminal

### Added
- New projects take their app icon automatically (found once and kept); existing ones get it on the next launch
- Terminal toolbar: "Files" opens the project files beside the terminal to look or drag a file in, and closes again without changing the layout
- Edit project: a Save button; app icons are found in Electron, Expo/React Native, Android, Flutter and Tauri projects too
- Title bar: check for updates, see the download and restart to install from one button

### Fixed
- Scrolling over a fullscreen agent (Claude with "tui": "fullscreen") no longer types ↑ and recalls the last message
- After an update or restart, terminals show their session at once (they could stay blank until touched) and the sidebar counts every project's sessions
- The notifications panel opens inside the window instead of past its left edge
- First-run setup: the API keys step fits the window, and the last step lists the shortcuts to start with

## [0.5.4] — 2026-09-29 — Notarized build, quit guard for open sessions, setup wizard in steps

### Added
- Terminals: Option+←/→ move by word and Option+Backspace deletes a word (a plain shell printed "D")
- Doctor and setup wizard: each agent CLI shows its installed version and the vendor's install or update command to copy; Kilo Code's new `kilo` binary is found and launched

### Fixed
- The macOS build is notarized: a downloaded DMG opens without "Apple could not verify Exegol"
- First-run setup: six short steps (agent CLIs and system checks apart) that fit the window, show which step you are on, and fold the CLIs you have not installed into one optional line
- Quitting asks first whenever an agent session is open, not only while one is working, so an automatic macOS logout no longer closes Exegol unattended
- Sidebar tab groups: drag to reorder works, the group on screen is highlighted and blinks after a Cmd+2..9 jump; ⌘1 aligned right

## [0.5.3] — 2026-09-28 — Sessions that survive restarts, files you can search and edit, Cmd+1..9, a full audit

### Added
- Cmd+1 opens the Dashboard and Cmd+2..9 jump to the tabs with live sessions; the sidebar groups sessions by tab with their shortcut, and groups can be dragged to reorder
- After a system restart, the sessions that were open resume by themselves in their panes
- While agents are working the Mac does not idle-sleep, and quitting Exegol asks first
- Bug reports include the developer console of Exegol's windows (redacted), with a "Copy console" button
- An agent started by hand in a plain terminal (claude, devin, agy...) is recognized and shows its icon
- Launch Agent: resume a specific Claude Code session in the folder, listed by its /rename name
- Terminal and browser panes: a button to add the other one beside it, to the right or below
- Sidebar: a pause badge on projects with suspended sessions (also on the collapsed rail); the running count leaves them out
- Terminal toolbar: a link to the repo on GitHub/GitLab, opened in a browser pane beside the terminal or in your browser
- Files: search file names or text across the project and its subrepos (a text hit opens the file at the line), and edit text files with Save / Cmd+S, a warning if the file changed on disk, and a prompt before leaving unsaved changes
- Projects can have their own icon and color (right-click → Edit name, icon and color): the app's favicon or icon found in the repo or any of its subrepos, or a built-in icon, shown in the sidebar, the icon rail, the title bar and the project chips
- JSON and JSONL files open as a collapsible tree (Code/Tree toggle, like the markdown preview)
- Files right-click menu: open with the default app, reveal in Finder, copy path, rename

### Changed
- Recent Sessions show the project and a readable task; the Dashboard groups ended sessions by day, collapsed, without the red cards
- Switching a project's tabs by number is now Cmd+Option+1..9
- Sidebar: Recent Sessions and Activity join Prompts and Resources at the bottom, so Agents and Projects get the space; each list scrolls on its own with a thin scrollbar
- Tooltips across the app use Exegol's own style and appear faster, instead of the native macOS ones
- Faster startup: the code editor (~8 MB) loads when a file is opened instead of at launch, and the startup bundle is 14% smaller; busy-agent spinners no longer re-render the app several times a second; port detection runs one scan for all projects
- Sidebar: Agents and Projects scroll separately with their headers always visible (a long agent list pushed Projects and its + out of view), and collapsing leaves an icon rail with the Dashboard, each project with its running count and an attention dot, Add project and Settings
- Launcher: Terminal, Files and Git act on the selected folder chip (they always opened the project root); Browser stays under the agents

### Fixed
- Settings: the global hotkey is recorded by pressing it and never left unregistered; custom CLIs can be renamed and given a command; CLI changes reach the main window at once; the shortcut lists match the real shortcuts
- Links in Settings and floating windows open in your browser instead of an app window
- Uninstalling a project skill no longer removes the global one of the same name, and asks first
- With two browser panes, QA replay, Design Mode and screenshots act on the right page
- Project sections (Tasks, Knowledge, Pipelines) no longer carry state into the next project
- Pipelines "Run without worktree" works; deleting a pipeline asks first; editing a prompt shows it
- File search works in a worktree; Smart Git no longer offers "Create PR" on main
- Command palette reaches agents in any project and closing a pane stops its agent, like Cmd+W
- Token summary cards follow the chosen range; QA "Run" works without focusing the browser first
- Resources: Disk read the read-only system volume (2%) instead of your data; each metric now says what it is of and how much is Exegol vs the agents
- Resume from the Dashboard now updates a pane in another project (it kept showing the old session)
- A session lost before its history was saved (system restart) now offers Resume instead of a dead "No history available"
- Terminals no longer go blank when the window moves to another display (GPU process restart)
- Sessions no longer inherit Exegol's own EXEGOL_* variables (a dev build started from an agent terminal passed that agent's MCP token on)
- A narrow sidebar truncates project names instead of hiding the counts, badges and the "+" to add a project
- Renaming a project or group no longer leaves the sidebar shifted sideways until a reload
- A dropped network request no longer shows "Update error: net::ERR_FAILED" in the title bar; the next check retries it
- Bug reports are about 4x shorter: repeated log lines are folded into "(xN)" and timestamps shortened, and per-tool-call events are no longer logged
- File search from the renderer could read any folder; its root must now be inside a project
- Browser port chips: a port the page cannot reach turns red (it stayed green up to 30s after the server stopped), and a green chip has a stop button on hover for a server left running after its terminal was closed
- Files: images and PDFs open as themselves (they showed as garbled text), other binaries and very large files offer the default app; the viewer's Close was hidden under the pane's buttons (now on the left, Esc closes); New File no longer overwrites an existing file with an empty one

## [0.5.2] — 2026-09-24 — YOLO on resume, CLI flags, sidebar by tabs, daily fixes

### Added
- Monitor → Resources lists every dev server and port your processes listen on: the project it runs in, the Exegol terminal that started it (click to go there), uptime and port conflicts. A server left behind by a closed pane shows "no terminal" and can be stopped from the list
- Dropping a file from Finder onto a terminal pastes its path
- Each project in the sidebar has a Files section: browse the folder, create, rename or delete files, drag one onto a terminal; a click opens it in the workspace's Files pane
- The launcher's "Run in" row: a chip per project folder that is its own git repo or package (a workspace of repos had nothing to run at its root), each with a terminal already in that folder and its commands, `convex dev` included when the folder uses Convex; pin the ones you use
- Mute a session to keep it running but out of Needs attention and notifications, or Suspend it to stop it quietly and Resume it when you come back to the project (terminal toolbar, or right-click it in the sidebar)

### Changed
- Needs attention shows each session's project next to its name ("ember" alone didn't say which project was waiting)
- Sidebar shows each project the way its workspace is laid out: every tab with its panes (agents
  by their name, the shell, the browser's address), then worktrees, then agents not open in any
  tab. The branch and dev-server port share one line; nothing is listed twice
- Clicking an agent in the sidebar goes to its own pane (or opens it in a new tab); it used to
  replace the first pane of the active tab

### Fixed
- Resized panes keep their size when you switch projects and come back (every split went back to the middle), and Equalize splits now actually moves the dividers
- The sidebar and Dashboard no longer show garbled text under a TUI agent (Devin, OpenCode): a status bar or box border scraped as the agent's current step is ignored
- A terminal (shell pane) survives an app restart again: Exegol deleted every shell at startup and then killed its still-running process as an orphan, so a `pnpm dev` died each time. If the shell cannot come back (the Mac restarted), its pane opens a fresh terminal in the project folder
- From the 0.5.2 review: with fish as your shell, a project with a `beforeAgent` hook no longer fails to start its agents; Re-launch keeps the YOLO choice too (not only Resume); a pipeline step whose agent finished while the app was closed is judged on Resume instead of run again
- Changing the theme recolors open terminals in place instead of rebuilding every one of them (and re-replaying each session). Switching between Dark and Dark Black now reaches the terminals too
- The global hotkey and the Dock icon bring the window back after you close it (the hotkey stopped working; the Dock did nothing while a floating or settings window was open)
- Resuming a pipeline after an app restart continues with the step's agent that is still running, instead of starting a second agent on the same worktree
- A failing `beforeAgent` lifecycle script no longer stops the agent silently: it runs, the terminal says it failed, and the agent starts anyway. For CLIs that take their prompt on stdin (Gemini, OpenCode, Kiro...) the CLI never started at all when a `beforeAgent` was set
- Stopping an agent records it as stopped, not as failed or completed (the kill's exit code decided it), and no longer fires a "failed" notification
- YOLO survives a resume: resuming used the bare CLI command and dropped every configured flag,
  so a session launched with `--dangerously-skip-permissions` came back asking for permission.
  The per-launch YOLO choice is now saved with the session and reapplied
- CLI flags checked against each CLI's `--help`: Codex YOLO is `--dangerously-bypass-approvals-and-sandbox`
  (`--full-auto` no longer exists and made Codex exit); YOLO added for Gemini, Antigravity, Devin,
  OpenCode, Amp, Kilo Code and Droid; Devin continues with `-c` (`-r` opened a picker); Gemini
  resumes with `--resume latest`; Kilo Code and Amp can resume; Crush no longer offers a resume it
  does not have

## [0.5.1] — 2026-09-24 — Fixes from the first days on 0.5.0

### Fixed
- Sessions killed by a restart or shutdown come back where you left them. Exegol keeps each Claude
  session's id (from Claude's hooks), and for sessions that died before it had one, Resume finds the
  agent's own conversation in the CLI's history (Claude Code, Codex, Gemini, OpenCode, Droid)
  instead of reopening the project's latest one. Ended sessions have a Resume button on the
  Dashboard too (fleet cards and pinned cards)
- No more "Token limit approaching" banner: it matched any line mentioning "context window" (a
  resumed Devin session hit it in 10 seconds) and "Continue with new agent" spawned successors that
  tripped it again. The automatic handoff is gone; CLIs compact their own context and the session
  you have stays the one you use
- "Needs attention" (and the dashboard, toasts and the attention hotkey) opens an agent that has no
  pane in a new tab; it did nothing before
- A new browser pane opens the project's running dev server (the port `pnpm dev` is listening on)
  instead of always :3000. Running-port detection never matched anything
- Bug reports no longer carry GitHub cookies: the updater logged a 404's full response headers

## [0.5.0] — 2026-09-22 — Waves 1-3 consolidated, daily-readiness fixes

First release since 0.4.4. Groups the three unreleased batches below.

### Bug reports (T196)
- Bug button in the title bar: describe the problem, review the redacted diagnostics, and file a
  GitHub issue (or copy them / open the logs folder)
- Crashes and errors from every process now reach the log files, including the terminal sidecar

### Dashboard watch list (T194)
- The Dashboard is its own view over the workspace (no project selected while it shows); with
  sessions pinned it shows only them, "Show all agents" brings back the fleet
- Pin sessions from any project ("Watch") and work in them from the Dashboard: each is a live,
  interactive terminal mirror that never resizes or disturbs the original session
- Full-height cards, 1-3 per row, up to 6 open; collapsed sessions stay in their row as vertical
  strips; drag to reorder; a session waiting for input opens in place; "Open" jumps to its pane
- Terminals: a pane no longer gains rows forever after a reattach, mount and drag send one resize,
  and switching projects no longer makes CLIs redraw
- "Resume" with no prior conversation starts a clean session instead of failing
- Watch cards: A−/A+ text size and "fit session to card" so side-by-side sessions stay readable;
  the pane takes its size back when you open it
- After a restart, terminals come back at their real size instead of a reflowed 120x30

### Pre-build audit fixes
- Undo works in the packaged app; tray icon ships; worktree archive hook runs
- A queued agent message can no longer type into a permission dialog that was redrawn
- Undo refuses when it would drop uncommitted work, later commits, or a worktree agent's base
- Shared worktrees are not removed while another agent uses them; resume keeps the access mode
- Pausing a pipeline holds it; pipelines take a task description
- Removing a project asks first and stops its agents; file delete refuses project roots and .git
- `gh`/`git` find Homebrew when launched from Finder; Git diff refreshes after agent edits
- Settings no longer revert changes saved from other screens

### Daily-readiness fixes (2026-09)

Details: `docs/TASK_COMPLETED/2609.md`.

### Fixed

- **Pipeline evidence** survives the agent committing: the evaluator gate and evidence report
  now see committed work (T184.1, PR #115).
- **Database init failure** shows an error dialog and exits instead of leaving the app running
  with no window.
- **Shortcuts**: Cmd+D, Cmd+Shift+D and Cmd+. (split, split vertical, stop agent) and their
  command-palette entries work; the shortcuts list matches the real bindings.
- **Sidebar Prompts link** opens Prompts & Skills; the empty Schedulers sidebar section is gone.
- **Prompt "Use"** pre-fills the spawn dialog.
- **Settings that did not save or apply**: Ollama URL and model, the global hotkey (re-registered
  on change), the "In-app toasts" toggle, and the custom IDE path from the pane toolbar and
  Cmd+click.
- **LLM scoring** results are stored (the tier-3 write failed every time).
- **Faster startup**: the window no longer waits on a login shell for PATH detection.
- **Less UI churn**: repeated agent status updates no longer re-render every pane several times
  a second.
- **Attention text, final output and scoring** read the latest session output (the scrollback
  buffer kept the first 1MB instead of the last).

### Wave 2: signal, knowledge, evidence, undo, surface (2026-07)

17 tasks landed across 4 parallel worktree groups (PRs #40–#50, each review-fixed
before merge). Source: `docs/RESEARCH/COMPETITIVE_REVIEW_2026_07.md` +
`docs/TASK_COMPLETED/2607.md`.

### Added

- **Deterministic agent status** (T123). Claude Code hooks emit OSC-777 signals
  into the PTY (via `/dev/tty`); a byte-level FSM (Rust + JS mirror) turns them
  into precise `working / attention / turn` events. Output scraping remains the
  fallback for other CLIs.
- **Desktop notifications + Attention Inbox** (T124/T141). "Agent needs your
  attention" (with the pending question), finished/failed alerts, TitleBar
  attention queue with unread badges and `Cmd+J` jump-to-agent.
- **Hybrid memory search** (T125). FTS5 keyword ranking fused with Ollama
  embeddings via Reciprocal Rank Fusion; degrades gracefully to keyword-only.
- **Memory salience v2** (T126). Facts decay with a 30-day half-life, reinforce
  on re-observation, and supersede (never overwrite) on contradiction.
- **Progressive-disclosure skills** (T127). Agents get name+description pointers
  (~100 tokens/skill) and read the full SKILL.md on demand; `always: true`
  frontmatter inlines critical skills.
- **Project Knowledge Node** (T140). Opt-in `.exegol/knowledge/` per repo:
  committed PROJECT.md brief, gitignored auto-DIGEST.md, MEMORY.md bridge
  synced from the memory store, and a managed pointer block in AGENTS.md/CLAUDE.md.
- **Exegol MCP server** (T145). Agents query/update memory and knowledge
  mid-session (`memory_search` / `memory_save` / `knowledge_get`) over a
  token-authenticated local socket; read/plan agents are write-gated server-side.
- **Oplog v2 — per-turn undo** (T129). Git-tree snapshots on a hidden ref per
  pipeline step, with agent attribution, safety snapshot before every restore,
  and cross-worktree restore protection.
- **Pipeline Evidence** (T130). Per-step score badge, AI diff summary, diff
  collapsible, and a one-click markdown run report for PR descriptions.
- **Evaluator gate** (T88v2). Pipeline steps can gate on N two-pass judge calls
  with a score distribution and ship/hold/retry policy; retry feedback loops
  back into the next attempt.
- **Race mode polish** (T131). "Promote & Clean" removes loser worktrees and
  branches safely: dirty losers prompt, live agents refuse cleanup.
- **First-run onboarding wizard + Doctor** (T148). CLI detection (login-shell
  PATH), API key setup, first project — reusable health check in Settings.
- **Resource hardening** (T143). Per-agent memory metrics in Monitor, xterm
  disposal fixes, and a global ring-buffer cap with real LRU eviction to disk.
- **Cost dashboard + budgets** (T147). Cost per agent/run/day, editable price
  table, and 80%/100% budget alerts through the notification bus.
- **Project groups** (T146). Sidebar folders with color/icon/collapse and drag
  & drop — purely visual, paths unchanged.

### Database

- 3 new tables (`budgets`, `budget_alerts`, `project_groups`) and 3 new memory
  columns via per-group migration sets (`db/migration-sets/`).

### Wave 1 (May 2026): stack optimizations, parallel multi-agent, settings window

Big batch of work landed in May 2026 across 5 parallel worktrees (Wave 1+2)
plus T120 settings window. Source: `docs/RESEARCH/TERAX_STACK_REVIEW.md` +
`docs/TASK_COMPLETED/2605.md`.

### Added

- **Settings as a separate window** (T120). `Cmd+,` now opens settings in its
  own `BrowserWindow` so you can tweak themes / API keys / fonts while still
  watching agent output. macOS App menu gains a `Preferences…` item. Tab
  deep-links available via `window.api.settings.open(tab)`.
- **Parallel multi-agent** (T65/T107). Spawn 2–3 agents on the same task,
  compare in a responsive grid (diff stat + score + cost + duration +
  scrollback tail per column), promote the winner with one click.
- **Worktree isolation badge** (T105). Color-coded chip in the terminal
  toolbar shows the agent's isolation mode (`isolated` / `pipeline` /
  `project-root` / `fallback`) with the branch name in the tooltip.
- **Agent stop-reason panel** (T106). When an agent exits, an overlay above
  the read-only scrollback shows status + exit reason + 12-line tail and
  offers Resume / New agent with same task / View diff actions.
- **OSC 7 + OSC 133 shell integration** (T112). The bundled `zsh` / `bash`
  helpers emit cwd updates and prompt boundaries; the terminal pane shows a
  cwd badge and exposes jump-to-previous-prompt.
- **DormantRing** (T115). 256 KB / 256-chunk bounded ring buffer for hidden
  panes so reattach picks up where the user left off without holding the
  full ANSI stream in memory.
- **Rust-powered file search** (T116). `ignore` + `grep-*` + `globset`
  crates exposed via napi-rs; `fsSearchRouter` handles fuzzy file search
  and content grep through Rust instead of node fs walks.
- **Window state persistence** (T121). Width / height / position survive
  restarts via `electron-window-state`.
- **Streaming markdown** (T110). `Streamdown` replaces `react-markdown` in
  the code viewer — no re-parse per chunk.
- **Diff cache** (T110c). `AsyncLruCache` with in-flight Promise dedup keyed
  by `projectId|kind|staged|pathOverride`; stage/unstage/commit invalidate
  per project. Repeated diff opens are free.
- **Model context registry** (T111). `tokenlens` integrated into the Tokens
  panel for per-model context-window badges.
- **Capability allowlist for IPC + tRPC** (T119). Every `ipcRenderer.invoke
  / send / on` and every tRPC path is gated by a declarative JSON allowlist
  shared between preload and the main process. XSS in the renderer can't
  reach a router that isn't on the list. See `docs/ARCHITECTURE/CAPABILITIES.md`.
- **CSP tightening** (T118). Dropped unused `cdn.jsdelivr.net`; added
  explicit `connect-src 'self'`, `object-src 'none'`, `base-uri 'self'`,
  `form-action 'self'`, `font-src 'self' data:`. `<webview>` `frame-src` /
  `child-src` left wide — annotated inline.
- **`path-guard` + `command-guard`** (T117). `assertSafePath` rejects bidi
  Trojan Source chars, NTFS Alternate Data Streams, `.env*`, `.ssh/`,
  `.aws/credentials`, GPG/keychain paths. `inspectCommand` refuses fork
  bombs, `rm -rf /`, `dd of=/dev/disk*`, `curl|sh`. Both side-effect free
  with parameterized test coverage.
- **Release packaging** (T103). `electron-builder.ts` owner/repo wired,
  release checklist at `scripts/release-checklist.md`.

### Changed

- **Settings rendering moved out of the in-app activeView**. `ActiveView`
  union no longer includes `"settings"`; a Zustand persist migration
  (`version: 2`) coerces stale values so upgrading users keep their sidebar.
  Sidebar gear / Command Palette / Cmd+, all route through the new IPC.
- **PTY flusher hardened** (T113). `SIGTERM` flushes pending output before
  killing the PTY; WebGL context-loss recovery uses a bounded retry budget.
- **Terminal pane split**. `TerminalPanel.tsx` decomposed into
  `TerminalToolbar` + `TerminalScrollback` + `TerminalFloatingButtons` +
  `use-terminal-lifecycle` (598 → 271 LOC; siblings ≤ 173 LOC).
- **Agent manager split**. `manager.ts` extracted worktree-setup + PTY
  invocation into `agent-spawn-flow.ts` (485 → 267 LOC).
- **TerminalInstance split** (425 → 253 LOC) into focused modules.
- **Vite bundle ops** (T108). `manualChunks` per family (xterm, monaco,
  react-vendor, radix, trpc); `esbuild.drop: ['debugger']` +
  `pure: ['console.debug', 'console.info', 'console.trace']`;
  `target: 'chrome134'` (Electron 41 native).
- **WT5 hygiene splits**. 6 monolith files > 500 LOC split (pure motion).

### Fixed

- **Sidecar reattach ordering**: snapshot is sent before live PTY data on
  reattach so xterm renders the scrollback in the correct order.
- **Pane state hygiene** (T112): `paneCwd` / `paneLastExit` scrubbed when a
  pane or tab is removed; OSC 7 spoof guard hardened against nested `133;A`
  and bare `133;D`.
- **`bash -l` dropped from agent spawn args** so `--rcfile` actually loads.
- **WebGL retry budget no longer halved** by a redundant DOM listener.

### Documentation

- `docs/RESEARCH/TERAX_STACK_REVIEW.md` — comparative architecture review.
- `docs/ARCHITECTURE/CAPABILITIES.md` — threat model + capability allowlist.
- `docs/ARCHIVED/AGENT_PROMPTS/wt[1-5]_*.md` — per-worktree briefs used by the
  parallel multi-agent run.

---

## [0.4.4] — 2026-04-24 — QA hardening, FloatingBrowser extraction, spawn perf

### Added

- **QA `assert` action type**. Replay steps can now include DOM assertion checks;
  pass/fail is recorded per-step without triggering navigation.
- **Per-step alert + console error collection**. Each QA replay step now captures
  `alertsDetected` and `newConsoleErrors` independently — surfaced in step detail
  in the browser pane and QA Tests section.
- **`RUNNING_STATUSES` / `ACTIVE_STATUSES` shared constants** in
  `packages/shared/src/types/agent.ts`. Replaces scattered inline
  `new Set(["running", "waiting_input"])` literals across the renderer.

### Changed

- **FloatingBrowser extracted** from `FloatingPaneRoot.tsx` (517 → 103 lines).
  `IssueBubble` is now a shared sub-component used by both `BrowserPaneContent`
  and `FloatingBrowser`, accepting a minimal duck-typed `AgentRef { id, cliType }`.
- **QA replay post-step now concurrent**. `Promise.allSettled` runs DOM alert query,
  console error delta, and screenshot capture in parallel (was sequential).
- **Scroll steps skip post-step work**. Pure scroll actions bypass the 500ms delay
  and 3 IPC calls — no alert/error/screenshot collection needed for no-op scroll.
- **`scrollIntoView` before every click**. Ensures element is visible in the
  viewport before the replay driver clicks it.
- **`activateAgent` replaces 3 post-spawn DB writes**. Single
  `UPDATE agents SET pid=?, session_id=?, status='running'` issued after PTY spawn
  instead of three separate round-trips.
- **Login shell flag removed from agent spawn**. `_getFullPath()` already captures
  full PATH at startup; `PATH` is now injected explicitly in the agent env, making
  the `-l` flag redundant. Saves ~100-150ms dotfile load per agent spawn.

### Fixed

- `designAutoStopRef` / `startTimerRef` timer leaks in `BrowserPaneContent` on
  unmount.
- `WorkspacePane` stale-closure: event listener now uses a ref-stable callback.
- `noArrayIndexKey` biome errors in alert/console-error step-detail lists.

### Internal

- API key cache (`Map<string, string | null>`) in `security/keystore.ts` —
  `safeStorage.decryptString` runs once per session per provider.
- Lifecycle config cache (`Map<string, LifecycleConfig | null>`) in
  `lifecycle/loader.ts` — eliminates duplicate file reads on repeated spawns.
- `INTERACTIVE_TAGS` / `INTERACTIVE_ROLES` RegExp hoisted to IIFE scope in
  `qa-recorder.ts` — no re-compilation per click event.
- 64 new unit tests (T58/T70/T90/T101/T102); biome + typecheck + build clean.

---

## [0.4.3] — 2026-04-23 — Activity tab chrome, access mode badge, pipeline mode propagation

### Added

- **Activity dot in tab chrome** (T70). `WorkspaceTabBar` now shows a 1.5px
  colored dot after the tab label when the primary pane hosts a running agent.
  `busy` = pulsing green, `idle` = amber, `neutral` hidden. Dot uses
  `activityLevel` from the agent store (derived by `classifyActivity` on every
  push event). Zero re-fetch — pure store subscription.
- **Access mode badge in terminal toolbar** (T58). When an agent was spawned
  with `read` or `plan` access mode, a colored pill ("read-only" / "plan-only")
  appears in the live terminal toolbar alongside the chat-toggle button.
  `write` mode (default) shows nothing — no noise for the common case.
- **Pipeline step access mode** (T58). `PipelineStepDef` gains an optional
  `accessMode` field. The pipeline executor passes it through `createAgent` +
  `manager.spawn` so plan-step or read-step agents get their mode injected into
  the prompt prefix automatically. `PipelineTemplateEditor` exposes a per-step
  mode selector ("write" / "read" / "plan").

---

## [0.4.2] — 2026-04-23 — QA automation, DI context, chat view, virtual scrolling

### Added

- **Design Mode + QA Test Automation** (T102). Browser pane extended with two
  new modes. Design Mode (crosshair icon) clicks any element in the webview and
  captures its selector, computed styles, and surrounding HTML — formatted for
  injection into agent context. QA Test Mode (bug icon) records click/input/
  keypress/navigate flows, replays them step-by-step with screenshot capture,
  persists results to DB, and shows pass/fail per step. `stopOnFail` toggle.
  `QaTestsSection` in the Project tab lists saved tests with run history.
- **Terminal ↔ Chat Dual View** (T90). Toggle button on both live and stopped
  terminal panes switches between raw terminal output and a clean conversational
  view. Live sessions serialize xterm content on toggle; stopped sessions read
  from DB scrollback. Provider-aware parser detects user prompts, agent output,
  and system messages.
- **Virtual Scrolling for Memory List** (T59). `MemorySection` uses
  `@tanstack/react-virtual` with `measureElement` for variable-height cards.
  Renders only visible rows; handles large memory stores without layout jank.

### Changed

- **DI for tRPC singletons** (T81). `createContext()` now injects
  `agentManager`, `providerRegistry`, `pipelineExecutor`, `schedulerEngine`,
  and `mcpHost` into the tRPC context. All five procedure files (`agents`,
  `scheduler`, `pipeline`, `resources`, `mcp`) use `ctx.X` instead of calling
  global getters, making procedures testable with injected mocks.
- **Magic number extraction** in `BrowserPaneContent`. Three inline literals
  promoted to named module constants: `DESIGN_POLL_INTERVAL_MS = 300`,
  `DESIGN_AUTO_STOP_MS = 60_000`, `QA_NAV_DELAY_MS = 800`.

---

## [0.4.1] — 2026-04-12 — Parallel agent wave

Six tasks completed by 3 parallel Claude Code agents running in Exegol.
Test count: 142 → 210 (+68 new tests).

### Added

- **Pipeline State Machine** (T78). Typed transition map with terminal
  states. `assertTransition()` guards in executor log warnings on
  invalid transitions without crashing. 32 new tests.
- **Shared Schema Enrichment** (T82). Zod schemas for MCP tool calls,
  scheduler create/update, token usage summaries, pipeline transitions.
  Inline duplicates in tRPC procedures replaced with shared imports.
- **Structured Error Classification** (T80). `ExegolError` hierarchy:
  `TransientError`, `PermanentError`, `TimeoutError` with cause chain.
  `withRetry()` with exponential backoff. 19 tests.
- **Lifecycle Scripts per Repo** (T91). `.exegol/lifecycle.yaml` for
  `setup`, `beforeAgent`, `afterCommit`, `teardown` hooks. Wired into
  agent spawn + worktree cleanup. 17 tests.
- **Focus-Aware Panel Targeting** (T95). New panes open next to the
  focused pane. Falls back to first pane when nothing is focused.
- **Diff Review with Line Comments** (T69). Inline comments on diff
  lines. DB-persisted with add/delete/resolve toggle. Per-file lazy
  fetch + optimistic updates.

---

## [0.4.0] — 2026-04-12 — Infrastructure wave

This release builds the intelligence layer: project indexing with local
Ollama embeddings, semantic search CLI, agent attention monitoring, DB
validation, and several productivity quick wins.

### Added

- **Review Inbox / Agent Monitor** (T57). Sidebar shows running agents
  grouped by project with unique animated spinners per agent (10 preset
  animations — braille wave, moon phases, heartbeat, etc). Below the
  running agents, an "attention" section shows agents that need review:
  crashed, waiting input, completed. Cards support mark-read, pin,
  dismiss, and navigate-to-pane.
- **Project Indexing** (T100). Background indexer scans project files,
  chunks them (500-line overlap), generates embeddings via local Ollama
  (`nomic-embed-text`), and stores in SQLite. Incremental: only
  re-indexes files whose SHA-256 hash changed. Fully async FS.
- **Semantic Search** (T68). `exegol search <query>` CLI command +
  `indexer.search` tRPC procedure. Brute-force cosine similarity over
  stored embeddings. CLI resolves project from CWD, prints top-5
  results with file path, line range, score, and preview.
- **Exegol CLI** (T89). New `packages/cli/` package. Commands:
  `exegol status` (active agents), `exegol projects` (all projects),
  `exegol search <query>` (semantic search). Reads the Electron DB
  directly (read-only).
- **Bang commands** (T96). Type `!command` in the Command Palette
  (Cmd+K) to run a shell command in a new terminal tab. Waits for
  shell-ready signal (first PTY data event) before injecting.
- **Agent access modes** (T99). `accessMode: "read" | "write"` field
  on agents. Read mode is for explore-only sessions (no git writes).
  DB migration 029.
- **Ollama Settings validation**. Settings → General shows Ollama URL
  + model inputs with a "Verify Connection" button that checks
  availability + model installed. Green/amber/red indicators with
  install instructions. Persisted in Settings (survives restart).

### Changed

- **DB row validation** (T77). 14 Zod schemas for all DB row types.
  `parseRow()` helper validates at the query boundary with graceful
  degradation (logs on failure, doesn't crash). All 7 mapper functions
  rewritten.
- Agent store: `unreadAgents` map removed — unread state derived from
  `attentionItems`. `unreadAttentionCount` cached as O(1) field.
  `getSortedAttention()` moved from store getter to `useMemo` in
  component to avoid new-reference-on-every-render.
- Project indexer uses async `fs/promises` instead of sync
  `readdirSync/readFileSync` to avoid blocking the main process.
- `cosineSimilarity` extracted to `packages/shared/src/lib/cosine.ts`
  (shared between main process and CLI).

### Fixed

- Bang command `setTimeout(500ms)` replaced with shell-ready detection
  (listens for first PTY data event + 2s fallback with guard).
- Ollama URL + model were local `useState` (lost on settings close).
  Now persisted in the Settings type with auto-save.

---

## [0.3.0] — 2026-04-10 — Pre-launch polish wave

This release finishes the T83-T87 pre-launch polish tasks plus a wide set
of UX and stability fixes surfaced during testing. It is the first release
that bundles Nerd Fonts, ships the Smart Git Button, and supports floating
Picture-in-Picture panes.

### Added

- **Smart Git Button** in GitPane (T83). Context-aware action button with
  11 states — commit, push, create PR, merge PR, install gh CLI, etc. The
  commit input has a Sparkles button that generates a conventional-commit
  message from the current diff via Claude Haiku.
- **Picture-in-Picture pane float** (T84). Any terminal or browser pane can
  be detached into a frameless always-on-top window. Terminal floats share
  the PTY with the main process via the existing ring buffer. Browser
  floats have their own back/forward/reload + DevTools toggle. The source
  pane shows a "Floating" placeholder with a Return button.
- **Layout presets** (T85). Six built-in presets (Single, Split Horizontal,
  Split Vertical, Three Columns, Bottom Terminal, 2×2 Grid) available from
  a new dropdown in the tab bar. Bottom Terminal auto-spawns a shell agent
  in its bottom slot.
- **Save current layout** as a named custom preset. Templates capture each
  slot's pane type + url + filePath so applying a saved layout to a fresh
  tab recreates equivalent panes, not empty ones.
- **First paint optimization** (T86). Deferred non-critical main process
  subsystems, added `startMark`/`endMark` instrumentation (`[Startup]`
  dbInit / criticalPath / windowCreated / firstPaint log lines), single-log
  guarded so re-creating the window doesn't re-emit bogus timings.
- **Renderer bundle audit** (T87). Lazy-loaded workspace sections, the
  entire terminal stack (xterm + addons), SettingsPanel, ProjectList,
  CommandPalette, and FloatingPaneRoot. Initial `index.js` dropped from
  1,987 KB to 1,026 KB (−48%).
- **Bundled Nerd Fonts** (~6.8 MB): MesloLGS NF, FiraCode Nerd Font Mono,
  JetBrainsMono Nerd Font Mono. Shipped as `.ttf` assets loaded via
  `@font-face` in `styles/fonts.css` so no system install is required.
  Non-bundled Nerd Fonts (Hack, Iosevka, Cascadia Code, etc.) still appear
  in the recommended list with install links.
- **Terminal settings UX rewrite**. Top card with Font Size input + Font
  Family as clickable badges + inline preview. Bundled vs External groups
  below with per-card preview rendered in each font's own face. Click a
  non-primary badge to promote it; click × to remove. `monospace` is
  displayed as "System default".
- **Browser pane navigation**. Back, Forward, and Reload buttons in the
  URL bar plus a friendly empty state with a Retry button when the URL
  fails to load.
- **Custom macOS app menu**. Cmd+W now closes the focused pane (or the
  tab if it's the last pane), not the entire window. Cmd+Q still quits.
  Cmd+T opens a new tab.
- **Workspace as default view**. New `useAutoSelectProject` hook picks the
  first project on cold start if no valid active project is persisted, so
  users land in the workspace instead of the project list.
- **docs/RESEARCH/BENCHMARKS.md**, **docs/CHANGELOG.md** (this file), and expanded
  `TASK_TODO.md` with the post-launch competitor backlog (T88-T94).

### Changed

- **Sidecar protocol bumped to 1.1.0**. New `session.listInfo` RPC returns
  `{ id, alive, exitCode, signal }` so the main process can distinguish
  live PTYs from exited-but-still-buffered sessions (the 60s grace period).
  Existing 1.0.0 sidecars are auto-shutdown and respawned at startup.
- `agents.stop` / `getStatus` / `updateStatus` / `get` are now idempotent —
  they return `null` instead of throwing NOT_FOUND when the agent was
  deleted, eliminating the "Agent X not found" console spam during close.
- `projects.get` returns `null` for stale persisted `activeProjectId`
  instead of throwing. A new renderer hook then auto-switches to another
  project (or clears to the list if no projects exist).
- Workspace store `applyLayoutPreset` now returns `{ terminalsToSpawn }`
  so the caller can orchestrate shell agent spawns for terminal slots.
- Font family comparison is now case-insensitive and quote-agnostic so
  `"MesloLGS NF"` and `meslolgs nf` are treated as the same family when
  adding/removing from the fallback chain.

### Fixed

- **Dead sidecar sessions stuck as "running"**. Previously the broken
  `isAlive()` check left agents in an unrecoverable state where the
  renderer rendered a terminal bound to a dead PTY. Now dead sessions fall
  through to `recoverStaleAgents()` and are properly marked as crashed.
- **Terminal stuck on "Starting crush..." after reattach**. `TerminalPanel`
  now probes `getSnapshot` on mount and treats non-empty ring-buffer
  content as "has data", so the loading overlay hides immediately on
  reattach even if the PTY is silent.
- **Layout presets dropdown clipped** by the tab row's `overflow-x-auto`.
  Moved the dropdown trigger outside the scrollable tab container.
- **`terminal:get-snapshot` IPC handler crashed** with a
  `Cannot find module './terminal/pty-host'` error due to a lazy
  `require()` that didn't resolve in the bundled main process. Replaced
  with the top-of-file import.
- **Ctrl+W on macOS hijacked native text-editing shortcuts**. Platform-
  aware modifier — metaKey on macOS, ctrlKey on Windows/Linux.
- **Custom layouts applied to fresh tabs showed only empty panes**.
  `templateFromLayout` now captures per-slot type metadata so the
  transformation can recreate equivalent panes instead of falling back
  to empty.
- **Floating browser DevTools opened below the window**. DevTools is now
  targeted at the webview's webContents (not the React shell), and the
  floating window temporarily drops `alwaysOnTop` while DevTools is open
  so the detached window is visible.
- **Font Remove button missing** for fonts in the chain but not installed
  (e.g., SF Mono on a machine without it). Action priority is now
  isActive → Remove, installed → Use, url → Install.
- **firstPaint re-logged on window recreation** (149902ms bogus). Now
  single-log guarded.
- **Nerd Font dev icon codepoints** for node/python/swift in the preview
  were wrong. Fixed to the canonical nf-dev-* codepoints.

### Migration notes

- **Saved custom layouts from earlier builds** will work but will produce
  empty panes on apply because they have no `slotTypes`. Re-save the layout
  from the current tab to get the new per-slot type metadata.
- **Running a 1.0.0 sidecar in the background** will trigger an automatic
  shutdown + respawn on first launch of 0.3.0. Any in-flight PTY sessions
  in that sidecar will be lost. Normal launches after the upgrade are
  unaffected.

### Known limitations

- Recovery logs (`[Startup]`, `[Reattach]`, `[Recovery]`, `[PaneRecovery]`)
  are intentionally verbose. They'll be tuned to debug-only once we've
  accumulated more confidence in recovery stability in the wild.
- Packaged DMG first-paint hasn't been re-measured since the v0.3.0
  bundle. Dev-mode first paint is 277-391 ms on an M1 Pro; packaged
  builds should be faster because they skip the vite dev server.

---

## [0.2.0] — 2026-03-xx — Sidebar + quickwins

Previous release. See `git log v0.1.0..v0.2.0` for details.

## [0.1.0] — 2026-03-xx — Initial release
