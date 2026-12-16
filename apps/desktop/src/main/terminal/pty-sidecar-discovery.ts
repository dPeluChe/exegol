// Sidecar discovery: find running sidecar, or spawn a new one.

import { spawn as cpSpawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, existsSync, openSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { satisfies } from "semver";
import { execFileAsync } from "../lib/exec-file";
import { logger } from "../lib/logger";
import { withTimeout } from "../lib/timeout";
import { nodeLaunch } from "../system/node-launch";
import { readProcessTable } from "../system/process-table";
import { SidecarClient } from "./pty-sidecar-client";
import {
  type PidFile,
  parsePidFile,
  SIDECAR_COMPATIBLE_SINCE,
  SIDECAR_CONNECT_TIMEOUT_MS,
  SIDECAR_LOG_PATH,
  SIDECAR_PID_PATH,
  SIDECAR_VERSION,
} from "./pty-sidecar-protocol";
import { createSidecarLog, rotateSidecarLog } from "./sidecar-log";

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const SIDECAR_ENTRY = "pty-sidecar-entry";

export function readPidFile(): PidFile | null {
  try {
    return parsePidFile(readFileSync(SIDECAR_PID_PATH, "utf-8"));
  } catch {
    return null;
  }
}

export function resolveSidecarPath(): string {
  // Same directory as main bundle (rollupOptions.input output)
  const primary = join(__dirname, `${SIDECAR_ENTRY}.js`);
  if (existsSync(primary)) return primary;
  // Fallback: nested under terminal/
  const nested = join(__dirname, "terminal", `${SIDECAR_ENTRY}.js`);
  if (existsSync(nested)) return nested;
  return primary;
}

/** A sidecar of another version about to be shut down, with the sessions it still runs */
export interface SidecarReplacement {
  from: string;
  to: string;
  liveSessionIds: string[];
}

/** Pure: main can drive a sidecar of this version (never newer than the app's) */
export function sidecarCompatible(
  version: string,
  since = SIDECAR_COMPATIBLE_SINCE,
  current = SIDECAR_VERSION,
): boolean {
  return satisfies(version, `>=${since} <=${current}`);
}

/** Pure: stay for live sessions. `null`: the list failed, and replacing would end what it missed */
export function keepsSidecar(
  version: string,
  liveSessions: number | null,
  since = SIDECAR_COMPATIBLE_SINCE,
  current = SIDECAR_VERSION,
): boolean {
  return liveSessions !== 0 && sidecarCompatible(version, since, current);
}

/** "ready": reuse it; "retiring": another version, asked to shut down; "unreachable": no answer */
async function tryConnect(
  client: SidecarClient,
  pidFile: PidFile,
  onReplace?: (r: SidecarReplacement) => void,
): Promise<"ready" | "retiring" | "unreachable"> {
  try {
    await client.connect(pidFile.sock);
    const ping = await client.ping();
    if (ping.version === SIDECAR_VERSION) return "ready";
    const info = await client.listSessionsInfo().catch(() => null);
    const liveSessionIds = (info ?? []).filter((s) => s.alive).map((s) => s.id);
    if (keepsSidecar(ping.version, info ? liveSessionIds.length : null)) {
      discoveryLog(
        `keeping ${ping.version} for its ${info ? liveSessionIds.length : "unknown"} live session(s), app ${SIDECAR_VERSION}`,
        true,
      );
      return "ready";
    }
    discoveryLog(
      `replacing ${ping.version} -> ${SIDECAR_VERSION} (${liveSessionIds.length} live session(s)), pid ${pidFile.pid}`,
      true,
    );
    try {
      onReplace?.({ from: ping.version, to: SIDECAR_VERSION, liveSessionIds });
    } catch (err) {
      logger.warn("[Sidecar] replacement inventory failed:", err);
    }
    await client.shutdown().catch(() => {});
    client.disconnect();
    return "retiring";
  } catch {
    client.disconnect();
    return "unreachable";
  }
}

const sidecarLog = createSidecarLog(SIDECAR_LOG_PATH, "Discovery");

/** sidecar.log, and main's log too when it matters for the session story */
function discoveryLog(message: string, toMain = false): void {
  sidecarLog(message, true);
  if (toMain) logger.warn(`[Sidecar] ${message}`);
}

/** Pure: what discovery found, for sidecar.log (no paths) */
export function describePidFile(pidFile: PidFile | null, alive: boolean): string {
  if (!pidFile) return "pid file: none";
  return `pid file: pid ${pidFile.pid} (${alive ? "alive" : "gone"}), version ${pidFile.version}`;
}

function openSidecarLog(): number | "ignore" {
  try {
    rotateSidecarLog(SIDECAR_LOG_PATH);
    return openSync(SIDECAR_LOG_PATH, "a");
  } catch {
    return "ignore";
  }
}

function spawnSidecar(token: string): void {
  const sidecarPath = resolveSidecarPath();
  const log = openSidecarLog();
  const { command, args } = nodeLaunch(sidecarPath);
  const child = cpSpawn(command, args, {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", EXEGOL_SIDECAR_TOKEN: token },
    stdio: ["ignore", log, log],
    detached: true,
    // Windows: a detached child gets its own console window unless hidden
    windowsHide: true,
  });
  child.unref();
  if (typeof log === "number") closeSync(log);
}

function waitForPidFile(token: string, timeoutMs: number): Promise<PidFile> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const check = (): void => {
      const pidFile = readPidFile();
      if (pidFile?.token === token) {
        resolve(pidFile);
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error("Sidecar did not start within timeout"));
        return;
      }
      setTimeout(check, 100);
    };
    check();
  });
}

/** A fresh spawn after a reboot took 6.6 s (2026-12-15): past 5 s the app ran without the sidecar */
const SIDECAR_SPAWN_TIMEOUT_MS = 20_000;

/** At startup, before discovery: no pid file or a dead pid means the previous sidecar is gone
 *  (reboot, kill), and every session it held with it */
export function previousSidecarGone(): boolean {
  const pidFile = readPidFile();
  return !pidFile || !isProcessAlive(pidFile.pid);
}

/** A predecessor asked to shut down exits in ~0.5s; past this, stop waiting so one that will
 *  not die does not block startup. Drop with the wait once no sidecar before 1.6.0 is in use. */
const EXIT_WAIT_MS = 3_000;
const EXIT_POLL_MS = 100;

export async function waitForExit(pid: number, waitMs = EXIT_WAIT_MS): Promise<void> {
  const deadline = Date.now() + waitMs;
  while (isProcessAlive(pid)) {
    if (Date.now() > deadline) {
      logger.warn(`[PtySidecar] Previous sidecar (pid ${pid}) did not exit; not signalling it`);
      return;
    }
    await new Promise((r) => setTimeout(r, EXIT_POLL_MS));
  }
}

/**
 * Ensure a sidecar is running and return a connected client.
 * Reuses a sidecar of this version or one kept by `keepsSidecar`, else spawns a new one.
 */
export async function ensureSidecar(
  onReplace?: (r: SidecarReplacement) => void,
): Promise<SidecarClient> {
  const pidFile = readPidFile();
  const alive = !!pidFile && isProcessAlive(pidFile.pid);
  discoveryLog(`${describePidFile(pidFile, alive)}, app ${SIDECAR_VERSION}`);
  if (pidFile && alive) {
    const client = new SidecarClient();
    const state = await tryConnect(client, pidFile, onReplace);
    if (state === "ready") {
      discoveryLog(`reusing pid ${pidFile.pid}`);
      client.pid = pidFile.pid;
      return client;
    }
    if (state === "unreachable")
      discoveryLog(`pid ${pidFile.pid} did not answer, spawning a new one`);
    // Nothing is signalled (the pid may be recycled). Wait for one we asked to shut down:
    // sidecars before 1.6.0 unlink the socket path on exit even after a successor bound it
    if (state === "retiring") await waitForExit(pidFile.pid);
  }

  // Ends the predecessor's lease: one that did not answer exits by itself (holdsLease)
  try {
    unlinkSync(SIDECAR_PID_PATH);
  } catch {
    /* */
  }

  const token = randomBytes(16).toString("hex");
  spawnSidecar(token);
  const spawnedAt = Date.now();
  const newPidFile = await waitForPidFile(token, SIDECAR_SPAWN_TIMEOUT_MS);
  const startMs = Date.now() - spawnedAt;

  const client = new SidecarClient();
  await client.connect(newPidFile.sock);
  const ping = await client.ping();
  if (ping.version !== SIDECAR_VERSION) {
    throw new Error(`Sidecar version mismatch: ${ping.version} !== ${SIDECAR_VERSION}`);
  }
  discoveryLog(
    `spawned pid ${newPidFile.pid}${startMs > SIDECAR_CONNECT_TIMEOUT_MS ? `, started in ${(startMs / 1000).toFixed(1)}s` : ""}`,
  );
  client.pid = newPidFile.pid;
  return client;
}

/** Retry: a fresh socket to the sidecar already running. Never spawns one (that ends every
 *  session); dropping the old socket also lets the sidecar resume PTYs it paused for it */
export async function reconnectSidecar(): Promise<SidecarClient> {
  const pidFile = readPidFile();
  if (!pidFile || !isProcessAlive(pidFile.pid)) throw new Error("No sidecar is running");
  const client = new SidecarClient();
  try {
    await client.connect(pidFile.sock);
    const ping = await withTimeout(client.ping(), 5_000, "Sidecar ping");
    if (!sidecarCompatible(ping.version)) throw new Error("Sidecar version changed");
    client.pid = pidFile.pid;
    return client;
  } catch (err) {
    client.disconnect();
    throw err;
  }
}

/** The pid file's process, if it still runs our sidecar entry (a pid can be recycled) */
async function runsSidecar(pid: number): Promise<boolean> {
  try {
    if (process.platform === "win32") {
      const row = (await readProcessTable()).find((r) => r.pid === pid);
      return !!row?.args.includes(SIDECAR_ENTRY);
    }
    const { stdout } = await execFileAsync("ps", ["-o", "args=", "-p", String(pid)], {
      timeout: 3_000,
    });
    return stdout.includes(SIDECAR_ENTRY);
  } catch {
    return false;
  }
}

/** Restart terminals: what `kill:sidecar` does, from the app. Asks first, then signals; every
 *  PTY it holds ends. The next ensureSidecar spawns a fresh one */
export async function stopSidecarProcess(client: SidecarClient | null): Promise<void> {
  const pidFile = readPidFile();
  if (client) await withTimeout(client.shutdown(), 1_000, "Sidecar shutdown").catch(() => {});
  client?.disconnect();
  if (pidFile && isProcessAlive(pidFile.pid) && (await runsSidecar(pidFile.pid))) {
    // SIGINT: a lone SIGTERM is kept while sessions live (pty-sidecar-signals)
    // It may finish its shutdown meanwhile: ESRCH then is the outcome wanted
    try {
      process.kill(pidFile.pid, "SIGINT");
      await waitForExit(pidFile.pid);
      if (isProcessAlive(pidFile.pid)) process.kill(pidFile.pid, "SIGKILL");
    } catch {
      /* gone */
    }
  }
  try {
    unlinkSync(SIDECAR_PID_PATH);
  } catch {
    /* */
  }
}
