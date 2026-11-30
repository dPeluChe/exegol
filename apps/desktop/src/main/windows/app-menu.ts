import { homedir } from "node:os";
import { dirname } from "node:path";
import { testBuildOf, type ZoomAction } from "@exegol/shared";
import {
  app,
  type BaseWindow,
  BrowserWindow,
  dialog,
  Menu,
  type MenuItemConstructorOptions,
  shell,
  type WebContents,
} from "electron";
import { _getFullPath } from "../agents/shell-path";
import { showMainWindowWith } from "../bootstrap/window";
import { LOG_DIR } from "../lib/logger";
import { EXEGOL_REPO_URL } from "../lib/repo";
import { installCli, uninstallCli } from "../system/cli-installer";
import { cliPathHint } from "../system/cli-path-hint";
import type { AppKeyAction } from "./app-keys";
import { openSettingsWindow } from "./settings";

/**
 * Install a custom application menu on macOS.
 *
 * The default Electron menu on macOS binds Cmd+W to "Close Window", which
 * kills the main window. We want Cmd+W to close a pane (or a tab if the
 * pane is the last one) — matching terminal emulator conventions. The
 * renderer already has a Cmd+W handler; we just need to prevent the
 * default menu item from intercepting the accelerator first.
 *
 * Strategy: emit a custom IPC event to the focused renderer that the
 * `useHotkeys` hook listens to for the close-pane behavior. Only Cmd+Q
 * closes the actual window.
 */
export function installAppMenu(): void {
  const test = testBuildOf(app.getVersion());
  if (test) {
    app.setAboutPanelOptions({
      applicationVersion: app.getVersion(),
      version: `TEST build, commit ${test.commit}${test.dirty ? " + local changes" : ""}`,
    });
  }
  if (process.platform !== "darwin") {
    // Frameless window: no menu bar; the title bar's menu button pops up `popupAppMenu`
    Menu.setApplicationMenu(null);
    return;
  }

  const template: MenuItemConstructorOptions[] = [
    {
      label: app.name,
      submenu: [
        { role: "about" },
        { type: "separator" },
        {
          label: "Preferences…",
          accelerator: "Cmd+,",
          click: () => openSettingsWindow(),
        },
        { type: "separator" },
        { role: "services" },
        { type: "separator" },
        { role: "hide" },
        { role: "hideOthers" },
        { role: "unhide" },
        { type: "separator" },
        { role: "quit", label: `Quit ${app.name}`, accelerator: "Cmd+Q" },
      ],
    },
    {
      label: "File",
      submenu: [
        {
          label: "New Tab",
          accelerator: "Cmd+T",
          click: (_item, browserWindow) =>
            sendToRenderer(browserWindow as BaseWindow | undefined, "menu:new-tab"),
        },
        {
          label: "Close Pane",
          accelerator: "Cmd+W",
          // Main window: intercept and close the focused pane (not the
          // whole window). Auxiliary windows (settings, floating PiP)
          // close themselves — they don't have pane state.
          click: (_item, browserWindow) =>
            handleCloseAccelerator(browserWindow as BaseWindow | undefined),
        },
        {
          label: "Open Location",
          accelerator: "Cmd+L",
          // A menu accelerator also fires while a page inside a webview has the focus
          click: (_item, browserWindow) =>
            sendToRenderer(browserWindow as BaseWindow | undefined, "menu:focus-location"),
        },
        { type: "separator" },
        ...cliItems(),
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "pasteAndMatchStyle" },
        { role: "delete" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        {
          label: "Reload",
          accelerator: "CmdOrCtrl+R",
          click: (_item, browserWindow) =>
            handleReloadAccelerator(browserWindow as BaseWindow | undefined),
        },
        { role: "forceReload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        // Cmd+0 is the ninth live tab (Cmd+2..9, 0); Reset Zoom moves to Cmd+Shift+0
        { role: "resetZoom", accelerator: "CmdOrCtrl+Shift+0" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Window",
      submenu: [{ role: "minimize" }, { role: "zoom" }, { type: "separator" }, { role: "front" }],
    },
    { role: "help", submenu: helpItems() },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function cliItems(): MenuItemConstructorOptions[] {
  return [
    { label: "Install 'exegol' CLI", click: () => handleInstallCli() },
    { label: "Uninstall 'exegol' CLI", click: () => handleUninstallCli() },
  ];
}

function helpItems(): MenuItemConstructorOptions[] {
  return [
    { label: "Report a Bug…", click: () => showMainWindowWith("menu:report-bug") },
    { label: "Open Logs Folder", click: () => void shell.openPath(LOG_DIR) },
    { label: "Restart Terminals…", click: () => showMainWindowWith("menu:restart-terminals") },
    { type: "separator" },
    { label: "Learn More", click: () => shell.openExternal(EXEGOL_REPO_URL) },
  ];
}

/** Labels only: use-hotkeys and webview-keys handle these keys */
const keys = (accelerator: string) => ({ accelerator, registerAccelerator: false });

/** Linux and Windows: the macOS menu bar's entries, from the title bar's menu button. No Edit
 *  menu (the button holds the focus) */
export function popupAppMenu(win: BrowserWindow, x: number, y: number): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: "File",
      submenu: [
        {
          label: "New Tab",
          ...keys("Ctrl+Shift+T"),
          click: () => win.webContents.send("menu:new-tab"),
        },
        {
          label: "Close Pane",
          ...keys("Ctrl+Shift+W"),
          click: () => win.webContents.send("menu:close-pane"),
        },
        {
          label: "Open Location",
          ...keys("Ctrl+Shift+L"),
          click: () => win.webContents.send("menu:focus-location"),
        },
        { type: "separator" },
        { label: "Settings…", ...keys("Ctrl+Shift+,"), click: () => openSettingsWindow() },
        { type: "separator" },
        // POSIX script and links: no Windows form of the CLI ships yet
        ...(process.platform === "win32" ? [] : [...cliItems(), { type: "separator" as const }]),
        { label: `Quit ${app.name}`, ...keys("Ctrl+Shift+Q"), click: () => app.quit() },
      ],
    },
    {
      label: "View",
      submenu: [
        { label: "Reload", ...keys("Ctrl+Shift+R"), click: () => handleReloadAccelerator(win) },
        { label: "Force Reload", click: () => win.webContents.reloadIgnoringCache() },
        { label: "Toggle Developer Tools", click: () => win.webContents.toggleDevTools() },
        { type: "separator" },
        {
          label: "Actual Size",
          ...keys("Ctrl+Shift+Alt+0"),
          click: () => zoomWindow(win.webContents, "reset"),
        },
        {
          label: "Zoom In",
          ...keys("Ctrl+Shift+="),
          click: () => zoomWindow(win.webContents, "in"),
        },
        {
          label: "Zoom Out",
          ...keys("Ctrl+Shift+-"),
          click: () => zoomWindow(win.webContents, "out"),
        },
        { type: "separator" },
        { label: "Toggle Full Screen", click: () => win.setFullScreen(!win.isFullScreen()) },
      ],
    },
    {
      label: "Window",
      submenu: [
        { label: "Minimize", click: () => win.minimize() },
        {
          label: win.isMaximized() ? "Restore" : "Maximize",
          click: () => (win.isMaximized() ? win.unmaximize() : win.maximize()),
        },
      ],
    },
    { label: "Help", submenu: [...helpItems(), { role: "about" }] },
  ];
  Menu.buildFromTemplate(template).popup({ window: win, x: Math.round(x), y: Math.round(y) });
}

/** Zoom the Exegol UI of a window, as the macOS menu's zoom roles do */
export function zoomWindow(contents: WebContents, action: ZoomAction): void {
  if (action === "reset") contents.setZoomLevel(0);
  else contents.setZoomLevel(contents.getZoomLevel() + (action === "in" ? 0.5 : -0.5));
}

/** Off macOS: an app chord pressed in a webview page, run as its macOS menu item would */
export function runAppKey(action: AppKeyAction, win: BrowserWindow): void {
  if (action === "close-pane") handleCloseAccelerator(win);
  else if (action === "reload") handleReloadAccelerator(win);
  else if (action === "reset-zoom") zoomWindow(win.webContents, "reset");
  else if (action === "quit") app.quit();
  else win.webContents.send(`menu:${action}`);
}

/** T155.6: symlink resources/bin/exegol onto PATH and report the result. */
function handleInstallCli(): void {
  try {
    const target = installCli();
    const hint = cliPathHint(target, _getFullPath(), homedir(), process.env.SHELL);
    const pathNote = hint
      ? `\n\n${dirname(target)} is not on your PATH. Add this line to ${hint.file}, then open a new terminal:\n${hint.line}`
      : "";
    void dialog.showMessageBox({
      type: "info",
      message: "exegol CLI installed",
      detail: `Installed at ${target}. Run \`exegol .\` in any project to open it here.${pathNote}`,
    });
  } catch (err) {
    dialog.showErrorBox(
      "Could not install the exegol CLI",
      err instanceof Error ? err.message : String(err),
    );
  }
}

function handleUninstallCli(): void {
  try {
    const removed = uninstallCli();
    void dialog.showMessageBox({
      type: "info",
      message: removed.length > 0 ? "exegol CLI uninstalled" : "exegol CLI was not installed",
      detail: removed.length > 0 ? `Removed ${removed.join(", ")}` : undefined,
    });
  } catch (err) {
    dialog.showErrorBox(
      "Could not uninstall the exegol CLI",
      err instanceof Error ? err.message : String(err),
    );
  }
}

function sendToRenderer(win: BaseWindow | undefined, channel: string): void {
  // Electron's click handler signature gives us BaseWindow, but only
  // BrowserWindow has webContents. Guard with an instance check.
  const candidate = win ?? BrowserWindow.getFocusedWindow();
  if (!candidate || candidate.isDestroyed()) return;
  if (candidate instanceof BrowserWindow) {
    candidate.webContents.send(channel);
  }
}

/**
 * Cmd+W router: settings + floating windows close themselves; the main
 * window forwards to the renderer's pane-close handler.
 */
/** Cmd+R: the renderer reloads the focused browser pane's page, or the window when none is
 *  focused (a browser pane's reload used to reload all of Exegol). Settings has no panes */
function handleReloadAccelerator(win: BaseWindow | undefined): void {
  const candidate = win ?? BrowserWindow.getFocusedWindow();
  if (!(candidate instanceof BrowserWindow) || candidate.isDestroyed()) return;
  if (candidate.webContents.getURL().includes("settings=1")) candidate.webContents.reload();
  else candidate.webContents.send("menu:reload");
}

function handleCloseAccelerator(win: BaseWindow | undefined): void {
  const candidate = win ?? BrowserWindow.getFocusedWindow();
  if (!candidate || candidate.isDestroyed()) return;
  if (!(candidate instanceof BrowserWindow)) return;
  const url = candidate.webContents.getURL();
  if (url.includes("settings=1") || url.includes("floatingPane=")) {
    candidate.close();
    return;
  }
  candidate.webContents.send("menu:close-pane");
}
