import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { is } from "@electron-toolkit/utils";
import { app, BrowserWindow, screen } from "electron";
import windowStateKeeper from "electron-window-state";
import { z } from "zod";
import { logger } from "../lib/logger";
import { setStallWatchPace } from "../lib/main-stalls";
import { parseJson } from "../lib/parse-json";
import { fitSavedWindow } from "../lib/window-fit";
import { noteFirstPaint } from "../system/update-health";
import { registerMainWindow } from "../windows/floating";
import { getMainWindow, setMainWindowRef } from "../windows/main-window-ref";
import { registerMainWindowForSettings } from "../windows/settings";
import { deliverPendingDeepLink } from "./deep-link";
import { endMark } from "./startup-timings";

let mainWindow: BrowserWindow | null = null;

export { getMainWindow };

let focusRelayInstalled = false;

/** The app's focus for the main window's polls (TanStack focusManager) and the stall watch's pace:
 *  any Exegol window counts, so Settings or a PiP window does not pause the panes still on screen */
function installFocusRelay(): void {
  if (focusRelayInstalled) return;
  focusRelayInstalled = true;
  const send = (focused: boolean) => {
    setStallWatchPace(focused);
    const win = getMainWindow();
    if (win && !win.isDestroyed()) win.webContents.send("window:focus-changed", focused);
  };
  app.on("browser-window-focus", () => send(true));
  // Focus moving between our windows blurs one before the other gains it
  app.on("browser-window-blur", () =>
    setImmediate(() => {
      if (!BrowserWindow.getFocusedWindow()) send(false);
    }),
  );
}

const savedWindow = z
  .object({
    x: z.number(),
    y: z.number(),
    width: z.number(),
    height: z.number(),
  })
  .passthrough();

/** electron-window-state resets a window a few pixels off a display to its defaults, unmaximized,
 *  which resizes every live terminal on screen: fix the file before it reads it */
function keepSavedWindow(): void {
  const file = join(app.getPath("userData"), "window-state.json");
  try {
    const saved = parseJson(readFileSync(file, "utf-8"), savedWindow);
    const displays = screen.getAllDisplays().map((d) => d.bounds);
    const fitted = saved && fitSavedWindow(saved, displays, screen.getPrimaryDisplay().bounds);
    if (!fitted) return;
    writeFileSync(file, JSON.stringify(fitted));
    logger.info("[Window] saved position was off its display: moved onto one");
  } catch {
    // First launch: no file yet
  }
}

export function createWindow(): void {
  installFocusRelay();
  keepSavedWindow();
  const state = windowStateKeeper({
    defaultWidth: 1400,
    defaultHeight: 900,
  });

  mainWindow = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: "#09090b",
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 16, y: 16 },
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
    },
  });

  state.manage(mainWindow);

  // Closing leaves a destroyed object behind: the global hotkey called
  // isMinimized() on it, threw, and never opened a window again
  const win = mainWindow;
  setMainWindowRef(win);
  win.on("closed", () => {
    if (mainWindow === win) {
      mainWindow = null;
      setMainWindowRef(null);
    }
  });

  mainWindow.on("ready-to-show", () => {
    mainWindow?.show();
    endMark("firstPaint");
    noteFirstPaint();
  });

  if (mainWindow) {
    registerMainWindow(mainWindow);
    registerMainWindowForSettings(mainWindow);
  }

  // T155.6: deliver a deep link that arrived before (or during) load
  mainWindow.webContents.on("did-finish-load", () => {
    if (mainWindow) deliverPendingDeepLink(mainWindow);
  });

  if (is.dev && process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    mainWindow.loadFile(join(__dirname, "../renderer/index.html"));
  }
}

export function showMainWindow(): void {
  if (!mainWindow) {
    logger.info("[Window] main window was closed: opening it again");
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (mainWindow.isVisible()) mainWindow.focus();
  else mainWindow.show();
}

/** Shows the main window, opening it again if it was closed (on Linux and Windows the tray and
 *  notifications are the only way back), and sends it the message once its page has loaded */
export function showMainWindowWith(channel: string, payload?: unknown): void {
  showMainWindow();
  const win = mainWindow;
  if (!win) return;
  const send = () => win.webContents.send(channel, payload);
  if (win.webContents.isLoading()) win.webContents.once("did-finish-load", send);
  else send();
}
