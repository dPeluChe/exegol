import {
  checkGenUiAnswer,
  type GenUiOutcome,
  type GenUiView,
  genUiAnswer,
  genUiEnded,
  genUiOutcome,
} from "@exegol/shared";
import { type BrowserWindow, ipcMain, type Rectangle } from "electron";
import { sendSystemMessage } from "../agents/agent-messaging";
import { showMainWindowWith } from "../bootstrap/window";
import { getDb } from "../db/client";
import { broadcast } from "../lib/event-bus";
import { logger } from "../lib/logger";
import { closeFloatingPane, floatingWindowOf, openFloatingPane } from "../windows/floating";
import { genUi, setGenUiEffects } from "./tools";

const paneOf = (agentId: string) => `genui-${agentId}`;
/** Window → the session it belongs to: only windows main opened answer for a session */
const owners = new Map<number, string>();
let lastBounds: Rectangle | null = null;

function ownerOf(sender: Electron.WebContents): string | null {
  return owners.get(sender.id) ?? null;
}

function openWindow(view: GenUiView): void {
  const pane = paneOf(view.agentId);
  const open = floatingWindowOf(pane);
  if (open) {
    open.webContents.send("genui:changed");
    return;
  }
  const win: BrowserWindow = openFloatingPane({
    paneId: pane,
    type: "ui",
    title: view.sessionName,
    agentId: view.agentId,
    projectId: view.projectId,
    inactive: true,
  });
  const wcId = win.webContents.id;
  owners.set(wcId, view.agentId);
  if (lastBounds) win.setBounds(lastBounds);
  win.on("close", () => {
    lastBounds = win.getBounds();
  });
  win.on("closed", () => {
    owners.delete(wcId);
    const still = genUi.current(view.agentId);
    if (!still) return;
    genUi.finish(view.agentId, still.id, genUiEnded("closed", still.title));
    logger.info(`[GenUi] ${view.agentId} ${still.kind} -> closed`);
  });
}

/** The person's own input, not another agent's: labelled as the answer to that UI */
function deliver(view: GenUiView, outcome: GenUiOutcome): void {
  const { text, status, ...rest } = outcome;
  const json = JSON.stringify({ id: view.id, status, ...rest });
  sendSystemMessage(getDb(), {
    toAgentId: view.agentId,
    source: "Exegol UI",
    text: `Answer from the person to your ui_show ${view.id}: ${text}\n${json}`,
  });
}

export function registerGenUiWindows(): void {
  setGenUiEffects({
    show: openWindow,
    close: (agentId) => closeFloatingPane(paneOf(agentId)),
    needsYou: (view, open) =>
      broadcast("genui:needs-you", {
        agentId: view.agentId,
        projectId: view.projectId,
        paneId: paneOf(view.agentId),
        open,
      }),
    deliver,
  });

  ipcMain.handle("genui:get", (event) => {
    const agentId = ownerOf(event.sender);
    return agentId ? genUi.current(agentId) : null;
  });

  ipcMain.handle("genui:answer", (event, id: unknown, raw: unknown) => {
    const agentId = ownerOf(event.sender);
    const view = agentId ? genUi.current(agentId) : null;
    if (!agentId || !view || view.id !== id) return { error: "This UI is no longer open" };
    const parsed = genUiAnswer.safeParse(raw);
    if (!parsed.success) return { error: "Invalid answer" };
    const problem = checkGenUiAnswer(view, parsed.data);
    if (problem) return { error: problem };
    const outcome = genUiOutcome(view, parsed.data);
    genUi.finish(agentId, view.id, outcome);
    logger.info(`[GenUi] ${agentId} ${view.kind} -> ${outcome.status}`);
    return { ok: true };
  });

  ipcMain.on("genui:focus", (event) => {
    const agentId = ownerOf(event.sender);
    const view = agentId ? genUi.current(agentId) : null;
    if (view) showMainWindowWith("genui:focus-session", { agentId, projectId: view.projectId });
  });
}
