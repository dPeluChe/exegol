import {
  checkGenUiAnswer,
  type GenUiOutcome,
  type GenUiView,
  genUiAnswer,
  genUiEnded,
  genUiMessage,
  genUiOutcome,
} from "@exegol/shared";
import { type BrowserWindow, ipcMain, type Rectangle } from "electron";
import { sendSystemMessage } from "../agents/agent-messaging";
import { showMainWindowWith } from "../bootstrap/window";
import { getDb } from "../db/client";
import { broadcast } from "../lib/event-bus";
import { logger } from "../lib/logger";
import {
  closeFloatingPane,
  floatingWindowOf,
  GEN_UI_PANE_PREFIX,
  openFloatingPane,
} from "../windows/floating";
import { genUi, setGenUiEffects } from "./tools";

/** One window per project, a tab per session that asked: agents never stack windows */
const paneOf = (projectId: string) => `${GEN_UI_PANE_PREFIX}${projectId}`;
/** Window → its project: only windows main opened answer, and only for that project's UIs */
const owners = new Map<number, string>();
let lastBounds: Rectangle | null = null;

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
  if (lastBounds) win.setBounds(lastBounds);
  win.on("close", () => {
    lastBounds = win.getBounds();
  });
  // Closing the window closes every tab still in it
  win.on("closed", () => {
    owners.delete(wcId);
    for (const v of genUi.inProject(projectId)) {
      genUi.finish(v.agentId, v.id, genUiEnded("closed", v.title), true);
      logger.info(`[GenUi] ${v.agentId} ${v.kind} -> closed`);
    }
  });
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
