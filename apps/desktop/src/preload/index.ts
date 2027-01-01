import { contextBridge, ipcRenderer, webUtils } from "electron";
import { keyedChannel } from "./keyed-channel";
import { listen, makeDenialError, safe, trpcAllowed } from "./safe-ipc";

const terminalData = keyedChannel("terminal:data");
const terminalResized = keyedChannel("terminal:resized");

contextBridge.exposeInMainWorld("api", {
  /** Absolute path of a file dropped from Finder (File.path was removed in Electron 32) */
  pathForFile: (file: File): string => webUtils.getPathForFile(file),
  trpc: {
    invoke: (path: string, input: unknown) => {
      if (!trpcAllowed(path)) return Promise.reject(makeDenialError(path, "trpc"));
      return ipcRenderer.invoke("trpc", { path, input });
    },
  },
  terminal: {
    /** `seq`: the session's output seq after this chunk (absent when main has none) */
    onData: (id: string, callback: (data: string, seq?: number) => void) =>
      terminalData(id, callback as (...args: unknown[]) => void),
    write: (id: string, data: string) => safe.send("terminal:write", id, data),
    resize: (id: string, cols: number, rows: number) =>
      safe.send("terminal:resize", id, cols, rows),
    /** The session's screen for a mounting view, with the seq of the last output it holds */
    getSnapshot: (id: string): Promise<import("@exegol/shared").LiveSnapshot | null> =>
      safe.invoke("terminal:get-snapshot", id),
    mountLog: (id: string, stats: import("@exegol/shared").MountStats) =>
      safe.send("terminal:mount-log", id, stats),
    /** Whether the session ever produced output, without serializing it */
    hasContent: (id: string): Promise<boolean> => safe.invoke("terminal:has-content", id),
    /** T178: report whether this view can draw the agent. A repaint, when one is
     *  needed, arrives on terminal:data so it stays ordered with live output. */
    setVisible: (id: string, visible: boolean, viewId: string, fresh?: boolean): Promise<void> =>
      safe.invoke("terminal:set-visible", id, visible, viewId, fresh),
    /** Make the CLI repaint at its current size (no resize seen by mirrors) */
    redraw: (id: string) => safe.send("terminal:redraw", id),
    /** Forget the session's history in main and the sidecar (Clear Terminal) */
    clear: (id: string) => safe.send("terminal:clear", id),
    /** How many terminal views repainted after a GPU process crash (main logs the count) */
    gpuRepainted: (report: import("@exegol/shared").GpuRepaintReport) =>
      safe.send("terminal:gpu-repainted", report),
    /** Mounted views and live WebGL contexts in this window, logged with a GPU crash */
    gpuStats: (stats: { views: number; webgl: number; capped: boolean }) =>
      safe.send("terminal:gpu-stats", stats),
    /** The PTY's current grid (T194 mirrors), null when the session is gone */
    getSize: (id: string): Promise<{ cols: number; rows: number } | null> =>
      safe.invoke("terminal:get-size", id),
    onResized: (id: string, callback: (cols: number, rows: number) => void) =>
      terminalResized(id, callback as (...args: unknown[]) => void),
    /** Save clipboard image as temp file, returns file path or null */
    saveClipboardImage: (): Promise<string | null> => safe.invoke("terminal:save-clipboard-image"),
  },
  app: {
    getVersion: () => safe.invoke("app:version"),
    getPlatform: () => process.platform,
    /** Linux/Windows keys for what the macOS menu does: zoom this window's UI, quit */
    zoom: (action: "in" | "out" | "reset") => safe.send("app:zoom", action),
    quit: () => safe.send("app:quit"),
  },
  // Menu-driven actions (macOS app menu routes accelerators via IPC so the
  // renderer can close panes/tabs instead of the whole window on Cmd+W).
  onMenuAction: (
    callback: (
      action:
        | "new-tab"
        | "close-pane"
        | "reload"
        | "focus-location"
        | "open-dashboard"
        | "report-bug"
        | "restart-terminals",
    ) => void,
  ) => {
    const onNewTab = () => callback("new-tab");
    const onOpenDashboard = () => callback("open-dashboard");
    const onReportBug = () => callback("report-bug");
    const onRestartTerminals = () => callback("restart-terminals");
    const onClosePane = () => callback("close-pane");
    const onReload = () => callback("reload");
    const onFocusLocation = () => callback("focus-location");
    safe.on("menu:new-tab", onNewTab as never);
    safe.on("menu:close-pane", onClosePane as never);
    safe.on("menu:reload", onReload as never);
    safe.on("menu:focus-location", onFocusLocation as never);
    safe.on("menu:open-dashboard", onOpenDashboard as never);
    safe.on("menu:report-bug", onReportBug as never);
    safe.on("menu:restart-terminals", onRestartTerminals as never);
    return () => {
      safe.off("menu:new-tab", onNewTab as never);
      safe.off("menu:close-pane", onClosePane as never);
      safe.off("menu:reload", onReload as never);
      safe.off("menu:focus-location", onFocusLocation as never);
      safe.off("menu:open-dashboard", onOpenDashboard as never);
      safe.off("menu:report-bug", onReportBug as never);
      safe.off("menu:restart-terminals", onRestartTerminals as never);
    };
  },
  /** Ctrl+Tab and the Ctrl release from a focused browser pane's page (main forwards them) */
  onPaneSwitcherKey: (callback: (key: { kind: "tab" | "release"; shift?: boolean }) => void) => {
    const handler = (
      _e: Electron.IpcRendererEvent,
      key: { kind: "tab" | "release"; shift?: boolean },
    ) => callback(key);
    safe.on("pane-switcher:key", handler as never);
    return () => {
      safe.off("pane-switcher:key", handler as never);
    };
  },
  // Push event subscriptions (T17: push-first status updates)
  onWindowFocus: (callback: (focused: boolean) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, focused: boolean) => callback(focused);
    safe.on("window:focus-changed", handler as never);
    return () => {
      safe.off("window:focus-changed", handler as never);
    };
  },
  onAgentStatus: (callback: (event: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
    safe.on("agent:status-changed", handler as never);
    return () => {
      safe.off("agent:status-changed", handler as never);
    };
  },
  onFollowUps: (callback: (event: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
    safe.on("agent:follow-ups", handler as never);
    return () => {
      safe.off("agent:follow-ups", handler as never);
    };
  },
  /** T142: the PR watch told an agent about its PR (attention item) */
  onPrWatch: (callback: (event: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
    safe.on("agent:pr-watch", handler as never);
    return () => {
      safe.off("agent:pr-watch", handler as never);
    };
  },
  /** T200.10: a turn ran past the alert limit or went silent (attention item) */
  onStuckTurn: (callback: (event: unknown) => void) => listen("agent:stuck-turn", callback),
  onResourceAlert: (callback: (event: unknown) => void) => listen("agent:resource-alert", callback),
  onAgentActivity: (callback: (event: unknown) => void) => listen("agent:activity", callback),
  onMessageHeld: (callback: (event: unknown) => void) => listen("agent:message-held", callback),
  onAgentRenamed: (callback: (event: unknown) => void) => listen("agent:renamed", callback),
  onChatUpdated: (callback: (event: unknown) => void) => listen("agent:chat-updated", callback),
  onInboxChanged: (callback: (event: unknown) => void) => listen("inbox:changed", callback),
  onNotesChanged: (callback: (event: unknown) => void) => listen("notes:changed", callback),
  onViewsChanged: (callback: (event: unknown) => void) => listen("views:changed", callback),
  onProjectsChanged: (callback: (event: unknown) => void) => listen("projects:changed", callback),
  /** A repo's hooks were skipped: its commands wait for the person's review */
  onRepoCommandsReview: (callback: (event: unknown) => void) =>
    listen("repo:commands-review", callback),
  onCommanderAlert: (callback: (event: unknown) => void) => listen("commander:alert", callback),
  onCommanderOpen: (callback: (event: unknown) => void) => listen("commander:open", callback),
  /** T240: an agent's checklist or form window opened or ended (main window) */
  onGenUiNeedsYou: (callback: (event: unknown) => void) => listen("genui:needs-you", callback),
  /** T240: its window asked to show the session it belongs to (main window) */
  onGenUiFocusSession: (callback: (event: unknown) => void) =>
    listen("genui:focus-session", callback),
  onCommanderUnread: (callback: (event: unknown) => void) => listen("commander:unread", callback),
  onCommanderRestart: (callback: (event: unknown) => void) =>
    listen("commander:restart-session", callback),
  /** Main found a session idle on an older CLI than the one installed */
  onCliIdleRestart: (callback: (event: unknown) => void) =>
    listen("agent:cli-idle-restart", callback),
  /** A session's CLI updated itself and exited: the pane offers Restart session */
  onCliSelfUpdated: (callback: (event: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
    safe.on("agent:cli-self-updated", handler as never);
    return () => {
      safe.off("agent:cli-self-updated", handler as never);
    };
  },
  /** The idle sweep suspended or closed sessions (T205) */
  onIdleSuspended: (callback: (event: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
    safe.on("agent:idle-suspended", handler as never);
    return () => {
      safe.off("agent:idle-suspended", handler as never);
    };
  },
  /** Closed sessions' worktrees passed the warning size (daily check) */
  onWorktreesHeavy: (callback: (event: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
    safe.on("storage:worktrees-heavy", handler as never);
    return () => {
      safe.off("storage:worktrees-heavy", handler as never);
    };
  },
  /** The sidecar stopped under the running app: its sessions wait in the lost list (T202) */
  onSessionsLost: (callback: () => void) => {
    const handler = () => callback();
    safe.on("agent:sessions-lost", handler as never);
    return () => {
      safe.off("agent:sessions-lost", handler as never);
    };
  },
  /** A resume found no session and exited: the renderer relaunches it fresh */
  onResumeMissed: (callback: (event: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
    safe.on("agent:resume-missed", handler as never);
    return () => {
      safe.off("agent:resume-missed", handler as never);
    };
  },
  onRecoveryProgress: (callback: (state: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
    safe.on("recovery:progress", handler as never);
    return () => {
      safe.off("recovery:progress", handler as never);
    };
  },
  onMetrics: (callback: (metrics: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
    safe.on("metrics:update", handler as never);
    return () => {
      safe.off("metrics:update", handler as never);
    };
  },
  onTurnChanges: (callback: (event: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
    safe.on("agent:turn-changes", handler as never);
    return () => {
      safe.off("agent:turn-changes", handler as never);
    };
  },
  /** T201 local dictation: 16 kHz audio out, partial text, engine state, chord keys from a
   *  browser pane's page, and a saved dictation (history refresh) */
  dictation: {
    sendAudio: (sessionId: string, samples: Float32Array) =>
      safe.send("dictation:audio", sessionId, samples),
    markBrowser: (input: { paneId: string; projectId: string }) =>
      safe.invoke("dictation:mark-browser", input) as Promise<boolean>,
    insertInBrowser: (input: { paneId: string; projectId: string; text: string }) =>
      safe.invoke("dictation:insert-browser", input) as Promise<boolean>,
    /** Settings > Dictation > Input's Test: lets this window open the mic once, for a few seconds */
    testMic: () => safe.invoke("dictation:test-mic") as Promise<string>,
    onPartial: (callback: (event: unknown) => void) => listen("dictation:partial", callback),
    onEngine: (callback: (event: unknown) => void) => listen("dictation:engine", callback),
    onKey: (callback: (event: unknown) => void) => listen("dictation:key", callback),
    onDone: (callback: (event: unknown) => void) => listen("dictation:done", callback),
  },
  /** T203 Simulator pane: AXe's live view of one device, frames pushed to this window only */
  simulator: {
    startStream: (paneId: string, udid: string) =>
      safe.invoke("simulator:stream-start", { paneId, udid }) as Promise<boolean>,
    setVisible: (paneId: string, visible: boolean) =>
      safe.send("simulator:stream-visible", paneId, visible),
    stopStream: (paneId: string) => safe.send("simulator:stream-stop", paneId),
    onFrame: (paneId: string, callback: (jpeg: Uint8Array, capturedAt: number) => void) => {
      const handler = (
        _e: Electron.IpcRendererEvent,
        id: string,
        jpeg: Uint8Array,
        capturedAt: number,
      ) => {
        if (id === paneId) callback(jpeg, capturedAt);
      };
      safe.on("simulator:frame", handler as never);
      return () => safe.off("simulator:frame", handler as never);
    },
    onState: (callback: (event: unknown) => void) => listen("simulator:stream-state", callback),
  },
  /** T222: replies read aloud; the audio comes back only to the window that asked */
  speech: {
    speak: (input: { text: string; agentId: string; auto?: boolean }) =>
      safe.invoke("speech:speak", input),
    stop: (id?: string) => safe.invoke("speech:stop", id),
    reading: (on: boolean) => safe.invoke("speech:reading", on),
    onAudio: (callback: (event: unknown) => void) => listen("speech:audio", callback),
    onEnd: (callback: (event: unknown) => void) => listen("speech:end", callback),
  },
  onModelProgress: (callback: (event: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
    safe.on("models:progress", handler as never);
    return () => {
      safe.off("models:progress", handler as never);
    };
  },
  /** `token_usage` changed: an import or a scan wrote rows */
  onUsageUpdated: (callback: (event: unknown) => void) => listen("tokenUsage:updated", callback),
  /** Terminals not answering (the PTY sidecar's health watch) and back */
  onSidecarHealth: (callback: (event: unknown) => void) => listen("sidecar:health", callback),
  /** The GPU process crashed: WebGL terminals must rebuild and repaint */
  onGpuProcessGone: (callback: (event: unknown) => void) => listen("gpu:process-gone", callback),
  /** Three GPU crashes in 10 min: terminals stay on the DOM renderer this session */
  gpuDomOnly: (): Promise<boolean> => safe.invoke("gpu:dom-only"),
  onPipelineStatus: (callback: (event: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
    safe.on("pipeline:status-changed", handler as never);
    return () => {
      safe.off("pipeline:status-changed", handler as never);
    };
  },
  dialog: {
    showOpenDialog: (options: Electron.OpenDialogOptions) =>
      safe.invoke("dialog:showOpenDialog", options),
  },
  windowControls: {
    minimize: () => safe.send("window:minimize"),
    maximize: () => safe.send("window:maximize"),
    close: () => safe.send("window:close"),
    /** Linux/Windows: the app menu at the button's corner (window coordinates) */
    appMenu: (x: number, y: number) => safe.send("window:app-menu", x, y),
  },
  // T47: Notification navigation
  onNotificationNavigate: (callback: (data: { agentId: string }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: { agentId: string }) => callback(data);
    safe.on("notification:navigate", handler as never);
    return () => {
      safe.off("notification:navigate", handler as never);
    };
  },
  // T155.6: exegol:// deep link → open project by path
  onDeepLinkOpenPath: (callback: (data: { path: string }) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: { path: string }) => callback(data);
    safe.on("deeplink:open-path", handler as never);
    return () => {
      safe.off("deeplink:open-path", handler as never);
    };
  },
  onDeepLinkCapture: (callback: (data: import("@exegol/shared").CaptureLink) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: Parameters<typeof callback>[0]) =>
      callback(data);
    safe.on("deeplink:capture", handler as never);
    return () => {
      safe.off("deeplink:capture", handler as never);
    };
  },
  // T44: Auto-updater
  updater: {
    check: () => safe.invoke("updater:check"),
    install: () => safe.invoke("updater:install"),
    onStatus: (callback: (status: unknown) => void) => {
      const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
      safe.on("updater:status", handler as never);
      return () => {
        safe.off("updater:status", handler as never);
      };
    },
  },
  // T102: Design Mode + QA — browser pane inspection
  /** Verify-session QoL: toggle the app's own DevTools from the TitleBar */
  toggleDevTools: () => safe.send("app:toggle-devtools"),
  /** T196: renderer errors to main's log file */
  reportError: (source: string, message: string, stack: string) =>
    safe.send("log:renderer-error", source, message, stack),
  /** T237: the render monitor's 30 s summary to main's log */
  perfReport: (report: import("@exegol/shared").PerfReport | "start" | "stop") =>
    safe.send("perf:report", report),
  browser: {
    executeJs: (code: string, webContentsId?: number) =>
      safe.invoke("browser:execute-js", { code, webContentsId }),
    captureScreenshot: (webContentsId?: number) =>
      safe.invoke("browser:capture-screenshot", { webContentsId }),
    /** Save the page as an image (Save dialog) or copy it */
    saveScreenshot: (webContentsId: number, target: "file" | "clipboard", fullPage: boolean) =>
      safe.invoke("browser:save-screenshot", { webContentsId, target, fullPage }),
    /** Cmd+= / Cmd+- / Cmd+0 pressed in a pane's page (main forwards them) */
    onZoomKey: (callback: (key: unknown) => void) => listen("browser:zoom-key", callback),
    /** Agent browser: this pane's webview may be driven by its project's agents */
    registerPane: (paneId: string, projectId: string, webContentsId: number) =>
      safe.invoke("browser:register-pane", { paneId, projectId, webContentsId }),
    control: (paneId: string, action: "take-over" | "hand-back") =>
      safe.invoke("browser:control", { paneId, action }),
    agentStates: () => safe.invoke("browser:agent-states"),
    onAgentState: (callback: (state: unknown) => void) => {
      const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
      safe.on("browser:agent-state", handler as never);
      return () => {
        safe.off("browser:agent-state", handler as never);
      };
    },
    onOpenRequest: (callback: (req: unknown) => void) => {
      const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
      safe.on("browser:open-request", handler as never);
      return () => {
        safe.off("browser:open-request", handler as never);
      };
    },
    openResult: (result: {
      requestId: string;
      paneId?: string;
      reused?: boolean;
      error?: string;
    }) => safe.invoke("browser:open-result", result),
    onCloseRequest: (callback: (paneId: string) => void) =>
      listen("browser:close-request", callback as (data: unknown) => void),
    /** alert / confirm / prompt of a pane's page, answered in the pane */
    onPageDialog: (callback: (dialog: unknown) => void) => listen("browser:page-dialog", callback),
    onPageDialogClosed: (callback: (closed: unknown) => void) =>
      listen("browser:page-dialog-closed", callback),
    answerPageDialog: (answer: { id: string; ok: boolean; text?: string }) =>
      safe.invoke("browser:page-dialog-answer", answer),
    /** Until the page navigates, its dialogs are cancelled without showing */
    blockPageDialogs: (id: string) => safe.invoke("browser:page-dialog-block", { id }),
    /** A pane's page asks for location, camera, notifications...: the pane's bar answers */
    onPermissionRequest: (callback: (request: unknown) => void) =>
      listen("browser:permission-request", callback),
    onPermissionClosed: (callback: (closed: unknown) => void) =>
      listen("browser:permission-closed", callback),
    onPermissionNotice: (callback: (notice: unknown) => void) =>
      listen("browser:permission-notice", callback),
    answerPermission: (id: string, answer: import("@exegol/shared").PermissionAnswer) =>
      safe.invoke("browser:permission-answer", { id, answer }),
  },
  /** An http(s) link clicked in a Files HTML preview (main refused the navigation) */
  onPreviewLink: (callback: (link: unknown) => void) => listen("files-preview:link", callback),
  onMcpStatus: (callback: (event: unknown) => void) => {
    const handler = (_e: Electron.IpcRendererEvent, data: unknown) => callback(data);
    safe.on("mcp:status", handler as never);
    return () => {
      safe.off("mcp:status", handler as never);
    };
  },
  // T120: Settings as a separate BrowserWindow
  settings: {
    /** Open the settings window (or focus it if already open) */
    open: (tab?: "general" | "clis" | "terminal" | "shortcuts" | "apikeys" | "storage") =>
      safe.invoke("settings:open", tab),
    /** Close the settings window from inside it */
    selfClose: () => safe.send("settings:self-close"),
    /** Bring the main window forward on the Dashboard */
    showDashboard: () => safe.send("settings:show-dashboard"),
    /** Subscribe to tab deep-link events from the main window */
    onNavigate: (callback: (tab: string) => void) => {
      const handler = (_e: Electron.IpcRendererEvent, tab: string) => callback(tab);
      safe.on("settings:navigate", handler as never);
      return () => {
        safe.off("settings:navigate", handler as never);
      };
    },
    /** Fan out a "settings changed" signal to peer windows after mutation. */
    broadcastChanged: () => safe.send("settings:broadcast-changed"),
    /** Subscribe to peer-window settings changes (refetch the local query cache). */
    onChanged: (callback: () => void) => {
      const handler = () => callback();
      safe.on("settings:changed", handler as never);
      return () => {
        safe.off("settings:changed", handler as never);
      };
    },
  },
  // T240: inside a project's UI window (main answers only the window it opened)
  genUi: {
    get: () => safe.invoke("genui:get"),
    waiting: () => safe.invoke("genui:waiting"),
    answer: (id: string, answer: unknown) => safe.invoke("genui:answer", id, answer),
    focusSession: (id: string) => safe.send("genui:focus", id),
    fit: (height: number) => safe.send("genui:fit", height),
    onChanged: (callback: () => void) => {
      const handler = () => callback();
      safe.on("genui:changed", handler as never);
      return () => {
        safe.off("genui:changed", handler as never);
      };
    },
  },
  // T84: Picture-in-Picture pane floating windows
  floating: {
    /** Open a floating pane window from the main window */
    open: (config: {
      paneId: string;
      type: "terminal" | "browser" | "chat";
      title: string;
      agentId?: string;
      url?: string;
      projectId?: string;
      viewport?: string;
      inactive?: boolean;
    }) => safe.invoke("floating:open", config),
    /** Floating browser: the page it is on now (kept for its pane when the window closes) */
    reportPage: (url: string) => safe.send("floating:page", url),
    /** Close a specific floating pane window by paneId (from main window) */
    close: (paneId: string) => safe.invoke("floating:close", paneId),
    /** Close the current floating window (called from inside it) */
    selfClose: () => safe.send("floating:self-close"),
    /** Toggle devtools in the current floating window */
    selfToggleDevTools: () => safe.send("floating:self-devtools"),
    /** Main window: subscribe to "floating window closed" events */
    onClosed: (callback: (paneId: string, page?: string) => void) => {
      const handler = (_e: Electron.IpcRendererEvent, paneId: string, page?: string) =>
        callback(paneId, page);
      safe.on("floating:closed", handler as never);
      return () => {
        safe.off("floating:closed", handler as never);
      };
    },
  },
});
