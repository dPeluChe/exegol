// PTY Sidecar — standalone detached process.
// Runs with ELECTRON_RUN_AS_NODE=1, survives window reloads.
// Manages all PTY sessions via JSON-RPC over Unix domain socket.

import { mkdirSync, unlinkSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import * as pty from "node-pty";
import { createFrameReader } from "../lib/frame-reader";
import { isNamedPipe } from "../lib/ipc-endpoint";
import { createPtyWatch } from "./pty-budget";
import {
  clearHistory,
  computeMemoryInfo,
  dropEvicted,
  evictIfOverCap,
  reloadIfEvicted,
  sweepEvictedFiles,
} from "./pty-sidecar-eviction";
import { appendPending, FLUSH_INTERVAL_MS, OutputGate } from "./pty-sidecar-flusher";
import { createSidecarLease } from "./pty-sidecar-lease";
import {
  EXEGOL_DIR,
  GLOBAL_RING_BUFFER_CAP_BYTES,
  type JsonRpcMessage,
  type JsonRpcRequest,
  LEASE_CHECK_MS,
  makeNotification,
  makeResponse,
  RING_BUFFER_CAPACITY,
  RING_BUFFER_EVICTION_SWEEP_MS,
  type SessionCreateParams,
  type SessionIdParams,
  type SessionResizeParams,
  type SessionSnapshotParams,
  type SessionWriteParams,
  SIDECAR_IDLE_TIMEOUT_MS,
  SIDECAR_LOG_PATH,
  SIDECAR_SOCK_PATH,
  SIDECAR_VERSION,
} from "./pty-sidecar-protocol";
import { da1Replies, stripTerminalQueries } from "./pty-sidecar-queries";
import { stopsOnSignal, TERM_CONFIRM_MS } from "./pty-sidecar-signals";
import { RingBuffer } from "./ring-buffer";
import { createSidecarLog, kb, scrubHome, seconds } from "./sidecar-log";

const log = createSidecarLog(SIDECAR_LOG_PATH, "Sidecar");
const ptyWatch = createPtyWatch(log);
/** A gate pause shorter than this is ordinary backpressure, not worth a line */
const GATE_LOG_MS = 1000;

// ─── Session state ──────────────────────────────────────────────────────

interface SidecarSession {
  id: string;
  pty: pty.IPty;
  ringBuffer: RingBuffer;
  pid: number;
  alive: boolean;
  exitCode: number | null;
  signal: string | null;
  /** T113: pending output coalesced for the next flush. */
  pending: string;
  pendingBytes: number;
  flushTimer: ReturnType<typeof setTimeout> | null;
  /** T143: last time this session produced PTY output (LRU eviction signal) */
  lastActivityAt: number;
  /** T143: set once this session's ring buffer content was evicted to disk */
  evictedPath: string | null;
  /** Seq of the last output frame sent (T202) */
  seq: number;
}

const sessions = new Map<string, SidecarSession>();
const clients = new Set<Socket>();
const startTime = Date.now();
let idleTimer: ReturnType<typeof setTimeout> | null = null;

// T143: periodic ring buffer eviction sweep (see pty-sidecar-eviction.ts)
setInterval(() => {
  for (const t of evictIfOverCap(sessions.values())) {
    log(`trim ${t.id} ${kb(t.before)} -> ${kb(t.after)} (memory pressure)`);
  }
}, RING_BUFFER_EVICTION_SWEEP_MS).unref();

// ─── Client management ──────────────────────────────────────────────────

const output = new OutputGate<Socket>(
  (id) => {
    const s = sessions.get(id);
    if (s?.alive) s.pty.pause();
  },
  ({ id, bytes, ms }) => {
    const s = sessions.get(id);
    if (s?.alive) s.pty.resume();
    if (ms >= GATE_LOG_MS) log(`gate: ${id} paused ${seconds(ms)} (${kb(bytes)} queued)`);
  },
);

function broadcast(msg: string, id?: string, bytes?: number): void {
  output.send(clients, msg, id, bytes);
}

function applyAppend(s: SidecarSession, data: string, bytes: number): void {
  const result = appendPending(s, data, bytes);
  s.pending = result.pending;
  s.pendingBytes = result.pendingBytes;
}

function flushSession(s: SidecarSession): void {
  if (s.flushTimer) {
    clearTimeout(s.flushTimer);
    s.flushTimer = null;
  }
  if (s.pending.length === 0) return;
  const data = s.pending;
  const bytes = s.pendingBytes;
  s.pending = "";
  s.pendingBytes = 0;
  s.seq++;
  broadcast(makeNotification("session.data", { id: s.id, data, seq: s.seq }), s.id, bytes);
}

function scheduleFlush(s: SidecarSession): void {
  if (s.flushTimer) return;
  s.flushTimer = setTimeout(() => flushSession(s), FLUSH_INTERVAL_MS);
}

function resetIdleTimer(): void {
  if (idleTimer) clearTimeout(idleTimer);
  if (sessions.size === 0 && clients.size === 0) {
    idleTimer = setTimeout(
      () => stopAndExit(0, "idle, no sessions or clients"),
      SIDECAR_IDLE_TIMEOUT_MS,
    );
  } else {
    idleTimer = null;
  }
}

// ─── RPC handlers ───────────────────────────────────────────────────────

function handleRequest(req: JsonRpcRequest, client: Socket): void {
  try {
    switch (req.method) {
      case "ping": {
        client.write(
          makeResponse(req.id, {
            version: SIDECAR_VERSION,
            uptime: Math.floor((Date.now() - startTime) / 1000),
            sessions: sessions.size,
          }),
        );
        break;
      }

      case "session.create": {
        const p = req.params as SessionCreateParams;
        if (shuttingDown) {
          client.write(
            makeResponse(req.id, undefined, { code: -1, message: "Sidecar is shutting down" }),
          );
          break;
        }
        if (sessions.has(p.id)) {
          client.write(
            makeResponse(req.id, undefined, { code: -1, message: "Session already exists" }),
          );
          break;
        }

        const proc = pty.spawn(p.shell, p.args, {
          name: "xterm-256color",
          cols: p.cols,
          rows: p.rows,
          cwd: p.cwd,
          env: p.env,
        });

        const ringBuffer = new RingBuffer(p.bufferCapacity ?? RING_BUFFER_CAPACITY);
        const session: SidecarSession = {
          id: p.id,
          pty: proc,
          ringBuffer,
          pid: proc.pid,
          alive: true,
          exitCode: null,
          signal: null,
          pending: "",
          pendingBytes: 0,
          flushTimer: null,
          lastActivityAt: Date.now(),
          evictedPath: null,
          seq: 0,
        };
        sessions.set(p.id, session);
        log(`session ${p.id} created, pid ${proc.pid}`);
        ptyWatch.check("spawn");

        proc.onData((data: string) => {
          reloadIfEvicted(session);
          const buf = Buffer.from(data, "utf-8");
          ringBuffer.write(buf);
          session.lastActivityAt = Date.now();
          // Nobody attached to answer: fish waits ~10s for its DA1 reply otherwise
          if (clients.size === 0) {
            const reply = da1Replies(data);
            if (reply) proc.write(reply);
          }
          applyAppend(session, data, buf.length);
          scheduleFlush(session);
        });

        proc.onExit(({ exitCode, signal }) => {
          flushSession(session);
          session.alive = false;
          session.exitCode = exitCode ?? null;
          session.signal = signal != null ? String(signal) : null;
          output.forget(p.id);
          log(
            `session ${p.id} exited, pid ${proc.pid}, code ${exitCode}, signal ${signal ?? "none"}`,
          );
          broadcast(makeNotification("session.exit", { id: p.id, exitCode, signal }));
          // Keep session in map for snapshot retrieval — cleanup after grace period
          setTimeout(() => {
            dropEvicted(session);
            sessions.delete(p.id);
            resetIdleTimer();
          }, 60_000);
        });

        resetIdleTimer();
        client.write(makeResponse(req.id, { pid: proc.pid }));
        break;
      }

      case "session.write": {
        const { id, data } = req.params as SessionWriteParams;
        const s = sessions.get(id);
        if (!s?.alive) {
          client.write(
            makeResponse(req.id, undefined, { code: -1, message: "Session not found or dead" }),
          );
          break;
        }
        s.pty.write(data);
        client.write(makeResponse(req.id, { ok: true }));
        break;
      }

      case "session.resize": {
        const { id, cols, rows } = req.params as SessionResizeParams;
        const s = sessions.get(id);
        // Answered either way: an unanswered call waits out main's timeout and reads as a stall
        if (!s?.alive) {
          client.write(makeResponse(req.id, { ok: false }));
          break;
        }
        s.pty.resize(cols, rows);
        client.write(makeResponse(req.id, { ok: true }));
        break;
      }

      case "session.kill": {
        const { id } = req.params as SessionIdParams;
        const s = sessions.get(id);
        if (!s?.alive) {
          client.write(makeResponse(req.id, { ok: false }));
          break;
        }
        s.pty.kill();
        // Escalate to SIGKILL after 2s
        const pid = s.pid;
        setTimeout(() => {
          try {
            process.kill(pid, "SIGKILL");
          } catch {
            /* already dead */
          }
        }, 2000);
        client.write(makeResponse(req.id, { ok: true }));
        break;
      }

      case "session.destroy": {
        const { id } = req.params as SessionIdParams;
        const s = sessions.get(id);
        if (s) {
          flushSession(s);
          if (s.alive) {
            try {
              s.pty.kill();
            } catch {
              /* */
            }
          }
          dropEvicted(s);
          sessions.delete(id);
          output.forget(id);
          log(`session ${id} destroyed`);
          resetIdleTimer();
        }
        client.write(makeResponse(req.id, { ok: true }));
        break;
      }

      case "session.snapshot": {
        const { id, maxBytes } = req.params as SessionSnapshotParams;
        const s = sessions.get(id);
        if (!s) {
          client.write(makeResponse(req.id, { data: null }));
          break;
        }
        reloadIfEvicted(s);
        // Sent first, so the ring holds exactly the frames up to `seq`
        flushSession(s);
        const data = stripTerminalQueries(s.ringBuffer.snapshot(maxBytes).toString("utf-8"));
        client.write(makeResponse(req.id, { data, seq: s.seq }));
        break;
      }

      case "session.clear": {
        const { id } = req.params as SessionIdParams;
        const s = sessions.get(id);
        if (s) clearHistory(s);
        client.write(makeResponse(req.id, { ok: true }));
        break;
      }

      case "session.list": {
        client.write(makeResponse(req.id, { sessions: Array.from(sessions.keys()) }));
        break;
      }

      case "session.listInfo": {
        const info = Array.from(sessions.values()).map((s) => ({
          id: s.id,
          alive: s.alive,
          exitCode: s.exitCode,
          signal: s.signal,
          seq: s.seq,
        }));
        client.write(makeResponse(req.id, { sessions: info }));
        break;
      }

      case "session.memory": {
        const { sessions: memInfo, totalCapacityBytes } = computeMemoryInfo(sessions.values());
        client.write(
          makeResponse(req.id, {
            sessions: memInfo,
            totalCapacityBytes,
            globalCapBytes: GLOBAL_RING_BUFFER_CAP_BYTES,
          }),
        );
        break;
      }

      case "shutdown": {
        client.write(makeResponse(req.id, { ok: true }));
        stopAndExit(500, "shutdown requested");
        break;
      }

      default:
        client.write(
          makeResponse(req.id, undefined, {
            code: -32601,
            message: `Unknown method: ${req.method}`,
          }),
        );
    }
  } catch (err) {
    client.write(makeResponse(req.id, undefined, { code: -32603, message: String(err) }));
  }
}

// ─── Socket server ──────────────────────────────────────────────────────

const server = createServer((client: Socket) => {
  clients.add(client);
  log(`client connected (${clients.size} connected)`);
  resetIdleTimer();

  const feed = createFrameReader<JsonRpcMessage>(
    (msg) => {
      // Responses from the client are not expected; ignore them
      if ("id" in msg && "method" in msg) handleRequest(msg as JsonRpcRequest, client);
    },
    () => log("client sent an oversized frame, discarding"),
  );
  client.on("data", feed);

  const drop = () => {
    if (clients.delete(client)) log(`client disconnected (${clients.size} connected)`);
    output.release(client);
    resetIdleTimer();
  };
  client.on("close", drop);
  client.on("error", drop);
});

// ─── Startup ────────────────────────────────────────────────────────────

/** Discovery's identity for this sidecar; the pid file naming it is our lease */
const lease = createSidecarLease(process.env.EXEGOL_SIDECAR_TOKEN ?? "");

function start(): void {
  mkdirSync(EXEGOL_DIR, { recursive: true });
  log(`start: version ${SIDECAR_VERSION}, pid ${process.pid}`, true);
  ptyWatch.check("start");
  try {
    if (!isNamedPipe(SIDECAR_SOCK_PATH)) unlinkSync(SIDECAR_SOCK_PATH);
  } catch {
    /* no stale socket */
  }

  server.listen(SIDECAR_SOCK_PATH, () => {
    lease.claim();
    const swept = sweepEvictedFiles();
    if (swept > 0) log(`removed ${swept} ring file(s) left by an earlier sidecar`, true);
    resetIdleTimer();
    const leaseCheck = setInterval(() => {
      if (lease.holds()) return;
      clearInterval(leaseCheck);
      stopAndExit(2000, "replaced: the pid file no longer names this sidecar");
    }, LEASE_CHECK_MS);
    leaseCheck.unref();
  });

  server.on("error", (err) => {
    log(`exit: server error (${scrubHome(err.message)})`, true);
    lease.cleanup();
    process.exit(1);
  });
}

// ─── Signal handling ────────────────────────────────────────────────────

let shuttingDown = false;

/**
 * Kill every session and exit. Pending output is flushed first: onExit may not fire before the
 * SIGKILL escalation, and clients may disconnect meanwhile, stranding the last <4 ms of output.
 */
function stopAndExit(graceMs: number, reason: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  // Undiscoverable before the notice: main reconnecting on it must find a successor, not us
  lease.release();
  const live = [...sessions.values()].filter((s) => s.alive).map((s) => s.id);
  log(`exiting: ${reason} (${live.length} live session(s))`, true);
  for (const s of sessions.values()) flushSession(s);
  // Before the kills, on the same sockets: main must not take these exits for the CLIs' own
  if (live.length > 0) {
    broadcast(makeNotification("sidecar.shuttingDown", { reason, sessions: live }));
  }
  for (const s of sessions.values()) {
    if (!s.alive) continue;
    try {
      s.pty.kill();
    } catch {
      /* */
    }
  }
  setTimeout(() => {
    for (const s of sessions.values()) {
      if (!s.alive) continue;
      try {
        process.kill(s.pid, "SIGKILL");
      } catch {
        /* */
      }
    }
    lease.cleanup();
    process.exit(0);
  }, graceMs);
}

let lastTermAt: number | null = null;
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
  process.on(signal, () => {
    if (shuttingDown) return;
    const live = [...sessions.values()].filter((s) => s.alive).length;
    const now = Date.now();
    if (stopsOnSignal(signal, live, lastTermAt, now)) return stopAndExit(2000, signal);
    lastTermAt = now;
    log(
      `${signal} with ${live} live session(s): kept running; a second within ${TERM_CONFIRM_MS / 1000} s stops it`,
      true,
    );
  });
}

process.on("uncaughtException", (err) => {
  log(`uncaught: ${err.name}: ${scrubHome(err.message)}`, true);
});

process.on("exit", (code) => log(`exit code ${code}`, true));

start();
