// Shared protocol between main process and PTY sidecar.
// Uses newline-delimited JSON-RPC 2.0 over Unix domain socket.

import { join } from "node:path";
import { EXEGOL_HOME } from "../lib/data-dir";
import { ipcEndpoint } from "../lib/ipc-endpoint";

// ─── Paths ──────────────────────────────────────────────────────────────

export const EXEGOL_DIR = EXEGOL_HOME;
export const SIDECAR_SOCK_PATH = ipcEndpoint("pty-sidecar");
export const SIDECAR_PID_PATH = join(EXEGOL_DIR, "pty-sidecar.pid");
/** The sidecar's own log (sidecar-log.ts), also its stdout/stderr */
export const SIDECAR_LOG_PATH = join(EXEGOL_DIR, "logs", "sidecar.log");
/**
 * BUMP THIS whenever you change code the sidecar bundles (pty-sidecar-entry,
 * pty-sidecar-eviction, pty-sidecar-flusher, pty-sidecar-queries, this file,
 * pty-sidecar-lease, pty-sidecar-signals, pty-budget, ring-buffer, terminal-modes, sidecar-log, lib/frame-reader,
 * lib/ipc-endpoint, lib/data-dir). The
 * sidecar is detached so it outlives both an app restart AND an app update —
 * on a version mismatch, discovery shuts the old one down and spawns a fresh
 * one, unless SIDECAR_COMPATIBLE_SINCE keeps it. Forget the bump and the fix silently never loads: that is a released
 * user still running the old sidecar, not just a stale dev process.
 *
 * 1.3.0 — snapshots carry the alternate-screen mode (2026-08-13)
 * 1.4.0 — cleanup() only removes files this process owns (2026-08-13)
 * 1.5.0 — session.clear, bounded framing, client backpressure, DA1 while detached,
 *         replay without terminal queries (2026-10-01)
 * 1.6.0 — the pid file is a lease: a sidecar exits once it no longer names its token (2026-10-01)
 * 1.7.0: per-session output pause, seq on output frames, capped snapshots (tail from the last
 *        clear), sticky terminal modes, rings start on a UTF-8 boundary, active rings shrink
 *        under memory pressure, linear framing (lib/frame-reader), sidecar.log, and a
 *        `sidecar.shuttingDown` notice before it kills its sessions, the pid file released first
 *        and session.create refused while it shuts down (2026-10-12)
 * 1.7.1: no protocol change; test builds of 1.7.0 shipped without the shutdown notice (2026-10-13)
 * (2026-11-06, no bump: SIDECAR_COMPATIBLE_SINCE is read only by main)
 * (2026-10-20, no bump: the Windows named pipe from lib/ipc-endpoint changes nothing on macOS or
 *  Linux, and Windows had no earlier sidecar to replace)
 * 1.7.2: evicted ring files leave with their session, and a start removes those an ended
 *        sidecar left (2026-12-01; compatible, so it loads once a launch finds no live session)
 * (2026-12-07, no bump: lib/data-dir moves the paths only under EXEGOL_DATA_DIR, and a side
 *  instance always spawns its own sidecar)
 * 1.7.3: node-pty patched to free each session's two ptys on macOS; 1.7.2 and older keep them
 *        until the sidecar ends, and the system runs out at 511 (2026-12-10; compatible: Restart
 *        terminals frees them now)
 * 1.7.4: node-pty closes the kqueue that waits on each session's exit (one leaked per session),
 *        and sidecar.log counts the system's ptys at start and warns at 80% and 95% (2026-12-11;
 *        compatible)
 * 1.7.5: session.resize and session.kill answer for a dead or unknown session instead of leaving
 *        main to its timeout, which the health watch read as a stall (2026-12-11; compatible)
 * 1.7.6: a lone SIGTERM with live sessions is logged and kept (macOS's Force Quit panel sent
 *        one and ended 80 sessions); a second within 10 s, SIGINT or SIGHUP stop it
 *        (2026-12-15; compatible: Exegol's stops use the shutdown RPC, then SIGINT)
 */
export const SIDECAR_VERSION = "1.7.6";
/** RAISE THIS with a bump main cannot talk to (a new RPC or param, a smaller frame or ring) or a
 *  fix that must reach running sessions: any older sidecar is replaced at once, ending its PTYs.
 *  From here up one with live sessions stays until a launch finds none */
export const SIDECAR_COMPATIBLE_SINCE = "1.7.1";

// ─── Timeouts ───────────────────────────────────────────────────────────

export const SIDECAR_CONNECT_TIMEOUT_MS = 5_000;
export const SIDECAR_IDLE_TIMEOUT_MS = 5 * 60 * 1000; // Auto-exit after 5min idle
export const RING_BUFFER_CAPACITY = 8 * 1024 * 1024; // 8MB per session (default)
export const SHELL_RING_BUFFER_CAPACITY = 1 * 1024 * 1024; // 1MB for plain shells (T143)
/** A hidden pane's reattach replays only this much of its ring (T202) */
export const HIDDEN_SNAPSHOT_BYTES = 1 * 1024 * 1024;

// ─── Ring buffer memory policy (T143) ────────────────────────────────────

/** Global cap across all sessions' pre-allocated ring buffer capacity. */
export const GLOBAL_RING_BUFFER_CAP_BYTES = 256 * 1024 * 1024; // 256MB
/** A session is eviction-eligible once idle (no PTY output) for this long. */
export const RING_BUFFER_EVICTION_IDLE_MS = 2 * 60 * 1000; // 2 minutes
/** How often the sidecar checks whether it's over the global cap. */
export const RING_BUFFER_EVICTION_SWEEP_MS = 60 * 1000; // 1 minute

// ─── PID file ───────────────────────────────────────────────────────────

export interface PidFile {
  pid: number;
  token: string;
  version: string;
  sock: string;
}

/** How often a sidecar checks that the pid file still names it. */
export const LEASE_CHECK_MS = 5_000;

export function parsePidFile(raw: string | null | undefined): PidFile | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PidFile;
  } catch {
    return null;
  }
}

/**
 * The pid file is the sidecar's lease: gone (`raw` null) or naming another token means discovery
 * replaced this sidecar, and it exits by itself, so nothing ever signals a pid read from that file
 * (it may be recycled). A failed read (undefined) or a half-written file is no evidence: held.
 */
export function holdsLease(raw: string | null | undefined, token: string): boolean {
  if (raw === null) return false;
  const file = parsePidFile(raw);
  return !file || file.token === token;
}

// ─── JSON-RPC 2.0 ──────────────────────────────────────────────────────

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id: number;
  method: string;
  params?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: number;
  result?: unknown;
  error?: { code: number; message: string };
}

export interface JsonRpcNotification {
  jsonrpc: "2.0";
  method: string;
  params?: unknown;
}

export type JsonRpcMessage = JsonRpcRequest | JsonRpcResponse | JsonRpcNotification;

// ─── Method params & results ────────────────────────────────────────────

export interface SessionCreateParams {
  id: string;
  shell: string;
  args: string[];
  cwd: string;
  cols: number;
  rows: number;
  env: Record<string, string>;
  /** T143: override the default 8MB ring buffer (e.g. smaller for plain shells) */
  bufferCapacity?: number;
}

export interface SessionCreateResult {
  pid: number;
}

export interface SessionWriteParams {
  id: string;
  data: string;
}

export interface SessionResizeParams {
  id: string;
  cols: number;
  rows: number;
}

export interface SessionIdParams {
  id: string;
}

export interface SessionSnapshotParams {
  id: string;
  /** Only the ring's tail (from the last clear when one is in it); omitted: the whole ring */
  maxBytes?: number;
}

export interface SessionSnapshotResult {
  data: string | null;
  /** The seq of the last output frame the data includes (absent before 1.7.0) */
  seq?: number;
}

export interface SessionListResult {
  sessions: string[];
}

/**
 * Richer session listing that distinguishes live PTYs from exited-but-still-buffered
 * sessions (inside the sidecar's 60s grace period for scrollback retrieval).
 * Used by startup recovery so dead sessions aren't re-marked as running.
 */
export interface SessionInfo {
  id: string;
  alive: boolean;
  exitCode: number | null;
  signal: string | null;
  /** The seq of the last output frame sent (absent before 1.7.0) */
  seq?: number;
}

export interface SessionListInfoResult {
  sessions: SessionInfo[];
}

export interface PingResult {
  version: string;
  uptime: number;
  sessions: number;
}

/** Per-session ring buffer memory usage (T143 — Monitor > Resources). */
export interface SessionMemoryInfo {
  id: string;
  /** Pre-allocated ring buffer capacity in bytes */
  capacityBytes: number;
  /** Bytes currently coalesced, not yet flushed to the renderer */
  pendingBytes: number;
  /** True if this session's ring buffer was evicted to disk (idle, over the global cap) */
  evicted: boolean;
}

export interface SessionMemoryResult {
  sessions: SessionMemoryInfo[];
  totalCapacityBytes: number;
  globalCapBytes: number;
}

// ─── Notification params (sidecar → main) ───────────────────────────────

export interface SessionDataNotification {
  id: string;
  data: string;
  /** Per session, +1 per frame: lets main tell a frame it already has from one it lost */
  seq?: number;
}

export interface SessionExitNotification {
  id: string;
  exitCode: number;
  signal?: number;
}

/** Sent before the sidecar kills its live sessions (signal, shutdown, lost lease) */
export interface SidecarShuttingDownNotification {
  reason: string;
  sessions: string[];
}

export interface SessionErrorNotification {
  id: string;
  message: string;
}

// ─── Helpers ────────────────────────────────────────────────────────────

let nextId = 1;

export function makeRequest(method: string, params?: unknown): string {
  return `${JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params })}\n`;
}

export function makeNotification(method: string, params?: unknown): string {
  return `${JSON.stringify({ jsonrpc: "2.0", method, params })}\n`;
}

export function makeResponse(
  id: number,
  result?: unknown,
  error?: { code: number; message: string },
): string {
  if (error) return `${JSON.stringify({ jsonrpc: "2.0", id, error })}\n`;
  return `${JSON.stringify({ jsonrpc: "2.0", id, result: result ?? null })}\n`;
}
