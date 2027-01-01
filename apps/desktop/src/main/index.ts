import { join } from "node:path";
import { app, dialog, globalShortcut, shell } from "electron";
import { stopSweep } from "./agents/agent-message-sweep";
import { seedAgentLinkCache } from "./agents/agent-messaging";
import { startCliIdleRestart } from "./agents/cli-idle-restart-sweep";
import { startIdleSuspend } from "./agents/idle-suspend-sweep";
import { getAgentManager } from "./agents/manager";
import { cleanupOldEvents, startNotifyHandler, stopNotifyHandler } from "./agents/notify-handler";
import { startQuestionWatch } from "./agents/question-watch";
import { getQueueExecutor } from "./agents/queue";
import { getProviderRegistry } from "./agents/registry";
import { warmShellPath } from "./agents/shell-path";
import { startStuckTurnSweep } from "./agents/stuck-turn-sweep";
import { ensureAgentWrappers, sweepStaleAgentEvents } from "./agents/wrappers";
import { installDeepLinkHandling } from "./bootstrap/deep-link";
import { enableShortcutsPortal, registerGlobalHotkey } from "./bootstrap/global-hotkey";
import { registerIpcHandlers } from "./bootstrap/ipc-handlers";
import { cleanupStaleData, runStartupRecovery } from "./bootstrap/recovery";
import { installSignalHandlers, runTeardown } from "./bootstrap/shutdown";
import { endMark, startMark } from "./bootstrap/startup-timings";
import { createWindow, showMainWindow } from "./bootstrap/window";
import { migrateBrowserCookies } from "./browser/browser-cookies";
import { clearBrowserCachesAtStart } from "./browser/cache-at-start";
import { installAgentBrowser } from "./browser/electron-host";
import { plainChromeUserAgent } from "./browser/user-agent";
import { startCommanderFeed } from "./commander/feed-sweep";
import { closeDatabase, getDb, initializeDatabase } from "./db/client";
import { getAppSettingsOrDefaults } from "./db/queries/settings";
import { stopEngine } from "./dictation/engine";
import { forwardDictationEscape, forwardDictationKeys } from "./dictation/keys";
import { releaseMediaNow } from "./dictation/media-pause";
import { applyDictationSettings, dictationSettings } from "./dictation/service";
import { installPreviewSession, registerPreviewScheme } from "./files-preview/preview-host";
import { registerGenUiWindows } from "./gen-ui/window";
import { startInboxNotices } from "./inbox/notice-sweep";
import { startPrWatch, stopPrWatch } from "./integrations/github/pr-watch";
import { registerDictationIpc } from "./ipc/procedures/dictation";
import { registerSimulatorIpc } from "./ipc/procedures/simulator";
import { registerTrpcIpcHandler } from "./ipc/trpc-ipc";
import { DATA_DIR_OVERRIDE, OWNS_USER_CONFIG } from "./lib/data-dir";
import { broadcast } from "./lib/event-bus";
import { flushLogSync, logger, markShutdown, startLogFile } from "./lib/logger";
import { startStallWatch, trackTask } from "./lib/main-stalls";
import { clearUntilQuit } from "./lib/until-quit";
import { installAgentCli } from "./mcp/agent-cli-install";
import {
  ensureExegolMcpServerStarted,
  getMcpAgentStates,
  setMcpStatusListener,
  setMcpVerboseLogging,
  stopExegolMcpServer,
} from "./mcp/exegol-server";
import { getMcpHost } from "./mcp/host";
import { setActivityChannelDb } from "./notifications/channels/activity";
import { setDesktopChannelDb } from "./notifications/channels/desktop";
import { installSessionPermissions } from "./permissions/session";
import { getPipelineExecutor } from "./pipeline/executor";
import { getSchedulerEngine } from "./scheduler/engine";
import { stopAllStreams } from "./simulator/stream";
import { ensureDefaultSkills } from "./skills/discovery";
import { ensureCanonicalPaths } from "./skills/paths";
import { registerSpeechIpc } from "./speech/ipc";
import { stopSpeechEngine } from "./speech/tts-engine";
import { offerMoveToApplications, relocateAppPaths } from "./system/app-relocation";
import { integrateAppImage } from "./system/appimage-integration";
import { initAutoUpdater, stopAutoUpdater } from "./system/auto-updater";
import { captureConsole } from "./system/console-capture";
import { handleGpuProcessGone, startGpuWatch, stopGpuWatch } from "./system/gpu-watch";
import { scheduleHousekeeping } from "./system/housekeeping";
import { trackIpcHandlers } from "./system/ipc-tracking";
import { backfillProjectIcons } from "./system/project-icons";
import { startResourceWatch } from "./system/resource-watch-sweep";
import { anyWindowVisible, startMetricsCollector, stopMetricsCollector } from "./system/resources";
import { profileStartupIfAsked } from "./system/startup-profile";
import { destroyTray, initTray } from "./system/tray";
import { checkUpdateHealth } from "./system/update-health";
import { startWorkGuard } from "./system/work-guard";
import { scheduleMergedWorktreeSweep } from "./system/worktree-merged-sweep";
import { getPtyHost } from "./terminal/pty-host";
import { ensureShellIntegration, ensureShellWrappers } from "./terminal/shell-wrappers";
import { startSidecarHealthWatch, stopSidecarHealthWatch } from "./terminal/sidecar-health-watch";
import { scheduleUsageImport } from "./tokens/usage-import";
import { clearAllViews } from "./views/pass";
import { installAppMenu } from "./windows/app-menu";
import { closeAllFloatingPanes, registerFloatingIpcHandlers } from "./windows/floating";
import { closeSettingsWindow, registerSettingsIpcHandlers } from "./windows/settings";
import { forwardWebviewKeys } from "./windows/webview-keys";

app.setName("Exegol");
// Every page, browser panes included, presents as the Chrome it runs on
app.userAgentFallback = plainChromeUserAgent(app.userAgentFallback);
// T241: a side instance keeps its own userData, so its own DB and single-instance lock
if (DATA_DIR_OVERRIDE) app.setPath("userData", join(DATA_DIR_OVERRIDE, "userData"));
// After a GPU crash (moving the window across displays) Chromium may block WebGL for the
// origin until restart, leaving every terminal on the slower DOM renderer
app.disableDomainBlockingFor3DAPIs();
enableShortcutsPortal();

// Windows ties notifications and taskbar grouping to the installer's shortcut by this id
if (process.platform === "win32") app.setAppUserModelId("com.exegol.desktop");

const primaryInstance = installDeepLinkHandling();
if (primaryInstance) startLogFile();
registerPreviewScheme();

app.whenReady().then(async () => {
  if (!primaryInstance) return;
  profileStartupIfAsked();
  trackIpcHandlers();
  startStallWatch();
  startMark("appReady");
  checkUpdateHealth();
  // ─── Critical path: everything the window needs before first paint ──
  try {
    await initializeDatabase();
  } catch (err) {
    // A failed migration used to leave a running app with no window and no message
    logger.error("[Startup] database init failed", err);
    dialog.showErrorBox(
      "Exegol could not open its database",
      `${err instanceof Error ? err.message : String(err)}\n\nDatabase: ${app.getPath("userData")}/exegol.db`,
    );
    flushLogSync();
    app.exit(1);
    return;
  }
  endMark("dbInit");
  ensureExegolMcpServerStarted(getDb()); // T163: the socket belongs to the app
  setMcpStatusListener(() => broadcast("mcp:status", { agents: getMcpAgentStates(getDb()) }));
  seedAgentLinkCache(getDb()); // T162: warm the in-memory has-links set
  const settings = getAppSettingsOrDefaults(getDb());
  setMcpVerboseLogging(settings.mcpVerboseLogging === true);
  setDesktopChannelDb(getDb()); // T124: NotificationBus desktop channel settings lookup
  setActivityChannelDb(getDb());
  getProviderRegistry().loadFromDb(getDb()); // Load custom providers from DB
  registerTrpcIpcHandler();
  registerIpcHandlers();
  registerFloatingIpcHandlers();
  registerGenUiWindows();
  registerSettingsIpcHandlers();
  registerDictationIpc();
  registerSimulatorIpc();
  registerSpeechIpc();
  // Not with defaults: their retention would delete dictations the person keeps for longer
  try {
    applyDictationSettings(getDb(), dictationSettings(getDb()));
  } catch (err) {
    logger.warn("[Dictation] settings not applied at startup", err);
  }
  installSessionPermissions();
  installPreviewSession(getDb());
  installAgentBrowser(getDb());
  registerGlobalHotkey(settings.globalHotkey, showMainWindow);
  installAppMenu(); // Custom menu overrides Cmd+W to close pane, not window
  // ~/.agents/skills and the CLIs' links to it are shared: a side instance only reads them
  if (OWNS_USER_CONFIG) ensureCanonicalPaths();
  installAgentCli();
  // Before any pane loads: a project's first page in its own partition finds its logins there.
  // Capped, so a slow cookie store never holds the window back
  await Promise.race([
    migrateBrowserCookies(getDb()).catch((err) =>
      logger.warn("[Startup] browser cookie migration failed:", err),
    ),
    new Promise((resolve) => setTimeout(resolve, 3_000)),
  ]);
  endMark("criticalPath");
  // ────────────────────────────────────────────────────────────────────

  // Show window FIRST (fast TTI), then everything else in background
  trackTask("startup window", createWindow);
  warmShellPath();
  endMark("windowCreated");
  initTray();
  if (OWNS_USER_CONFIG) void offerMoveToApplications();
  else
    logger.info(
      "[DataDir] side instance (EXEGOL_DATA_DIR): own data; CLI configs, exegol:// and the app location left to the installed app",
    );

  // Background: non-blocking filesystem init (skills + wrappers)
  trackTask("startup files", () => {
    try {
      if (OWNS_USER_CONFIG) relocateAppPaths(getDb());
      if (OWNS_USER_CONFIG) ensureDefaultSkills();
      ensureShellWrappers();
      ensureShellIntegration();
      ensureAgentWrappers();
      // Off the quit path on purpose — see sweepStaleAgentEvents.
      sweepStaleAgentEvents();
    } catch (err) {
      logger.error("[Startup] FS init failed (non-fatal):", err);
    }
  });

  // Background: stale data cleanup (not needed before first paint)
  trackTask("startup cleanup", cleanupStaleData);
  // Once: projects added before icons were kept get theirs (off the startup path)
  setTimeout(() => void backfillProjectIcons(getDb()).catch(() => {}), 5_000);

  // Background: sidecar connection + agent recovery (non-blocking). The scheduler waits for it:
  // stopping an interrupted run's agent needs its reattached PTY
  void trackTask("startup recovery", runStartupRecovery).finally(() => {
    getSchedulerEngine().start(getDb());
    scheduleHousekeeping(getDb());
    scheduleMergedWorktreeSweep(getDb());
    void clearBrowserCachesAtStart(getDb());
    scheduleUsageImport(getDb());
    startIdleSuspend(getDb());
    startCliIdleRestart(getDb());
    startStuckTurnSweep(getDb());
    startResourceWatch(getDb());
    startQuestionWatch(getDb());
    startCommanderFeed(getDb());
    startInboxNotices(getDb());
  });

  // Background services (non-blocking, start after window)
  cleanupOldEvents(getDb());
  stopWorkGuard = startWorkGuard(getDb());
  startNotifyHandler((event) => {
    // tool_use fires on every tool call: logging it buried everything else in bug reports
    if (event.type !== "tool_use") {
      logger.info(`[NotifyHandler] Agent event: ${event.type} from ${event.agentId}`);
    }
    try {
      trackTask("agent file event", () => getAgentManager().handleAgentFileEvent(getDb(), event));
    } catch (err) {
      logger.warn("[NotifyHandler] Failed to apply agent event:", err);
    }
  });
  startMetricsCollector();
  startSidecarHealthWatch(() => getPtyHost().getSidecarClient());
  startGpuWatch();
  getQueueExecutor().start(getDb());
  getAgentManager().startShellPromotion(getDb(), () => !anyWindowVisible());
  startPrWatch();
  getPipelineExecutor().recoverOnStartup(getDb());
  // electron-updater caches by app name, not userData: a side instance would share it
  // Deferred: check for updates after window shows
  if (OWNS_USER_CONFIG) {
    initAutoUpdater().catch((err) => logger.warn("[AutoUpdater] Failed to load:", err));
  }
  if (OWNS_USER_CONFIG) integrateAppImage(); // Linux AppImage: a menu entry so it can be found again

  // Dock click: a floating or settings window left open used to count as "a
  // window exists", so the main one never came back
  app.on("activate", showMainWindow);
});

// Keep app alive in system tray — quit only from tray menu
app.on("window-all-closed", () => {});

// Prevent crash on write EIO during shutdown (PTY writes after pipe closed)
process.on("uncaughtException", (err) => {
  if (err.message?.includes("EIO") || err.message?.includes("EPIPE")) return;
  // To the log file, not just the console: a packaged app has no console
  logger.error("[Crash] Uncaught exception:", err);
  flushLogSync();
});
process.on("unhandledRejection", (reason) => {
  logger.error("[Crash] Unhandled rejection:", reason);
});
let stopWorkGuard: (() => void) | null = null;

app.on("web-contents-created", (_event, contents) => {
  captureConsole(contents);
  if (contents.getType() === "webview") {
    forwardWebviewKeys(contents);
    forwardDictationKeys(contents);
  }
  // Every Exegol window (settings and floating ones too, not only main): a link must not open
  // an Electron child window, which would hand the preload's window.api to that page
  if (contents.getType() === "window") {
    forwardDictationEscape(contents);
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url)) shell.openExternal(url).catch(() => {});
      return { action: "deny" };
    });
    // A plain link click navigated the window itself away from the app, preload included
    contents.on("will-navigate", (event, url) => {
      if (url.startsWith("file://") || url.startsWith(process.env.ELECTRON_RENDERER_URL ?? "\0"))
        return;
      event.preventDefault();
      if (/^https?:\/\//.test(url)) shell.openExternal(url).catch(() => {});
    });
  }
});

app.on("render-process-gone", (_event, contents, details) => {
  // A reload or a closed window, not a crash
  if (details.reason === "clean-exit") return;
  logger.error(
    `[Crash] Renderer gone (${details.reason}, exit ${details.exitCode}): ${contents.getURL()}`,
  );
});
app.on("child-process-gone", (_event, details) => {
  if (details.reason === "clean-exit") return;
  // Only Exegol kills its utility processes (the dictation probe and idle unload)
  if (details.type === "Utility" && details.reason === "killed") return;
  logger.error(
    `[Crash] ${details.type} process gone (${details.reason}, exit ${details.exitCode})${details.name ? `: ${details.name}` : ""}`,
  );
  // WebGL terminals stay blank after this (worst when the window was hidden): renderers rebuild
  if (details.type === "GPU") handleGpuProcessGone(details);
});

installSignalHandlers(() => runTeardown(teardownSteps()));

app.on("will-quit", () => {
  // Ordered by consequence: detach from the outside world, then stop our own
  // machinery, then close the database after every producer that can write to
  // it — notifyHandler, scheduler and queueExecutor all reach for the db from
  // callbacks, so closing earlier would let an in-flight one hit a dead handle.
  runTeardown(teardownSteps());
});

function teardownSteps() {
  return [
    { name: "globalShortcut", run: () => globalShortcut.unregisterAll() },
    { name: "floatingPanes", run: closeAllFloatingPanes },
    { name: "settingsWindow", run: closeSettingsWindow },
    { name: "dictationEngine", run: stopEngine },
    { name: "speechEngine", run: stopSpeechEngine },
    { name: "dictationMedia", run: releaseMediaNow },
    { name: "simulatorStreams", run: stopAllStreams },
    { name: "viewThumbnails", run: clearAllViews },
    // T145: close the MCP socket + revoke all tokens so shim calls fail fast
    // instead of hanging, and the socket file doesn't go stale on disk.
    { name: "mcpServer", run: stopExegolMcpServer },
    {
      name: "ptyHost",
      run: () => {
        // Sidecar mode: disconnect (sessions survive for reconnect on next
        // launch). Legacy mode: kill all subprocess PTY sessions.
        const ptyHost = getPtyHost();
        if (ptyHost.isUsingSidecar()) ptyHost.disconnectSidecar();
        else ptyHost.destroyAll();
      },
    },
    { name: "workGuard", run: () => stopWorkGuard?.() },
    { name: "tray", run: destroyTray },
    { name: "autoUpdater", run: stopAutoUpdater },
    { name: "notifyHandler", run: stopNotifyHandler },
    { name: "mcpHost", run: () => getMcpHost().disconnectAll() },
    { name: "scheduler", run: () => getSchedulerEngine().stop() },
    { name: "queueExecutor", run: () => getQueueExecutor().stop() },
    { name: "metrics", run: stopMetricsCollector },
    { name: "sidecarHealth", run: stopSidecarHealthWatch },
    { name: "gpuWatch", run: stopGpuWatch },
    { name: "messageSweep", run: stopSweep },
    { name: "prWatch", run: stopPrWatch },
    { name: "sweeps", run: clearUntilQuit },
    { name: "database", run: closeDatabase },
    // Last: it silences console output, and until now it ran FIRST — hiding
    // every [Shutdown] line in the dev terminal, the one place someone chasing
    // a hang would look.
    { name: "logger", run: markShutdown },
  ];
}
