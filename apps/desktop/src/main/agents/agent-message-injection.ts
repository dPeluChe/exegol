/**
 * T157/T172 — turning a message into bytes an agent's TUI will accept.
 *
 * Split out of agent-messaging.ts. Everything about the WIRE lives here:
 * attribution framing, control-char sanitation, bracketed paste, the delayed
 * submit, and the pointer/pull path for bodies too long to type. The queue
 * decides WHEN to deliver; this module decides HOW.
 */

import type Database from "libsql";
import { getAgent } from "../db/queries/agents";
import { getMessage, listUnreadReceived, markMessageRead } from "../db/queries/messages";
import { logger } from "../lib/logger";
import { getPtyHost } from "../terminal/pty-host";
import { holdReason } from "./agent-message-queue";
import { noteInjected, type PendingMessage, setOutcome } from "./agent-message-state";
import { formatHeader } from "./message-banner";
import { hopsReached } from "./message-chain";
import { noteChainHops } from "./session-activity";

/**
 * Long bodies never touch the terminal.
 *
 * Pasting a 20k-character review into a TUI is slow, corrupts easily, and made
 * senders split their own messages into parts — a split the SENDER has to size
 * correctly, and it can't ("draco puede mandar 2 y fueron 3 porque no calculó
 * sus chars", Antonio 2026-08-13). So above this threshold we inject a one-line
 * pointer and the agent pulls the body with `messages_check`. The body was
 * already persisted in the `messages` table; nothing new has to be stored.
 *
 * Short messages stay inline: a coordination ping shouldn't cost a round trip.
 */
const INLINE_BODY_MAX_CHARS = 2_500;

/**
 * What a pointer promises the agent it can come and fetch.
 *
 * Deliberately NOT the body: `messages.content` already holds it and
 * `messages.read_at` already models "delivered, not yet read". Keeping a copy
 * here retained up to 12 KB per message in the main process for as long as the
 * agent ignored the pointer — and lost it entirely on restart, leaving the
 * injected "call messages_check" as a promise nothing could honour.
 * Only the framing that has no column lives here.
 */
interface PointerRef {
  messageId: string;
  fromAgentId: string;
  fromLabel: string;
  replyTarget: string;
  expectsReply: boolean;
  inReplyTo: string | null;
  hops?: readonly number[];
}

const pendingPull = new Map<string, PointerRef[]>();

function formatInjection(p: PendingMessage): string {
  const header = formatHeader(p);
  if (p.text.length <= INLINE_BODY_MAX_CHARS) return `${header}\n${p.text}`;

  const waiting = pendingPull.get(p.toAgentId)?.length ?? 0;
  const more = waiting > 1 ? ` (${waiting} messages waiting)` : "";
  return (
    `${header}\nThe body is ${p.text.length} characters — too long to paste here. ` +
    `Call the exegol tool \`messages_check\` to read it in full${more}.`
  );
}

/** The rows a restart left unread, framing lost, content kept. System messages have no sender */
function unreadRows(db: Database.Database, agentId: string) {
  const aliases = new Map<string, string>();
  const labelOf = (id: string) => {
    if (!aliases.has(id)) aliases.set(id, getAgent(db, id)?.alias || id);
    return aliases.get(id) as string;
  };
  return listUnreadReceived(db, agentId).map((m) => {
    const label = m.fromAgentId ? labelOf(m.fromAgentId) : "unknown";
    const ref: PointerRef = {
      messageId: m.id,
      fromAgentId: m.fromAgentId ?? "unknown",
      fromLabel: label,
      replyTarget: label,
      expectsReply: true,
      inReplyTo: null,
    };
    return { ref, body: m.content as string | null };
  });
}

/**
 * T172: hand over the bodies this agent was told to come and fetch. Draining is
 * the read receipt — a message pulled here is one the agent has in context.
 */
export function checkAgentMessages(
  db: Database.Database,
  agentId: string,
): {
  messages: Array<{
    messageId: string;
    from: string;
    fromAgentId: string;
    inReplyTo: string | null;
    expectsReply: boolean;
    replyTarget: string;
    text: string;
  }>;
} {
  const refs = pendingPull.get(agentId) ?? [];
  pendingPull.delete(agentId);

  // A restart drops the in-memory refs while the pointer stays in the agent's
  // scrollback. The rows survive, so honour the promise from the table — the
  // framing is lost, the content is not.
  const rows =
    refs.length > 0
      ? refs.map((r) => ({ ref: r, body: getMessage(db, r.messageId)?.content ?? null }))
      : unreadRows(db, agentId);

  const messages = [];
  for (const { ref, body } of rows) {
    if (body === null) continue; // row gone — nothing to hand over
    markMessageRead(db, ref.messageId);
    setOutcome(db, ref.messageId, "consumed");
    if (ref.hops?.length) noteChainHops(agentId, hopsReached(ref.hops));
    messages.push({
      messageId: ref.messageId,
      from: ref.fromLabel,
      fromAgentId: ref.fromAgentId,
      inReplyTo: ref.inReplyTo,
      expectsReply: ref.expectsReply,
      replyTarget: ref.replyTarget,
      text: body,
    });
  }
  return { messages };
}

/**
 * Bracketed paste is an in-band delimiter, NOT a sandbox: a message containing
 * ESC or a literal paste-end would close the block early and everything after
 * it would be typed as live keystrokes into the target's terminal. Strip C0 and C1
 * controls (keep \n and \t) before the text can reach a PTY.
 */
// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping them is the point
const CONTROL_CHARS_RE = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;

export function sanitizeAgentMessage(text: string): string {
  return text.replace(CONTROL_CHARS_RE, "");
}

// Our injected text is echoed back by the TUI and re-enters the output
// scraper. A message whose wrapped line happens to start with "error" marked
// the receiving agent as FAILED and cost a live codex session (2026-08-12).
const INJECTION_ECHO_WINDOW_MS = 6_000;
const lastInjectionAt = new Map<string, number>();

/** True while the agent's output may still contain our own injected text. */
export function isEchoingInjection(agentId: string): boolean {
  const at = lastInjectionAt.get(agentId);
  return at !== undefined && Date.now() - at < INJECTION_ECHO_WINDOW_MS;
}

/**
 * A TUI can swallow a `\r` that arrives in the SAME write as the paste — it is
 * still processing the paste when the carriage return lands, so the message
 * sits in the composer unsent. Orca hit this and submits on a separate timer;
 * we do the same.
 */
const SUBMIT_DELAY_MS = 500;

export function injectNow(p: PendingMessage): boolean {
  if (!getPtyHost().isAlive(p.toAgentId)) return false;
  if (p.onDelivered) {
    if (!paste(p.toAgentId, p.text, p.messageId)) return false;
    p.onDelivered();
    return true;
  }

  const isLong = p.text.length > INLINE_BODY_MAX_CHARS;
  if (isLong) {
    // Queue for pull BEFORE formatting, so the pointer's count includes it.
    const refs = pendingPull.get(p.toAgentId) ?? [];
    refs.push({
      messageId: p.messageId,
      fromAgentId: p.fromAgentId,
      fromLabel: p.fromLabel,
      replyTarget: p.replyTarget,
      expectsReply: p.expectsReply,
      inReplyTo: p.inReplyTo,
      hops: p.hops,
    });
    pendingPull.set(p.toAgentId, refs);
  }
  if (!paste(p.toAgentId, sanitizeAgentMessage(formatInjection(p)), p.messageId)) return false;

  // A pointer is consumed when the body is PULLED, not when the turn ends —
  // an agent can close a turn without ever calling messages_check.
  if (!isLong) noteInjected(p);
  if (p.hops?.length) noteChainHops(p.toAgentId, hopsReached(p.hops));
  logger.info(
    `[AgentMsg] Delivered ${p.messageId} ${p.fromAgentId} → ${p.toAgentId}${isLong ? " (pointer — body awaits messages_check)" : ""}`,
  );
  return true;
}

/** Type `body` into the agent's prompt and submit it */
function paste(agentId: string, body: string, messageId: string): boolean {
  const ptyHost = getPtyHost();
  // Bracketed paste: multi-line content must not submit one turn per line.
  try {
    ptyHost.write(agentId, `\x1b[200~${body}\x1b[201~`);
  } catch (err) {
    // Always close the paste: a half-written block leaves the terminal in paste
    // mode, where everything the user types afterwards is swallowed.
    try {
      ptyHost.write(agentId, "\x1b[201~");
    } catch {
      /* the PTY is gone — nothing left to close */
    }
    logger.warn(`[AgentMsg] Write failed for ${messageId} → ${agentId}:`, err);
    return false;
  }

  const submit = setTimeout(() => {
    if (!ptyHost.isAlive(agentId)) return;
    try {
      ptyHost.write(agentId, "\r");
    } catch (err) {
      logger.warn(`[AgentMsg] Submit failed for ${messageId} → ${agentId}:`, err);
      return;
    }
    watchSubmit(agentId, messageId);
  }, SUBMIT_DELAY_MS);
  submit.unref?.();

  lastInjectionAt.set(agentId, Date.now());
  return true;
}

/**
 * A TUI busy with the paste can still swallow the delayed `\r`: the message then sits in the
 * composer while it counts as delivered. An agent that reports every turn start gets the Enter
 * again (an extra one on an empty prompt does nothing); the others have no signal to wait for
 */
export const SUBMIT_CONFIRM_MS = 4_000;
export const SUBMIT_RETRIES = 2;
const turnSignalAgents = new Set<string>();
const submitWatches = new Map<
  string,
  { messageId: string; retries: number; timer: ReturnType<typeof setTimeout> }
>();

function watchSubmit(agentId: string, messageId: string, retries = 0): void {
  if (!turnSignalAgents.has(agentId)) return;
  clearTimeout(submitWatches.get(agentId)?.timer);
  const timer = setTimeout(() => {
    submitWatches.delete(agentId);
    const ptyHost = getPtyHost();
    if (!ptyHost.isAlive(agentId)) return;
    if (retries >= SUBMIT_RETRIES) {
      logger.warn(
        `[AgentMsg] ${messageId} → ${agentId} not submitted: no turn started after ${retries} extra Enter`,
      );
      return;
    }
    // Since the paste the person began to type, or a dialog came up: this Enter would be theirs
    const held = holdReason(agentId);
    if (held) {
      logger.info(`[AgentMsg] ${messageId} → ${agentId} Enter not sent again: ${held}`);
      return;
    }
    try {
      ptyHost.write(agentId, "\r");
    } catch (err) {
      logger.warn(`[AgentMsg] Submit retry failed for ${messageId} → ${agentId}:`, err);
      return;
    }
    watchSubmit(agentId, messageId, retries + 1);
  }, SUBMIT_CONFIRM_MS);
  timer.unref?.();
  submitWatches.set(agentId, { messageId, retries, timer });
}

/** A turn started: the pasted message, if any, was submitted. `everyTurn`: the CLI reports each
 *  start (hooks, OSC 7501), which the retries wait for; OSC 9;4 progress shows only on some */
export function noteTurnStarted(agentId: string, everyTurn: boolean): void {
  if (everyTurn) turnSignalAgents.add(agentId);
  const watch = submitWatches.get(agentId);
  if (!watch) return;
  clearTimeout(watch.timer);
  submitWatches.delete(agentId);
  if (watch.retries > 0) {
    logger.info(
      `[AgentMsg] ${watch.messageId} → ${agentId} submitted after ${watch.retries} extra Enter`,
    );
  }
}

/** Runtime state keyed by agent, dropped when its session ends. */
export function forgetAgentInjectionState(agentId: string): void {
  pendingPull.delete(agentId);
  lastInjectionAt.delete(agentId);
  turnSignalAgents.delete(agentId);
  clearTimeout(submitWatches.get(agentId)?.timer);
  submitWatches.delete(agentId);
}
