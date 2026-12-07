import { app, BrowserWindow, dialog, powerSaveBlocker } from "electron";
import type Database from "libsql";
import { logger } from "../lib/logger";

const CHECK_MS = 15_000;
let blockerId: number | null = null;
let quitAllowed = false;

/** Agent sessions (not plain shells): `working` are mid-turn, `open` also counts the ones at a prompt */
export function agentSessionCounts(db: Database.Database): { working: number; open: number } {
  try {
    const row = db
      .prepare(
        `SELECT COALESCE(SUM(status = 'running'), 0) AS working,
                COALESCE(SUM(status IN ('running', 'spawning', 'waiting_input')), 0) AS open
         FROM agents WHERE cli_type != 'shell'`,
      )
      .get() as { working: number; open: number };
    return { working: Number(row.working), open: Number(row.open) };
  } catch {
    return { working: 0, open: 0 };
  }
}

/** Signals and the updater quit on purpose: no dialog in their way */
export function allowQuit(): void {
  quitAllowed = true;
}

const UNSAVED_SELECTOR = '[data-unsaved="true"]';
const UNSAVED_READ_MS = 1_000;

/** Files panes with unsaved edits, across the app's windows (hidden projects stay mounted); a
 *  window that does not answer in time counts none */
async function unsavedFiles(): Promise<number> {
  const counts = await Promise.all(
    BrowserWindow.getAllWindows().map((w) =>
      Promise.race([
        w.webContents
          .executeJavaScript(`document.querySelectorAll('${UNSAVED_SELECTOR}').length`)
          .then((n) => (typeof n === "number" ? n : 0))
          .catch(() => 0),
        new Promise<number>((r) => setTimeout(() => r(0), UNSAVED_READ_MS)),
      ]),
    ),
  );
  return counts.reduce((a, b) => a + b, 0);
}

/** The quit question, or null when nothing would be lost or left behind */
export function quitPrompt(c: {
  working: number;
  open: number;
  unsaved: number;
}): { message: string; detail: string } | null {
  if (c.open === 0 && c.unsaved === 0) return null;
  const files = `${c.unsaved} file${c.unsaved === 1 ? " has" : "s have"} unsaved changes`;
  const message =
    c.working > 0
      ? `${c.working} agent${c.working === 1 ? " is" : "s are"} still working`
      : c.open > 0
        ? `${c.open} agent session${c.open === 1 ? " is" : "s are"} open`
        : files;
  const parts: string[] = [];
  if (c.unsaved > 0 && c.open > 0) parts.push(`${files}: quitting discards them.`);
  else if (c.unsaved > 0) parts.push("Quitting discards them.");
  if (c.open > 0) {
    parts.push(
      "Agent sessions keep running in the background and reconnect when you reopen Exegol, but a restart or sleep will stop them.",
    );
  }
  return { message, detail: parts.join(" ") };
}

async function askBeforeQuit(db: Database.Database): Promise<void> {
  // Any open session, not only a working one: macOS's auto-logout after inactivity quit Exegol
  // while its agents sat waiting for permission (2026-09-29); an app that asks stops the logout
  const { working, open } = agentSessionCounts(db);
  const unsaved = await unsavedFiles();
  const prompt = quitPrompt({ working, open, unsaved });
  if (!prompt) {
    quitAllowed = true;
    app.quit();
    return;
  }
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
  const options = {
    type: "warning" as const,
    buttons: ["Keep working", "Quit Exegol"],
    defaultId: 0,
    cancelId: 0,
    ...prompt,
  };
  const { response } = await (win
    ? dialog.showMessageBox(win, options)
    : dialog.showMessageBox(options)
  ).catch(() => ({ response: 0 }));
  logger.info(
    `[WorkGuard] quit with ${open} open agent session(s), ${working} working, ${unsaved} unsaved file(s): ${response === 1 ? "confirmed" : "kept"}`,
  );
  if (response === 1) {
    quitAllowed = true;
    app.quit();
  }
}

/**
 * While agents work, keep the Mac from idle-sleeping (a sleep stalls every agent); while any agent
 * session is open, ask before Exegol quits, which also stops a logout the system started on its
 * own. A manual sleep still sleeps; only idle sleep is held.
 */
export function startWorkGuard(db: Database.Database): () => void {
  const sync = () => {
    const working = agentSessionCounts(db).working > 0;
    if (working && blockerId === null) {
      blockerId = powerSaveBlocker.start("prevent-app-suspension");
      logger.info("[WorkGuard] agents working: holding idle sleep");
    } else if (!working && blockerId !== null) {
      powerSaveBlocker.stop(blockerId);
      blockerId = null;
      logger.info("[WorkGuard] no agent working: idle sleep allowed again");
    }
  };
  const timer = setInterval(sync, CHECK_MS);
  sync();

  let asking = false;
  const onBeforeQuit = (event: Electron.Event) => {
    if (quitAllowed) return;
    event.preventDefault();
    if (asking) return;
    asking = true;
    void askBeforeQuit(db).finally(() => {
      asking = false;
    });
  };
  app.on("before-quit", onBeforeQuit);

  return () => {
    clearInterval(timer);
    app.off("before-quit", onBeforeQuit);
    if (blockerId !== null) powerSaveBlocker.stop(blockerId);
    blockerId = null;
  };
}
