import { app, dialog, powerSaveBlocker } from "electron";
import type Database from "libsql";
import { logger } from "../lib/logger";
import { trackTask } from "../lib/main-stalls";
import { getMainWindow } from "../windows/main-window-ref";

const CHECK_MS = 15_000;
let blockerId: number | null = null;
let quitAllowed = false;

let countFailed = false;

/** Agent sessions (not plain shells): `working` are mid-turn, `open` also counts the ones at a
 *  prompt. Null when the database did not answer: unknown is not "none" */
export function agentSessionCounts(
  db: Database.Database,
): { working: number; open: number } | null {
  try {
    const row = db
      .prepare(
        `SELECT COALESCE(SUM(status = 'running'), 0) AS working,
                COALESCE(SUM(status IN ('running', 'spawning', 'waiting_input')), 0) AS open
         FROM agents WHERE cli_type != 'shell'`,
      )
      .get() as { working: number; open: number };
    countFailed = false;
    return { working: Number(row.working), open: Number(row.open) };
  } catch (err) {
    if (!countFailed) logger.warn("[WorkGuard] could not count the agent sessions:", err);
    countFailed = true;
    return null;
  }
}

/** Signals and the updater quit on purpose: no dialog in their way */
export function allowQuit(): void {
  quitAllowed = true;
}

const UNSAVED_SELECTOR = '[data-unsaved="true"]';
const UNSAVED_READ_MS = 1_000;

/** Files panes with unsaved edits in the main window (hidden projects stay mounted); null when
 *  the window did not answer in time, so a frozen window with a draft still asks */
async function unsavedFiles(): Promise<number | null> {
  const win = getMainWindow();
  if (!win || win.isDestroyed()) return 0;
  return Promise.race([
    win.webContents
      .executeJavaScript(`document.querySelectorAll('${UNSAVED_SELECTOR}').length`)
      .then((n) => (typeof n === "number" ? n : null))
      .catch(() => null),
    new Promise<null>((r) => setTimeout(() => r(null), UNSAVED_READ_MS)),
  ]);
}

/** The quit question, or null when nothing would be lost or left behind. `unsaved` null: the
 *  window could not be read; `open` null: the sessions could not be counted */
export function quitPrompt(c: {
  working: number;
  open: number | null;
  unsaved: number | null;
}): { message: string; detail: string } | null {
  if (c.open === 0 && c.unsaved === 0) return null;
  const files =
    c.unsaved === null
      ? "Exegol could not check for unsaved files"
      : `${c.unsaved} file${c.unsaved === 1 ? " has" : "s have"} unsaved changes`;
  const message =
    c.working > 0
      ? `${c.working} agent${c.working === 1 ? " is" : "s are"} still working`
      : c.open === null
        ? "Exegol could not check for open agent sessions"
        : c.open > 0
          ? `${c.open} agent session${c.open === 1 ? " is" : "s are"} open`
          : files;
  const parts: string[] = [];
  if (c.unsaved !== 0) {
    const lost = c.unsaved === null ? "any unsaved edits are lost." : "quitting discards them.";
    if (c.open !== 0) parts.push(`${files}: ${lost}`);
    else
      parts.push(
        c.unsaved === null
          ? "Any unsaved edits in Files panes are lost."
          : "Quitting discards them.",
      );
  }
  if (c.open !== 0) {
    parts.push(
      "Agent sessions keep running in the background and reconnect when you reopen Exegol, but a restart or sleep will stop them.",
    );
  }
  return { message, detail: parts.join(" ") };
}

/** The dialog over the main window when it shows, else on its own */
async function confirm(prompt: { message: string; detail: string }, go: string): Promise<boolean> {
  const win = getMainWindow();
  const options = {
    type: "warning" as const,
    buttons: ["Keep working", go],
    defaultId: 0,
    cancelId: 0,
    ...prompt,
  };
  const shown =
    win && !win.isDestroyed() && win.isVisible()
      ? dialog.showMessageBox(win, options)
      : dialog.showMessageBox(options);
  const { response } = await shown.catch(() => ({ response: 0 }));
  return response === 1;
}

async function askBeforeQuit(db: Database.Database): Promise<void> {
  // Any open session, not only a working one: macOS's auto-logout after inactivity quit Exegol
  // while its agents sat waiting for permission (2026-09-29); an app that asks stops the logout
  const { working, open } = agentSessionCounts(db) ?? { working: 0, open: null };
  const unsaved = await unsavedFiles();
  const prompt = quitPrompt({ working, open, unsaved });
  const go = !prompt || (await confirm(prompt, "Quit Exegol"));
  if (prompt) {
    logger.info(
      `[WorkGuard] quit with ${open ?? "unknown"} open agent session(s), ${working} working, ${unsaved ?? "unknown"} unsaved file(s): ${go ? "confirmed" : "kept"}`,
    );
  }
  if (go) {
    quitAllowed = true;
    app.quit();
  }
}

/** An update install restarts the app: sessions survive it, unsaved edits do not */
export async function confirmUpdateRestart(): Promise<boolean> {
  const prompt = quitPrompt({ working: 0, open: 0, unsaved: await unsavedFiles() });
  if (!prompt) return true;
  const go = await confirm(prompt, "Install and restart");
  logger.info(`[WorkGuard] update install with unsaved files: ${go ? "confirmed" : "kept"}`);
  return go;
}

/**
 * While agents work, keep the Mac from idle-sleeping (a sleep stalls every agent); while any agent
 * session is open, ask before Exegol quits, which also stops a logout the system started on its
 * own. A manual sleep still sleeps; only idle sleep is held.
 */
export function startWorkGuard(db: Database.Database): () => void {
  let unknown = 0;
  const sync = () => {
    const counts = agentSessionCounts(db);
    unknown = counts ? 0 : unknown + 1;
    // One failed read changes nothing; a database that stays down must not hold the Mac awake
    if (!counts && unknown < 3) return;
    const working = (counts?.working ?? 0) > 0;
    if (working && blockerId === null) {
      blockerId = powerSaveBlocker.start("prevent-app-suspension");
      logger.info("[WorkGuard] agents working: holding idle sleep");
    } else if (!working && blockerId !== null) {
      powerSaveBlocker.stop(blockerId);
      blockerId = null;
      logger.info("[WorkGuard] no agent working: idle sleep allowed again");
    }
  };
  const timer = setInterval(() => trackTask("work guard", sync), CHECK_MS);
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
