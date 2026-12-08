// Main process client for the PTY sidecar.
// JSON-RPC over Unix domain socket (NDJSON framing).

import { connect, type Socket } from "node:net";
import { createFrameReader } from "../lib/frame-reader";
import { logger } from "../lib/logger";
import { trackTask } from "../lib/main-stalls";
import {
  type JsonRpcMessage,
  type JsonRpcResponse,
  makeRequest,
  type PingResult,
  RING_BUFFER_CAPACITY,
  type SessionCreateParams,
  type SessionCreateResult,
  type SessionDataNotification,
  type SessionErrorNotification,
  type SessionExitNotification,
  type SessionInfo,
  type SessionListInfoResult,
  type SessionListResult,
  type SessionMemoryResult,
  type SessionSnapshotResult,
  type SidecarShuttingDownNotification,
} from "./pty-sidecar-protocol";
import { writeChunks } from "./write-chunks";

type DataCallback = (id: string, data: string, seq?: number) => void;
type ExitCallback = (id: string, exitCode: number, signal?: number) => void;
type ErrorCallback = (id: string, message: string) => void;
type ShutdownCallback = (reason: string, sessions: string[]) => void;

export class SidecarClient {
  /** The sidecar process this client reached (set by discovery) */
  pid: number | null = null;
  private socket: Socket | null = null;
  /** Linear reader (lib/frame-reader), the sidecar's end too. Bounded:
   *  this socket carries far more traffic than the MCP one and runs in the same
   *  main process, so an unbounded buffer here is the same OOM. */
  private feed = this.newFeed();

  private newFeed() {
    return createFrameReader<JsonRpcMessage>(
      (msg) => this.handleMessage(msg),
      () => logger.warn("[PtySidecar] Sidecar sent an oversized frame — discarding"),
      // A session.snapshot answers with the ENTIRE ring buffer in one frame, and
      // JSON escaping inflates it — measured, 8 MB of coloured output becomes
      // 10.7 M chars. At the default ceiling the reply is dropped and a reattached
      // terminal comes back blank, the exact thing the ring buffer exists to
      // prevent. ×2 clears the measured worst case with ~50% margin; ×4 was twice
      // the heap for headroom nothing needs.
      RING_BUFFER_CAPACITY * 2,
    );
  }

  private pendingRequests = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  private nextId = 1;
  private dataCallbacks: DataCallback[] = [];
  private exitCallbacks: ExitCallback[] = [];
  private errorCallbacks: ErrorCallback[] = [];
  private shutdownCallbacks: ShutdownCallback[] = [];
  private closeCallbacks: Array<() => void> = [];
  private connected = false;

  async connect(sockPath: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const sock = connect(sockPath);
      const timeout = setTimeout(() => {
        sock.destroy();
        reject(new Error("Sidecar connection timeout"));
      }, 5_000);

      sock.on("connect", () => {
        clearTimeout(timeout);
        this.socket = sock;
        this.connected = true;
        resolve();
      });

      sock.on("data", (chunk: Buffer) => this.feed(chunk));

      sock.on("close", () => {
        const wasConnected = this.connected;
        this.connected = false;
        this.socket = null;
        // A half-read frame (up to a whole ring snapshot) must not stay with a dead client
        this.feed = this.newFeed();
        if (wasConnected) for (const cb of this.closeCallbacks) cb();
        // Reject all pending requests
        for (const [, pending] of this.pendingRequests) {
          pending.reject(new Error("Sidecar connection closed"));
        }
        this.pendingRequests.clear();
      });

      sock.on("error", (err) => {
        clearTimeout(timeout);
        if (!this.connected) {
          reject(err);
        }
      });
    });
  }

  disconnect(): void {
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
      this.connected = false;
    }
  }

  isConnected(): boolean {
    return this.connected;
  }

  // ─── Event subscriptions ───────────────────────────────────────────

  onSessionData(cb: DataCallback): void {
    this.dataCallbacks.push(cb);
  }

  onSessionExit(cb: ExitCallback): void {
    this.exitCallbacks.push(cb);
  }

  onSessionError(cb: ErrorCallback): void {
    this.errorCallbacks.push(cb);
  }

  /** The sidecar is about to kill these sessions itself */
  onShuttingDown(cb: ShutdownCallback): void {
    this.shutdownCallbacks.push(cb);
  }

  /** The socket closed by itself (not through disconnect()) */
  onClose(cb: () => void): void {
    this.closeCallbacks.push(cb);
  }

  // ─── RPC methods ───────────────────────────────────────────────────

  async ping(): Promise<PingResult> {
    return this.call("ping") as Promise<PingResult>;
  }

  async createSession(params: SessionCreateParams): Promise<SessionCreateResult> {
    return this.call("session.create", params) as Promise<SessionCreateResult>;
  }

  async write(id: string, data: string): Promise<void> {
    // All sent now, in order: awaiting each would let a keystroke land between two chunks
    await Promise.all(
      writeChunks(data).map((chunk) => this.call("session.write", { id, data: chunk })),
    );
  }

  async resize(id: string, cols: number, rows: number): Promise<void> {
    await this.call("session.resize", { id, cols, rows });
  }

  async kill(id: string): Promise<void> {
    await this.call("session.kill", { id });
  }

  async destroy(id: string): Promise<void> {
    await this.call("session.destroy", { id });
  }

  /** The ring (only its tail with `maxBytes`) and the seq of the last frame it includes */
  async snapshot(id: string, maxBytes?: number): Promise<SessionSnapshotResult> {
    return (await this.call("session.snapshot", { id, maxBytes })) as SessionSnapshotResult;
  }

  /** Forget the session's ring buffer, so a later reattach does not replay it */
  async clear(id: string): Promise<void> {
    await this.call("session.clear", { id });
  }

  async listSessions(): Promise<string[]> {
    const result = (await this.call("session.list")) as SessionListResult;
    return result.sessions;
  }

  /** Returns sessions with their alive flag + exit info (for crash recovery) */
  async listSessionsInfo(): Promise<SessionInfo[]> {
    const result = (await this.call("session.listInfo")) as SessionListInfoResult;
    return result.sessions;
  }

  /** T143: per-session ring buffer memory usage, for Monitor > Resources */
  async getMemoryInfo(): Promise<SessionMemoryResult> {
    return this.call("session.memory") as Promise<SessionMemoryResult>;
  }

  async shutdown(): Promise<void> {
    await this.call("shutdown");
  }

  // ─── Internal ──────────────────────────────────────────────────────

  private call(method: string, params?: unknown): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.socket || !this.connected) {
        reject(new Error("Not connected to sidecar"));
        return;
      }
      const id = this.nextId++;
      // Per-request timeout (10s) to prevent indefinite hangs if sidecar is unresponsive
      const timer = setTimeout(() => {
        this.pendingRequests.delete(id);
        reject(new Error(`Sidecar RPC timeout: ${method}`));
      }, 10_000);
      this.pendingRequests.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      const msg = makeRequest(method, params);
      const parsed = JSON.parse(msg.trim());
      parsed.id = id;
      try {
        this.socket.write(`${JSON.stringify(parsed)}\n`);
      } catch (err) {
        clearTimeout(timer);
        this.pendingRequests.delete(id);
        reject(err as Error);
      }
    });
  }

  private handleMessage(msg: JsonRpcMessage): void {
    // Response to our request
    if ("id" in msg && !("method" in msg)) {
      const resp = msg as JsonRpcResponse;
      const pending = this.pendingRequests.get(resp.id);
      if (pending) {
        this.pendingRequests.delete(resp.id);
        if (resp.error) {
          pending.reject(new Error(resp.error.message));
        } else {
          pending.resolve(resp.result);
        }
      }
      return;
    }

    // Notification from sidecar
    if ("method" in msg && !("id" in msg)) {
      switch (msg.method) {
        case "session.data": {
          const p = msg.params as SessionDataNotification;
          trackTask("terminal output", () => {
            for (const cb of this.dataCallbacks) cb(p.id, p.data, p.seq);
          });
          break;
        }
        case "session.exit": {
          const p = msg.params as SessionExitNotification;
          for (const cb of this.exitCallbacks) cb(p.id, p.exitCode, p.signal);
          break;
        }
        case "sidecar.shuttingDown": {
          const p = msg.params as SidecarShuttingDownNotification;
          for (const cb of this.shutdownCallbacks) cb(p.reason, p.sessions);
          break;
        }
        case "session.error": {
          const p = msg.params as SessionErrorNotification;
          for (const cb of this.errorCallbacks) cb(p.id, p.message);
          break;
        }
      }
    }
  }
}
