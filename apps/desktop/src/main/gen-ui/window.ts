import {
  checkGenUiAnswer,
  type GenUiOutcome,
  type GenUiView,
  genUiAnswer,
  genUiEnded,
  genUiMessage,
  genUiOutcome,
} from "@exegol/shared";
import { BrowserWindow, ipcMain, type Rectangle, screen } from "electron";
import { sendSystemMessage } from "../agents/agent-messaging";
import { getMainWindow, showMainWindowWith } from "../bootstrap/window";
import { getDb } from "../db/client";
import { broadcast } from "../lib/event-bus";
import { logger } from "../lib/logger";
import {
  closeFloatingPane,
  floatingWindowOf,
  GEN_UI_PANE_PREFIX,
  openFloatingPane,
} from "../windows/floating";
import { genUiBounds } from "./bounds";
import { genUi, setGenUiEffects } from "./tools";

/** One window per project, a tab per session that asked: agents never stack windows */
const paneOf = (projectId: string) => `${GEN_UI_PANE_PREFIX}${projectId}`;
/** Window → its project: only windows main opened answer, and only for that project's UIs */
const owners = new Map<number, string>();
/** Where the person dragged each project's window, kept while the app runs */
const placedAt = new Map<string, { x: number; y: number }>();
/** The bounds main last gave each window: a move away from them is the person's */
const setByMain = new Map<number, Rectangle>();

const projectOf = (sender: Electron.WebContents) => owners.get(sender.id) ?? null;

function viewIn(projectId: string | null, id: unknown): GenUiView | null {
  if (!projectId) return null;
  return genUi.inProject(projectId).find((v) => v.id === id) ?? null;
}

function showTab(view: GenUiView): void {
  const pane = paneOf(view.projectId);
  const open = floatingWindowOf(pane);
  if (open) {
    open.webContents.send("genui:changed");
    return;
  }
  const win: BrowserWindow = openFloatingPane({
    paneId: pane,
    type: "ui",
    title: view.projectName,
    projectId: view.projectId,
    inactive: true,
  });
  const wcId = win.webContents.id;
  const projectId = view.projectId;
  owners.set(wcId, projectId);
  const at = placedAt.get(projectId);
  place(win, wcId, projectId, at ? { ...win.getBounds(), ...at } : win.getBounds());
  const notePlaced = () => {
    if (win.isDestroyed()) return;
    const now = win.getBounds();
    const mine = setByMain.get(wcId);
    if (!mine || now.x !== mine.x || now.y !== mine.y)
      placedAt.set(projectId, { x: now.x, y: now.y });
  };
  // "move", not "moved": Linux emits only "move"; main's own setBounds matches setByMain
  win.on("move", notePlaced);
  win.on("close", notePlaced);
  // Closing the window closes every tab still in it
  win.on("closed", () => {
    owners.delete(wcId);
    setByMain.delete(wcId);
    for (const v of genUi.inProject(projectId)) {
      genUi.finish(v.agentId, v.id, genUiEnded("closed", v.title), true);
      logger.info(`[GenUi] ${v.agentId} ${v.kind} -> closed`);
    }
  });
}

/** The display Exegol's main window is on, or, once placed, the one the person put it on */
function workAreaFor(at: Rectangle, placed: boolean): Rectangle {
  const main = getMainWindow();
  const anchor = placed || !main || main.isDestroyed() ? at : main.getBounds();
  return screen.getDisplayMatching(anchor).workArea;
}

const sameBounds = (a: Rectangle, b: Rectangle) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

function place(win: BrowserWindow, wcId: number, projectId: string, from: Rectangle): void {
  const placed = placedAt.has(projectId);
  const bounds = genUiBounds(from, from.height, workAreaFor(from, placed), placed);
  setByMain.set(wcId, bounds);
  win.setBounds(bounds);
}

function closeTab(view: GenUiView): void {
  const pane = paneOf(view.projectId);
  if (genUi.inProject(view.projectId).length === 0) closeFloatingPane(pane);
  else floatingWindowOf(pane)?.webContents.send("genui:changed");
}

/** The person's own input, not another agent's: labelled as the answer to that UI */
function deliver(view: GenUiView, outcome: GenUiOutcome): boolean {
  const sent = sendSystemMessage(getDb(), {
    toAgentId: view.agentId,
    source: "Exegol UI",
    text: genUiMessage(view.id, outcome),
  });
  return sent !== null;
}

export function registerGenUiWindows(): void {
  setGenUiEffects({
    show: showTab,
    close: closeTab,
    needsYou: (view, open) =>
      broadcast("genui:needs-you", {
        agentId: view.agentId,
        projectId: view.projectId,
        paneId: paneOf(view.projectId),
        open,
      }),
    deliver,
  });

  ipcMain.handle("genui:get", (event) => {
    const projectId = projectOf(event.sender);
    return projectId ? genUi.inProject(projectId) : [];
  });

  ipcMain.handle("genui:answer", (event, id: unknown, raw: unknown) => {
    const view = viewIn(projectOf(event.sender), id);
    if (!view) return { error: "This UI is no longer open" };
    const parsed = genUiAnswer.safeParse(raw);
    if (!parsed.success) return { error: "Invalid answer" };
    const problem = checkGenUiAnswer(view, parsed.data);
    if (problem) return { error: problem };
    const outcome = genUiOutcome(view, parsed.data);
    const result = genUi.finish(view.agentId, view.id, outcome);
    logger.info(`[GenUi] ${view.agentId} ${view.kind} -> ${outcome.status} (${result})`);
    if (result === "undelivered") {
      return { error: "Could not reach the session right now. Try again, or keep it open." };
    }
    return result === "ok" ? { ok: true } : { error: "This UI is no longer open" };
  });

  // The page reports its content's height: the window fits it, centered until the person moves it
  ipcMain.on("genui:fit", (event, height: unknown) => {
    const projectId = projectOf(event.sender);
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!projectId || !win || typeof height !== "number" || !Number.isFinite(height)) return;
    const placed = placedAt.has(projectId);
    const current = win.getBounds();
    // The page measures CSS px; the window is sized in DIPs, which differ under app zoom
    const dips = height * event.sender.getZoomFactor();
    const bounds = genUiBounds(current, dips, workAreaFor(current, placed), placed);
    if (sameBounds(bounds, current)) return;
    setByMain.set(event.sender.id, bounds);
    win.setBounds(bounds);
  });

  // The main window drops "needs you" items left from a UI that is no longer open (a reload)
  ipcMain.handle("genui:waiting", () => genUi.waitingAgents());

  ipcMain.on("genui:focus", (event, id: unknown) => {
    const view = viewIn(projectOf(event.sender), id);
    if (view) {
      showMainWindowWith("genui:focus-session", {
        agentId: view.agentId,
        projectId: view.projectId,
      });
    }
  });
}
