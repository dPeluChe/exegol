import { existsSync, mkdirSync, openSync, renameSync, rmSync, writeSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { scrubHome } from "../terminal/sidecar-log";
import { EXEGOL_HOME } from "./data-dir";

const isDev = process.env.NODE_ENV !== "production";
let shuttingDown = false;

// ─── File logging ───────────────────────────────────────────────────────────

// Tests must never rotate (and so discard) the user's real logs
export const LOG_DIR = process.env.VITEST
  ? join(tmpdir(), "exegol-test-logs")
  : join(EXEGOL_HOME, "logs");
try {
  mkdirSync(LOG_DIR, { recursive: true });
} catch {
  /* ignore */
}

const logFile = join(LOG_DIR, "exegol.log");
const MAX_ROTATED = 5;

let fd: number | null = null;

/** Lines logged before startLogFile: kept for the file, bounded */
const MAX_EARLY_LINES = 2000;

/**
 * Rotate exegol.log → exegol.1.log → … → exegol.5.log, so previous sessions survive restarts.
 * Called once the single-instance lock is held: a second launch rotated the running app's log away
 */
export function startLogFile(): void {
  if (fd !== null) return;
  try {
    rmSync(join(LOG_DIR, `exegol.${MAX_ROTATED}.log`), { force: true });
    for (let i = MAX_ROTATED - 1; i >= 1; i--) {
      const from = join(LOG_DIR, `exegol.${i}.log`);
      if (existsSync(from)) renameSync(from, join(LOG_DIR, `exegol.${i + 1}.log`));
    }
    if (existsSync(logFile)) renameSync(logFile, join(LOG_DIR, "exegol.1.log"));
    fd = openSync(logFile, "a");
    writeSync(fd, `--- Session started ${new Date().toISOString()} ---\n`);
  } catch {
    /* ignore */
  }
  flushLogSync();
}

// appendFileSync per line blocked the main thread on every log call: lines now
// queue and go out in one write per 50ms.
const FLUSH_DELAY_MS = 50;
let pending: string[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(flushLogSync, FLUSH_DELAY_MS);
  flushTimer.unref?.();
}

/** Also the crash and exit path: the queued lines reach disk before we die */
export function flushLogSync(): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (fd === null || pending.length === 0) return;
  const batch = pending.join("");
  pending = [];
  try {
    writeSync(fd, batch);
  } catch {
    /* non-fatal */
  }
}

process.on("exit", flushLogSync);

/** JSON.stringify(new Error()) is "{}": the message and stack were lost from every logged error */
function formatArg(a: unknown): string {
  if (typeof a === "string") return a;
  if (a instanceof Error) return a.stack ?? `${a.name}: ${a.message}`;
  try {
    return JSON.stringify(a);
  } catch {
    return String(a);
  }
}

const HOME = homedir();

function writeToFile(level: string, args: unknown[]): void {
  if (fd === null && pending.length >= MAX_EARLY_LINES) return;
  try {
    const ts = new Date().toISOString();
    // Reports redact theirs; this is for the raw files in Open Logs Folder
    const msg = scrubHome(args.map(formatArg).join(" "), HOME);
    pending.push(`${ts} [${level}] ${msg}\n`);
    scheduleFlush();
  } catch {
    /* non-fatal */
  }
}

// ─── Logger ─────────────────────────────────────────────────────────────────

/** Mark logger as shutting down — silences write errors during app exit */
export function markShutdown(): void {
  shuttingDown = true;
}

function safePrint(fn: (...args: unknown[]) => void, ...args: unknown[]): void {
  if (shuttingDown) return;
  try {
    fn(...args);
  } catch {
    // Ignore EIO errors during shutdown
  }
}

export const logger = {
  info: (...args: unknown[]) => {
    writeToFile("INFO", args);
    if (isDev) safePrint(console.log, ...args);
  },
  warn: (...args: unknown[]) => {
    writeToFile("WARN", args);
    safePrint(console.warn, ...args);
  },
  error: (...args: unknown[]) => {
    writeToFile("ERROR", args);
    safePrint(console.error, ...args);
  },
  debug: (...args: unknown[]) => {
    writeToFile("DEBUG", args);
    if (isDev) safePrint(console.log, "[DEBUG]", ...args);
  },
};
