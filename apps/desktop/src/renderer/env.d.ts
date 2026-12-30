/// <reference types="vite/client" />

interface AgentStatusEvent {
  agentId: string;
  projectId: string;
  status: string;
  currentStep: string | null;
  cliType: string;
  timestamp: number;
  /** T101: Claude session ID, set once when first parsed from startup output. */
  claudeSessionId?: string;
  /** T123: unix epoch ms — set when a hook/OSC signal reports a new turn boundary. */
  turnStarted?: number;
  /** T123: unix epoch ms — set when a hook/OSC signal reports a turn completed. */
  turnEnded?: number;
  /** T123: true when the agent is waiting on the user (drives T141 attention inbox). */
  needsAttention?: boolean;
  /** At its prompt without having finished a turn: no question to answer */
  idleOnly?: boolean;
  /** From the CLI's own signal (hook or terminal report): it says itself when it asks */
  reported?: boolean;
  /** A terminal's session became an agent: its new name, and that it runs over a shell */
  alias?: string | null;
  launchedInShell?: boolean;
  /** When the status last changed (ms), durable across app restarts */
  statusChangedAt?: number;
}

interface SystemMetricsEvent {
  cpu: { usage: number; cores: number; model: string };
  memory: { total: number; used: number; free: number; usagePercent: number };
  disk: { total: number; used: number; free: number; usagePercent: number };
  uptime: number;
  usage?: {
    exegolCpu: number;
    exegolMemory: number;
    agentsCpu: number;
    agentsMemory: number;
    agentProcesses: number;
  } | null;
}

interface PipelineStatusEvent {
  runId: string;
  projectId: string;
  status: string;
  currentStepIndex: number;
  stepLabel: string | null;
  timestamp: number;
}

interface Window {
  api: {
    trpc: {
      invoke: (path: string, input: unknown) => Promise<unknown>;
    };
    terminal: {
      onData: (id: string, callback: (data: string, seq?: number) => void) => () => void;
      write: (id: string, data: string) => void;
      resize: (id: string, cols: number, rows: number) => void;
      getSnapshot: (id: string) => Promise<import("@exegol/shared").LiveSnapshot | null>;
      mountLog: (id: string, stats: import("@exegol/shared").MountStats) => void;
      hasContent: (id: string) => Promise<boolean>;
      /** T178: report whether this view can draw the agent. A repaint, when one
       *  is needed, arrives on terminal:data so it stays ordered. */
      setVisible: (id: string, visible: boolean, viewId: string, fresh?: boolean) => Promise<void>;
      redraw: (id: string) => void;
      clear: (id: string) => void;
      gpuRepainted?: (report: import("@exegol/shared").GpuRepaintReport) => void;
      gpuStats?: (stats: { views: number; webgl: number; capped: boolean }) => void;
      getSize: (id: string) => Promise<{ cols: number; rows: number } | null>;
      onResized: (id: string, callback: (cols: number, rows: number) => void) => () => void;
      saveClipboardImage: () => Promise<string | null>;
    };
    app: {
      getVersion: () => Promise<string>;
      getPlatform: () => string;
      zoom: (action: "in" | "out" | "reset") => void;
      quit: () => void;
    };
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
    ) => () => void;
    onPaneSwitcherKey: (
      callback: (key: { kind: "tab" | "release"; shift?: boolean }) => void,
    ) => () => void;
    dialog: {
      showOpenDialog: (
        options: Record<string, unknown>,
      ) => Promise<{ canceled: boolean; filePaths: string[] }>;
    };
    windowControls: {
      minimize: () => void;
      maximize: () => void;
      close: () => void;
      appMenu: (x: number, y: number) => void;
    };
    pathForFile?: (file: File) => string;
    onAgentStatus: (callback: (event: AgentStatusEvent) => void) => () => void;
    onPrWatch: (
      callback: (event: { agentId: string; projectId: string; reason?: string }) => void,
    ) => () => void;
    /** What a turn is doing, from the hook's tool name; never its input */
    onAgentActivity: (
      callback: (event: {
        agentId: string;
        activity: import("@exegol/shared").DeskActivity | null;
      }) => void,
    ) => () => void;
    onMessageHeld: (callback: (event: { agentId: string; reason: string }) => void) => () => void;
    onAgentRenamed: (
      callback: (event: { agentId: string; cliName: string; alias: string | null }) => void,
    ) => () => void;
    onChatUpdated: (callback: (event: { agentId: string }) => void) => () => void;
    onInboxChanged: (callback: () => void) => () => void;
    onNotesChanged: (callback: () => void) => () => void;
    onViewsChanged: (
      callback: (event: {
        projectId: string;
        run: number;
        view?: import("@exegol/shared").ViewEntry;
        state?: import("@exegol/shared").ViewsState;
      }) => void,
    ) => () => void;
    onProjectsChanged: (callback: () => void) => () => void;
    onRepoCommandsReview: (callback: (event: { folder: string }) => void) => () => void;
    onCommanderAlert: (
      callback: (event: { message: string; sound: boolean }) => void,
    ) => () => void;
    onCommanderOpen: (callback: () => void) => () => void;
    onGenUiNeedsYou: (
      callback: (event: {
        agentId: string;
        projectId: string;
        paneId: string;
        open: boolean;
      }) => void,
    ) => () => void;
    onGenUiFocusSession: (
      callback: (event: { agentId: string; projectId: string }) => void,
    ) => () => void;
    genUi: {
      get: () => Promise<import("@exegol/shared").GenUiView[]>;
      waiting: () => Promise<string[]>;
      answer: (
        id: string,
        answer: import("@exegol/shared").GenUiAnswer,
      ) => Promise<{ ok?: true; error?: string }>;
      focusSession: (id: string) => void;
      fit: (height: number) => void;
      onChanged: (callback: () => void) => () => void;
    };
    onCommanderUnread: (
      callback: (event: import("@exegol/shared").CommanderUnread) => void,
    ) => () => void;
    onCommanderRestart: (callback: (event: { agentId: string }) => void) => () => void;
    onCliIdleRestart: (callback: (event: { agentId: string }) => void) => () => void;
    onStuckTurn: (
      callback: (event: { agentId: string; projectId: string; reason: string }) => void,
    ) => () => void;
    onResourceAlert: (
      callback: (event: { agentId: string; projectId: string; reason: string }) => void,
    ) => () => void;
    onCliSelfUpdated: (
      callback: (event: import("./stores/cli-self-updates").CliSelfUpdate) => void,
    ) => () => void;
    onIdleSuspended: (
      callback: (event: import("./hooks/use-idle-suspend").IdleSuspendEvent) => void,
    ) => () => void;
    onWorktreesHeavy: (
      callback: (event: import("@exegol/shared").WorktreesHeavyEvent) => void,
    ) => () => void;
    onSessionsLost: (callback: () => void) => () => void;
    onResumeMissed: (
      callback: (event: {
        agentId: string;
        projectId: string;
        cliType: string;
        byId: boolean;
      }) => void,
    ) => () => void;
    /** Exegol gained or lost the focus (another app took it; not a webview or our own windows) */
    onWindowFocus: (callback: (focused: boolean) => void) => () => void;
    onPipelineStatus: (callback: (event: PipelineStatusEvent) => void) => () => void;
    /** T200.5: an agent's turn changes were recorded or undone */
    onTurnChanges: (callback: (event: { agentId: string }) => void) => () => void;
    /** Startup reattach progress (each session back, then done) */
    onRecoveryProgress: (
      callback: (state: import("@exegol/shared").SessionRecoveryState) => void,
    ) => () => void;
    onMetrics: (callback: (metrics: SystemMetricsEvent) => void) => () => void;
    dictation: {
      sendAudio: (sessionId: string, samples: Float32Array) => void;
      markBrowser: (input: { paneId: string; projectId: string }) => Promise<boolean>;
      insertInBrowser: (input: {
        paneId: string;
        projectId: string;
        text: string;
      }) => Promise<boolean>;
      testMic: () => Promise<import("@exegol/shared").MicStatus>;
      onPartial: (
        callback: (event: import("@exegol/shared").DictationPartialEvent) => void,
      ) => () => void;
      onEngine: (
        callback: (event: { state: import("@exegol/shared").DictationEngineState }) => void,
      ) => () => void;
      onKey: (
        callback: (
          event:
            | { kind: "down" | "up" | "escape" | "enter" | "pause" }
            | { kind: "limit"; sessionId: string; maxSeconds: number },
        ) => void,
      ) => () => void;
      onDone: (callback: () => void) => () => void;
    };
    simulator: {
      startStream: (paneId: string, udid: string) => Promise<boolean>;
      setVisible: (paneId: string, visible: boolean) => void;
      stopStream: (paneId: string) => void;
      onFrame: (
        paneId: string,
        callback: (jpeg: Uint8Array, capturedAt: number) => void,
      ) => () => void;
      onState: (callback: (event: import("@exegol/shared").SimStreamEvent) => void) => () => void;
    };
    onGpuProcessGone?: (callback: (event: { domOnly: boolean }) => void) => () => void;
    gpuDomOnly?: () => Promise<boolean>;
    onSidecarHealth: (
      callback: (event: import("@exegol/shared").SidecarHealth) => void,
    ) => () => void;
    onUsageUpdated: (callback: () => void) => () => void;
    onModelProgress: (
      callback: (event: import("@exegol/shared").ModelProgressEvent) => void,
    ) => () => void;
    speech: {
      speak: (
        input: import("@exegol/shared").SpeakRequest,
      ) => Promise<import("@exegol/shared").SpeakResult>;
      stop: (id?: string) => Promise<void>;
      reading: (on: boolean) => Promise<void>;
      onAudio: (callback: (event: import("@exegol/shared").SpeechAudioEvent) => void) => () => void;
      onEnd: (callback: (event: import("@exegol/shared").SpeechEndEvent) => void) => () => void;
    };
    /** T200.4: an agent's follow-up queue changed */
    onFollowUps: (
      callback: (event: import("@exegol/shared").FollowUpsChangedEvent) => void,
    ) => () => void;
    onNotificationNavigate?: (callback: (data: { agentId: string }) => void) => () => void;
    /** Toggle the app's own DevTools (TitleBar button) */
    toggleDevTools?: () => void;
    reportError?: (source: string, message: string, stack: string) => void;
    perfReport: (report: import("@exegol/shared").PerfReport | "start" | "stop") => void;
    onDeepLinkOpenPath?: (callback: (data: { path: string }) => void) => () => void;
    onDeepLinkCapture?: (
      callback: (data: import("@exegol/shared").CaptureLink) => void,
    ) => () => void;
    updater: {
      check: () => Promise<void>;
      install: () => Promise<void>;
      onStatus: (callback: (status: unknown) => void) => () => void;
    };
    // T102: Design Mode + QA — browser pane inspection
    browser: {
      /** `webContentsId`: the pane's own webview; without it the window's first one */
      executeJs: (code: string, webContentsId?: number) => Promise<unknown>;
      captureScreenshot: (webContentsId?: number) => Promise<string | null>;
      saveScreenshot: (
        webContentsId: number,
        target: "file" | "clipboard",
        fullPage: boolean,
      ) => Promise<"saved" | "copied" | "canceled" | "failed">;
      onZoomKey: (
        callback: (key: { paneId: string; action: import("@exegol/shared").ZoomAction }) => void,
      ) => () => void;
      registerPane: (paneId: string, projectId: string, webContentsId: number) => Promise<boolean>;
      control: (paneId: string, action: "take-over" | "hand-back") => Promise<boolean>;
      agentStates: () => Promise<import("@exegol/shared").AgentBrowserPaneState[]>;
      onAgentState: (
        callback: (state: import("@exegol/shared").AgentBrowserPaneState) => void,
      ) => () => void;
      onOpenRequest: (
        callback: (req: {
          requestId: string;
          projectId: string;
          agentId: string;
          url: string;
          fresh?: boolean;
        }) => void,
      ) => () => void;
      openResult: (result: {
        requestId: string;
        paneId?: string;
        reused?: boolean;
        error?: string;
      }) => Promise<void>;
      onCloseRequest: (callback: (paneId: string) => void) => () => void;
      onPageDialog: (
        callback: (dialog: {
          id: string;
          paneId: string;
          type: "alert" | "confirm" | "prompt";
          host: string;
          message: string;
          defaultPrompt: string;
          offerBlock: boolean;
        }) => void,
      ) => () => void;
      onPageDialogClosed: (callback: (closed: { id: string }) => void) => () => void;
      answerPageDialog: (answer: { id: string; ok: boolean; text?: string }) => Promise<boolean>;
      blockPageDialogs: (id: string) => Promise<boolean>;
      onPermissionRequest: (
        callback: (request: { id: string; paneId: string; host: string; what: string }) => void,
      ) => () => void;
      onPermissionClosed: (callback: (closed: { id: string }) => void) => () => void;
      onPermissionNotice: (
        callback: (notice: { paneId: string; kind: "location-off" }) => void,
      ) => () => void;
      answerPermission: (
        id: string,
        answer: import("@exegol/shared").PermissionAnswer,
      ) => Promise<boolean>;
    };
    onPreviewLink: (
      callback: (link: { from: string; url: string; host: string; dropped: boolean }) => void,
    ) => () => void;
    onMcpStatus: (callback: (event: import("@exegol/shared").McpStatusEvent) => void) => () => void;
    floating: {
      open: (config: {
        paneId: string;
        type: "terminal" | "browser" | "chat";
        title: string;
        agentId?: string;
        url?: string;
        projectId?: string;
        viewport?: string;
        inactive?: boolean;
      }) => Promise<void>;
      close: (paneId: string) => Promise<void>;
      selfClose: () => void;
      selfToggleDevTools: () => void;
      reportPage: (url: string) => void;
      onClosed: (callback: (paneId: string, page?: string) => void) => () => void;
    };
    // T120: Settings as a separate BrowserWindow
    settings: {
      open: (
        tab?:
          | "general"
          | "statusbar"
          | "clis"
          | "terminal"
          | "shortcuts"
          | "apikeys"
          | "models"
          | "dictation"
          | "storage",
      ) => Promise<void>;
      selfClose: () => void;
      showDashboard: () => void;
      onNavigate: (callback: (tab: string) => void) => () => void;
      broadcastChanged: () => void;
      onChanged: (callback: () => void) => () => void;
    };
  };
}
