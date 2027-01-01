# Code map and database

> Moved out of `CLAUDE.md` on 2026-12-18. Index: [CLAUDE.md](../../CLAUDE.md#architecture).

## Monorepo structure

```
apps/desktop/src/
  main/
    agents/         manager, spawn-env (hooks/OSC + signal mapping), spawn-context, registry,
                    scoring, queue, status-parser (+ stripOscSequences), race-mode (T131)
    bootstrap/      window, ipc-handlers, recovery, shutdown, deep-link, global-hotkey
    browser/        agent browser: tools dispatch, tool-guards, tool-handlers, tool-wait,
                    tool-screenshot, electron-host (pane handles, open, install), pane-registry,
                    webview-tracking (logs, request hook), pane-dictation, browser-cookies, control
                    (driver/take-over/wait), page-scripts, needs-user, log-ring, request-guard
    db/             client, migrations + migration-sets/ (36 base in base.ts + base-late.ts, per-group wave files),
                    queries/ (22 domain modules + helpers)
    ipc/            router (45 routers), procedures/ (57 modules incl. history, notes, doctor, models, storage, simulator)
    history/        T181 session history: merged timeline + per-CLI local store readers
                    (claude-code, codex, droid, goose, gemini, grok) and CLI listings run in the
                    folder (devin, opencode, kilocode: `cli-list.ts`);
                    `lastLocalSession` names and guards the launcher's "Continue last"
    terminal/       pty-host, sidecar entry/client/discovery/eviction/flusher, ring-buffer,
                    headless-emulator
    indexer/        project indexer (Ollama embeddings), chunker
    tokens/         log-parser (scan of the CLI token logs), claude-log, codex-log, aider-log
                    (one per CLI), usage-import, pricing
    hooks/          project-hooks
    pipeline/       executor, context, state-machine (T78), evaluator +
                    evaluator-step-handler (T88v2), evidence (T130), oplog-snapshots (T129)
    mcp/            host + registry (kept, unused, no UI: see TASK_TODO MCP HOST), exegol-server (socket, requests) +
                    exegol-tokens + exegol-identity + exegol-activity + exegol-protocol + exegol-tool-defs +
                    browser-tool-defs + exegol-tools + the MCP shim and claim-guard bins (T145 agent runtime API)
    notes/          T217 notes: folders (named on first write), files (frontmatter, index, limits, retire)
    notifications/  bus + channels/desktop (T124)
    lifecycle/      loader (T91: .exegol/lifecycle.yaml parser + runner)
    lib/            logger, errors (T80: ExegolError hierarchy + withRetry), untrusted-text (`untrustedBlock`,
                    `sanitizeAgentMessage`: outside text pasted to an agent), parse-json
                    (`parseJson(text, schema)`), concurrency (`mapWithConcurrency`)
    skills/         loader, discovery, defaults (5 personas), installer (from GitHub: no links, size and
                    file limits), importer (from other CLIs' folders: only what its scan lists)
    scheduler/      engine (cron + dependency-aware)
    security/       keystore (safeStorage)
    system/         resources (metrics + threshold alerts), ports (lsof + config), doctor (T148),
                    auto-updater, tray, cli-installer, scripts, release-notes, shell-clis,
                    work-guard, diagnostics, project-icons, storage (Settings > Storage),
                    housekeeping + worktree-housekeeping (daily sweep of the config files of sessions ended
                    over a day ago, of pasted images and of orphaned worktrees, rule in
                    lib/worktree-safety.ts)
    models/         T201 local speech-to-text models: catalog (data: verified URL, sha256, sizes,
                    license, `commercialUse`), download (HTTP Range resume + sha256, https only, free
                    space check), extract (system `tar -xjf`, then an lstat walk refuses links and
                    special files, forces 0644/0755, temp dir then rename), manager
                    (~/.exegol/models/<id>, `models:progress` push, default in settings),
                    bench-results (`models.benchResults` reads only ~/.exegol/dictation-bench/
                    results.json, written by the dev bench's `--save`; catalog `benchmarks` are
                    public FLEURS WER copied from the source, both ranked in Settings > Models)
    speech/         T224 voice: tts-entry (utilityProcess, sherpa-onnx OfflineTts), tts-engine (fork on demand,
                    idle unload), tts-config, tts-protocol, ipc (`speech:speak`, `speech:stop`), audio-cache, prepare + reply-audio (audio made at turn end)
    dictation/      T201 voice dictation: engine-entry (Electron utilityProcess running
                    sherpa-onnx-node, reads only under ~/.exegol/models), engine (fork on demand,
                    idle unload), model-config (catalog id to recognizer config), service
                    (sessions, model pick), history (dictation_history + retention), mic
                    (macOS permission), keys (chord forwarded from browser pane pages)
    ide/            catalog (launch facts + line syntax per IDE), detect (installed apps/CLIs, cached 10 min), opener
    simulator/      T203 iOS Simulator: simctl (devices, boot, screenshot), axe (detect, tap, swipe,
                    `type --stdin`, key, button, describe-ui size), mjpeg (multipart parser), stream
                    (one `axe stream-video` per visible pane, latest JPEG on `simulator:frame` to its
                    window only, no port; SIGSTOP while hidden, killed after 10 s, on close and quit)
    windows/        floating (T84 PiP), settings (T120 standalone window), app-menu (macOS custom menu + Preferences entry + Cmd+W router, Reset Zoom on Cmd+Shift+0)
  renderer/
    components/
      workspace/    WorkspaceView, WorkspaceTabs (one bar: tabs or Project/Monitor sections; Dashboard is its own view), WorkspacePane (6 types),
                    WorkspaceTabBar (tabs, LayoutPresets dropdown, quick launch), WorkspaceLayout,
                    GitPane (with SmartGitAction), LayoutPresets, SmartGitAction,
                    PaneContextMenu, sections/ (30 section components + pipeline/, tasks/), diff/
      settings/     SettingsPanel, GeneralSettings (Kbd components), CliSettings (cards grid,
                    YOLO/Active toggles), TerminalSettings (bundled fonts, per-card preview,
                    family chain badges, promote-on-click), ApiKeysSettings, ModelsSettings,
                    StorageSettings (T201)
      terminal/     TerminalPanel (live/read-only/crashed, snapshot probe on reattach),
                    TerminalInstance (xterm.js + WebGL + Serialize), tui-wheel (trackpad boost for TUIs), use-xterm owns the xterm
                    lifecycle (WebGL and the dormant pipe follow the live session)
      common/       AgentIcon (glob *.{svg,png}, dark/light), EmptyState, StatusDot, ConfirmDialog
      agents/       AgentLauncher (portal dropdown from registry)
      dictation/    DictationOverlay (over the target pane: waveform, timer, partial text, no-model offer)
      onboarding/   OnboardingWizard (T148 first-run: CLI detect + keys + doctor), WelcomeTour
      layout/       Sidebar (+ SidebarRail, SidebarHeader, SidebarFooter), ProjectsSection, SidebarViews (AgentsView, AttentionView),
                    TitleBar (fixed: AttentionQueue, BugReportDialog, UpdateButton, project name; widget zones left/right only, the center is the name), StatusBar (widget registry `lib/status-bar-widgets.ts`: each widget hidden or in one zone, `bar` header/footer + slot, absent `bar` = footer, `BAR_SLOTS`, `placementsFor`; components + `WidgetZone` in `bar-widgets.tsx` for both bars; Settings > Bars), TabsOverview
    FloatingPaneRoot.tsx  (T84 — top-level renderer for floating PiP windows)
    SettingsRoot.tsx      (T120 — top-level renderer for the standalone settings window)
    hooks/          use-hotkeys, use-fitted-menu, use-theme, use-trpc, use-auto-select-project,
                    use-floating-pane-sync (unmark panes when floating window closes),
                    use-settings-sync (T120 — invalidate ['settings'] on cross-window broadcast),
                    use-latest, use-pointer-reorder, use-context-menu
    stores/         app, agents (+ `agent-state` types and helpers, `agent-navigation`, `agent-status-push` for push events; shell auto-cleanup), terminals, watch, shortcuts,
                    toasts, notification-prefs,
                    workspace (5 pane types, recovery, custom layouts, floatingPanes)
    lib/            layout-presets (pure transformation helpers), trpc-client, live-tabs,
                    pane-focus, fit-menu, shortcuts, agent-input,
                    dispatch-refit, semantic-colors, access-modes, open-in-browser,
                    pointer-reorder, release-notes
    assets/
      fonts/        MesloLGS NF, FiraCode NF Mono, JetBrainsMono NF Mono (~6.8 MB, bundled)
      icons/        SVG/PNG marks: each agent CLI's own (light/dark pairs where single-color), IDEs, providers
    styles/         globals.css, fonts.css (@font-face for bundled fonts)
  preload/          contextBridge: trpc, terminal, dialog, push events, floating, settings (T120), menu — gated by capabilities.json allowlist
packages/
  cli/              `exegol` CLI (`exegol .` opens a folder via exegol://; the shell opener is `resources/bin/exegol`, also `exegol inbox add`)
  shared/           types (20+), schemas (zod: agent, db-rows, mcp, pipeline, project, project-group, scheduler, settings, token-usage)
  ui/               Radix primitives, cn()
  core-rust/        napi-rs: git2 + processing pipeline + search
docs/
  README.md (docs index + writing rules), TASK_TODO.md (pending only), CHANGELOG.md, TASK_COMPLETED/ (YYMM.md monthly archives),
  ARCHITECTURE/, PROJECT_DEFINITION/ (vision/stack/roadmap), GUIDES/ (RELEASE,
  PIPELINE_EVIDENCE_AND_CI), AGENT_PROMPTS/ (worktree agent briefs),
  RESEARCH/ (incl. BENCHMARKS + CODE_HEALTH_AUDIT_2026_07), ARCHIVED/ (old
  boards, agent prompts, review notes, V1 APPLIED/ task notes)
```

## Database

36 base migrations (`migration-sets/base.ts` + `base-late.ts`) + per-group `migration-sets/` (wave2: `w2b_` memory salience columns, `w2d_` budgets/groups; wave3: `w3_001`..`w3_030` alias, agent links, path claims, archived_at, message delivery, session history, pipeline evidence base, LLM score columns, PTY size, yolo, mute/suspend, project appearance, launched_in_shell, cli_version, model, pr_watch, token_usage scan key, scheduled runs + task timeout, status_changed_at + its trigger, project browser_hosts, browser_eval, project ide, dictation_history, agent model_roles, agent last_activity_at, agent last_cwd, agent resumed_from, browser_permissions, `w3_030` FK indexes, `w3_031` resumed rows' PTY grid, `w3_032` project worktree_copy, `w3_033` token_usage cache tokens + cost_source, `w3_034` token_usage session_id, `w3_035` worktree repo_path, `w3_036` inbox, `w3_037` colabs, `w3_038` notes_dir on projects and colabs, `w3_039` commander_log, `w3_040` speech_feedback, `w3_041` messages pair index, `w3_042` project main_agent_id, `w3_043` project mcp_servers, `w3_044` colab member main, `w3_045` inbox closing_status, `w3_046` inbox closing_projects, `w3_047` inbox to_session, `w3_048` agent cli_name, `w3_049` colab notify + inbox_reads noticed_seq, `w3_050` inbox message request_key/request_fp, `w3_051` agent suspend_reason, `w3_052` query indexes: scheduled_runs state, speech_feedback agent, agents status + status_changed_at, `w3_053` token_usage repriced at Claude 5 prices, `w3_054` messages in_reply_to, `w3_055` usage by session) = 94 total · 45 tables: projects, project_groups, colabs, colab_members, commander_log, speech_feedback, agents, agent_events, agent_links, agent_past_sessions, worktrees, activities, search_index (FTS5), file_index, file_chunks, handoffs, inbox_threads, inbox_messages, inbox_reads, messages, path_claims, scheduled_tasks, scheduled_runs, scheduled_results, task_queue, token_usage, budgets, budget_alerts, settings, prompts, skills_state, memories (unused since T217's notes, kept with its rows), agent_scores, oplog, pipeline_templates, pipeline_runs, parallel_runs, diff_comments, qa_tests, qa_test_runs, dictation_history, browser_permissions, sessions, port_registry, host_metrics (last three unused, see T185.4)

**Migration rule**: parallel work groups append ONLY to their own `db/migration-sets/<group>.ts` file (wave 3: the end of `wave3.ts`; `base.ts`, `base-late.ts` and `wave3-early.ts` hold older ones and never change) (id prefixes `w2a_`/`w2b_`/`w2d_`/`w3_`) — `migrations.ts` spreads them; never edit another group's set.

Agent status: `idle | spawning | running | waiting_input | paused | completed | failed | stopped | crashed`
