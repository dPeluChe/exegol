import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app, dialog, shell } from "electron";
import { logger } from "../lib/logger";
import { EXEGOL_REPO_URL } from "../lib/repo";
import { EXEGOL_DIR } from "../terminal/pty-sidecar-protocol";

// T238 rollback: an installed update leaves a note; each start of the new version counts one
// until it runs 10 s past first paint. Two starts that never got there offer the previous release.

const FILE = join(EXEGOL_DIR, "update-pending.json");
const SKIPPED = join(EXEGOL_DIR, "update-skipped.json");
const OFFER_AFTER = 2;

export interface PendingUpdate {
  from: string;
  to: string;
  attempts: number;
}

export type StartupVerdict =
  | { action: "none" }
  | { action: "clear" }
  | { action: "count"; next: PendingUpdate }
  | { action: "offer"; pending: PendingUpdate };

export function startupVerdict(pending: PendingUpdate | null, running: string): StartupVerdict {
  if (!pending) return { action: "none" };
  if (running !== pending.to) return { action: "clear" };
  if (pending.attempts >= OFFER_AFTER) return { action: "offer", pending };
  return { action: "count", next: { ...pending, attempts: pending.attempts + 1 } };
}

function read(): PendingUpdate | null {
  try {
    const p = JSON.parse(readFileSync(FILE, "utf-8")) as Partial<PendingUpdate>;
    if (typeof p.from !== "string" || typeof p.to !== "string") return null;
    return { from: p.from, to: p.to, attempts: typeof p.attempts === "number" ? p.attempts : 0 };
  } catch {
    return null;
  }
}

function clear(): void {
  rmSync(FILE, { force: true });
}

/** On download: the install happens at the next quit or on Restart */
export function noteUpdateInstalling(to: string): void {
  try {
    writeFileSync(FILE, JSON.stringify({ from: app.getVersion(), to, attempts: 0 }));
  } catch (err) {
    logger.warn("[UpdateHealth] could not write the pending update note:", err);
  }
}

/** First thing on start, before the database: a failed migration is a failed start too */
export function checkUpdateHealth(): void {
  if (!app.isPackaged) return;
  try {
    settleStart();
  } catch (err) {
    logger.warn("[UpdateHealth] check failed:", err);
  }
}

function settleStart(): void {
  const verdict = startupVerdict(read(), app.getVersion());
  if (verdict.action === "none") return;
  if (verdict.action === "clear") {
    clear();
    return;
  }
  if (verdict.action === "count") {
    writeFileSync(FILE, JSON.stringify(verdict.next));
    return;
  }
  const { from, to } = verdict.pending;
  logger.warn(`[UpdateHealth] ${to} did not finish starting twice; offering ${from}`);
  const choice = dialog.showMessageBoxSync({
    type: "warning",
    message: `Exegol ${to} did not start properly twice`,
    detail: `You can download ${from}, the version you had before, and install it over this one. Exegol keeps its data folder; if this version changed the database, the older one may not open it.`,
    buttons: [`Download ${from}`, "Keep this version"],
    defaultId: 0,
    cancelId: 1,
  });
  clear();
  if (choice !== 0) return;
  // The previous version must not download this one again
  try {
    writeFileSync(SKIPPED, JSON.stringify({ version: to }));
  } catch (err) {
    logger.warn("[UpdateHealth] could not record the skipped version:", err);
  }
  void shell.openExternal(`${EXEGOL_REPO_URL}/releases/tag/v${from}`);
}

/** A version a failed start sent the person away from: never downloaded again by itself */
export function skippedVersion(): string | null {
  try {
    const v = (JSON.parse(readFileSync(SKIPPED, "utf-8")) as { version?: unknown }).version;
    return typeof v === "string" ? v : null;
  } catch {
    return null;
  }
}

let settled = false;

/** From first paint, 10 s or a clean quit (whichever comes first) means the new version started */
export function noteFirstPaint(): void {
  setTimeout(markStartedFine, 10_000);
  app.once("before-quit", markStartedFine);
}

function markStartedFine(): void {
  if (settled || !app.isPackaged) return;
  settled = true;
  const pending = read();
  if (!pending || pending.to !== app.getVersion()) return;
  try {
    clear();
  } catch (err) {
    logger.warn("[UpdateHealth] could not clear the note:", err);
    return;
  }
  logger.info(`[UpdateHealth] ${pending.to} started fine (updated from ${pending.from})`);
}
