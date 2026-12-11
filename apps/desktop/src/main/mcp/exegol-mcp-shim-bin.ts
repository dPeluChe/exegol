/**
 * Exegol MCP shim: the process a CLI spawns as its "exegol" server. Speaks MCP over stdio to the
 * CLI and forwards calls over the socket to the main process (exegol-server.ts). Runs with
 * ELECTRON_RUN_AS_NODE. Diagnostics go to stderr; stdout is the protocol.
 */

import { connect } from "node:net";
import { join } from "node:path";
import {
  completeResult,
  discoverResult,
  initializeResult,
  toolsResult,
  unsupportedVersionError,
} from "./exegol-mcp-handshake";
import { resolveShimToken } from "./exegol-mcp-token-file";
import {
  createFrameReader,
  type ExegolAccessMode,
  encodeRequest,
  type JsonRpcResponse,
  MCP_SOCK_PATH,
} from "./exegol-protocol";
import { getToolDefsForAccessMode } from "./exegol-tool-defs";

// Identity is the token; the env mode only shapes the offline tools/list and fails closed
function resolveToken(): string {
  return resolveShimToken(process.env, process.cwd());
}

let token = resolveToken();
if (!token) {
  process.stderr.write(
    `[exegol-mcp-shim] no token (EXEGOL_MCP_TOKEN, EXEGOL_MCP_SESSION, EXEGOL_MCP_TOKEN_PATH or ${join(process.cwd(), ".mcp.json")}): calls will be unauthorized\n`,
  );
}
const displayMode = (process.env.EXEGOL_ACCESS_MODE as ExegolAccessMode) ?? "read";

// ─── stdio framing ──────────────────────────────────────────────────────────
// Newline-delimited JSON is what clients send; Content-Length framing is auto-detected per
// message and answered in kind.

// Bytes, not a string: Content-Length counts bytes
let stdinBuffer = Buffer.alloc(0);
const HEADER_SEP = Buffer.from("\r\n\r\n");

process.stdin.on("data", (chunk: Buffer) => {
  stdinBuffer = stdinBuffer.length === 0 ? Buffer.from(chunk) : Buffer.concat([stdinBuffer, chunk]);
  processStdinBuffer();
});
// The shim is the CLI's child: when the CLI goes away, so do we. Without this
// the socket handle keeps the loop alive and orphans pile up across sessions.
process.stdin.on("end", () => process.exit(0));
process.stdout.on("error", () => process.exit(0));

function processStdinBuffer(): void {
  for (;;) {
    let start = 0;
    while (start < stdinBuffer.length && stdinBuffer[start] !== undefined) {
      const b = stdinBuffer[start] as number;
      if (b === 0x20 || b === 0x09 || b === 0x0a || b === 0x0d) start++;
      else break;
    }
    if (start > 0) stdinBuffer = stdinBuffer.subarray(start);
    if (stdinBuffer.length === 0) return;

    const headerEnd = stdinBuffer.indexOf(HEADER_SEP);
    const maybeHeader =
      headerEnd === -1 ? null : stdinBuffer.subarray(0, headerEnd).toString("latin1").toLowerCase();
    if (maybeHeader?.includes("content-length:")) {
      const match = maybeHeader.match(/content-length:\s*(\d+)/);
      const contentLength = Number.parseInt(match?.[1] ?? "0", 10);
      const contentStart = headerEnd + HEADER_SEP.length;
      if (stdinBuffer.length < contentStart + contentLength) return; // wait for the rest
      const content = stdinBuffer.subarray(contentStart, contentStart + contentLength).toString();
      stdinBuffer = stdinBuffer.subarray(contentStart + contentLength);
      dispatchRaw(content, true);
      continue;
    }

    const nl = stdinBuffer.indexOf(0x0a);
    if (nl === -1) return;
    const line = stdinBuffer.subarray(0, nl).toString().trim();
    stdinBuffer = stdinBuffer.subarray(nl + 1);
    if (line.length === 0) continue;
    dispatchRaw(line, false);
  }
}

function dispatchRaw(content: string, framed: boolean): void {
  try {
    handleClientMessage(JSON.parse(content), framed);
  } catch (err) {
    process.stderr.write(`[exegol-mcp-shim] failed to parse client message: ${err}\n`);
  }
}

declare const __EXEGOL_VERSION__: string;

function writeToClient(
  id: number | string,
  // Captured per REQUEST: async replies (a 30s tool call) must not inherit the
  // framing of whatever message happened to arrive meanwhile.
  framed: boolean,
  result: object = {},
  error?: { code: number; message: string; data?: unknown },
): void {
  const body = error
    ? { jsonrpc: "2.0", id, error }
    : { jsonrpc: "2.0", id, result: completeResult(result) };
  const msg = JSON.stringify(body);
  if (framed) {
    process.stdout.write(`Content-Length: ${Buffer.byteLength(msg, "utf-8")}\r\n\r\n${msg}`);
  } else {
    process.stdout.write(`${msg}\n`);
  }
}

// ─── Unix socket connection to the main process ────────────────────────────

let nextSocketId = 1;
interface PendingCall {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  /** Did this request actually reach the socket? Decides whether a failure
   *  means "never ran" or "unknown" — see callSocket. */
  sent: boolean;
  /** What the agent can do about an ambiguous outcome. Per-tool, because the
   *  transport has no business knowing agent_send's idempotency protocol. */
  recoveryHint: string;
}

/** Only agent_send can be replayed safely today (it takes an idempotency key
 *  and exposes message_status); everything else gets no false promise. */
function recoveryHintFor(tool: string): string {
  return tool === "agent_send"
    ? " Check message_status, or retry with the same message_id — identical keys are never delivered twice."
    : " Verify the outcome before retrying.";
}
const pending = new Map<number, PendingCall>();
const CALL_TIMEOUT_MS = 30_000;
const RECONNECT_BASE_MS = 1_000;
// Deliberately well under CALL_TIMEOUT_MS: at a 30s ceiling the first call after
// an outage could time out before the socket even retried.
const RECONNECT_MAX_MS = 5_000;
const MAX_OUTBOX = 64;

// The shim outlives app restarts: reconnect with backoff. Calls made while down wait in the
// outbox and flush only if still pending, so one that timed out never re-runs.
let socket: ReturnType<typeof connect> | null = null;
let reconnectScheduled = false;
let reconnectDelay = RECONNECT_BASE_MS;
let loggedThisOutage = false;
const outbox: Array<{ id: number; payload: string }> = [];

function rejectAllPending(): void {
  for (const [id, waiter] of pending) {
    pending.delete(id);
    waiter.reject(
      new Error(
        waiter.sent
          ? `Exegol MCP disconnected while your call was in flight — it may or may not have run.${waiter.recoveryHint}`
          : "Exegol MCP disconnected (the app is restarting or was closed) — the call was NOT executed; retry in a moment",
      ),
    );
  }
}

function scheduleReconnect(): void {
  if (reconnectScheduled) return;
  reconnectScheduled = true;
  const timer = setTimeout(() => {
    reconnectScheduled = false;
    connectSocket();
  }, reconnectDelay);
  reconnectDelay = Math.min(reconnectDelay * 2, RECONNECT_MAX_MS);
  timer.unref?.();
}

function connectSocket(): void {
  const sock = connect(MCP_SOCK_PATH);
  sock.on("connect", () => {
    socket = sock;
    reconnectDelay = RECONNECT_BASE_MS;
    loggedThisOutage = false;
    // No waiter: the app only needs to know this session's bridge is up (again). A fresh read:
    // the app may have re-armed the token while it was down
    token = resolveToken() || token;
    if (token) sock.write(encodeRequest(nextSocketId++, "hello", { token, ppid: process.ppid }));
    for (const { id, payload } of outbox.splice(0)) {
      const waiter = pending.get(id);
      if (!waiter) continue; // dropped: the caller already timed out
      sock.write(payload);
      waiter.sent = true;
    }
  });
  sock.on(
    "data",
    createFrameReader<JsonRpcResponse>((res) => {
      const waiter = pending.get(res.id);
      if (!waiter) return;
      pending.delete(res.id);
      if (res.error) waiter.reject(new Error(res.error.message));
      else waiter.resolve(res.result);
    }),
  );
  sock.on("error", (err) => {
    // Null the socket HERE too: `error` precedes `close` asynchronously, and a
    // call issued in that window would be written to a destroyed stream and
    // silently lost instead of landing in the outbox.
    if (socket === sock) socket = null;
    if (!loggedThisOutage) {
      process.stderr.write(`[exegol-mcp-shim] socket error: ${err.message} (retrying)\n`);
      loggedThisOutage = true;
    }
  });
  sock.on("close", () => {
    if (socket === sock) {
      socket = null;
      rejectAllPending();
    }
    sock.destroy();
    scheduleReconnect();
  });
}

connectSocket();

function socketWritable(): boolean {
  return !!socket && !socket.destroyed && socket.writable;
}

function callSocket(
  method: string,
  params: Record<string, unknown>,
  label = method,
  timeoutMs = CALL_TIMEOUT_MS,
): Promise<unknown> {
  const id = nextSocketId++;
  // Whether it reached the wire decides what a timeout means: in the outbox it never ran; written,
  // it may have run and lost the ack.
  return new Promise((resolve, reject) => {
    // Settling clears the 30 s timer, so a long session's answered calls do not pile up behind it
    const entry: PendingCall = {
      resolve: (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      reject: (e) => {
        clearTimeout(timer);
        reject(e);
      },
      sent: false,
      recoveryHint: recoveryHintFor(label),
    };
    pending.set(id, entry);
    const timer = setTimeout(() => {
      if (pending.delete(id)) {
        // Drop the queued payload too, or a reconnect would replay a call the
        // caller already gave up on.
        const idx = outbox.findIndex((e) => e.id === id);
        if (idx !== -1) outbox.splice(idx, 1);
        reject(
          new Error(
            entry.sent
              ? `Exegol MCP did not answer "${label}" in 30s. The call REACHED the app, so it may or may not have run — do NOT blindly retry.${entry.recoveryHint}`
              : `Exegol MCP unreachable — is the Exegol app running? ("${label}" was NOT executed; retrying is safe.)`,
          ),
        );
      }
    }, timeoutMs);
    timer.unref?.();
    const payload = encodeRequest(id, method, params);
    if (socketWritable()) {
      socket?.write(payload);
      entry.sent = true;
      return;
    }
    if (outbox.length >= MAX_OUTBOX) {
      const dropped = outbox.shift();
      const waiter = dropped && pending.get(dropped.id);
      if (dropped && waiter) {
        pending.delete(dropped.id);
        waiter.reject(new Error("Exegol MCP outbox full — dropped"));
      }
    }
    outbox.push({ id, payload });
  });
}

const SESSION_WAIT_MS = 500;

/** Bounded: a slow init times the client out. Queued, as the first call beats the socket's connect */
function sessionInstructions(): Promise<string> {
  const identity = { token, ppid: process.ppid };
  return callSocket("session_context", identity, "session_context", SESSION_WAIT_MS)
    .then((result) => (result as { text?: string } | null)?.text ?? "")
    .catch(() => "");
}

async function callTool(tool: string, args: unknown): Promise<unknown> {
  try {
    return await callSocket("call_tool", { tool, args, token, ppid: process.ppid }, tool);
  } catch (err) {
    // A stale token (app restarted, config rewritten): the file may hold a re-armed one
    if (err instanceof Error && err.message.includes("EXEGOL_MCP_TOKEN")) {
      const fresh = resolveToken();
      if (fresh && fresh !== token) {
        token = fresh;
        process.stderr.write("[exegol-mcp-shim] token refreshed from disk, retrying\n");
        return callSocket("call_tool", { tool, args, token, ppid: process.ppid }, tool);
      }
    }
    throw err;
  }
}

// ─── MCP protocol handling ──────────────────────────────────────────────────

function handleClientMessage(
  msg: { id?: number | string; method: string; params?: unknown },
  framed: boolean,
): void {
  if (msg.id === undefined) return; // notification — nothing to reply to

  const unsupported = unsupportedVersionError(msg.params);
  if (unsupported) {
    writeToClient(msg.id, framed, undefined, unsupported);
    return;
  }

  switch (msg.method) {
    case "initialize": {
      const requested = (msg.params as { protocolVersion?: string } | undefined)?.protocolVersion;
      void sessionInstructions().then((session) =>
        writeToClient(
          msg.id as number,
          framed,
          initializeResult(requested, __EXEGOL_VERSION__, session),
        ),
      );
      return;
    }

    case "server/discover":
      void sessionInstructions().then((session) =>
        writeToClient(msg.id as number, framed, discoverResult(__EXEGOL_VERSION__, session)),
      );
      return;

    case "ping":
      writeToClient(msg.id, framed, {});
      return;

    case "tools/list": {
      const reply = (tools?: unknown[]) =>
        writeToClient(
          msg.id as number,
          framed,
          toolsResult(tools?.length ? tools : getToolDefsForAccessMode(displayMode, false)),
        );
      // Socket down: answer from the bundle now, queuing stalls the client past its init timeout
      if (!socket) {
        reply();
        return;
      }
      callSocket("list_tools", { token, ppid: process.ppid })
        .then((result) => reply((result as { tools?: unknown[] } | null)?.tools))
        .catch(() => reply());
      return;
    }

    case "tools/call": {
      const params = msg.params as { name: string; arguments?: unknown };
      callTool(params.name, params.arguments ?? {})
        .then((result) => {
          // Ready-made content blocks (browser_screenshot's image) go through as they are
          const blocks = (result as { __mcpContent?: unknown } | null)?.__mcpContent;
          writeToClient(msg.id as number, framed, {
            content: Array.isArray(blocks)
              ? blocks
              : [{ type: "text", text: JSON.stringify(result) }],
          });
        })
        .catch((err: Error) => {
          writeToClient(msg.id as number, framed, {
            content: [{ type: "text", text: err.message }],
            isError: true,
          });
        });
      return;
    }

    default:
      writeToClient(msg.id, framed, undefined, {
        code: -32601,
        message: `Unknown method: ${msg.method}`,
      });
  }
}
