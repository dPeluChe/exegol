import type { FollowUpItem, FollowUpsChangedEvent } from "@exegol/shared";
import { stripTerminalReports } from "@exegol/shared";
import type Database from "libsql";
import { markMessagesUndeliverable } from "../db/queries/messages";
import { broadcast } from "../lib/event-bus";
import { logger } from "../lib/logger";
import { getPtyHost } from "../terminal/pty-host";
import type { PendingMessage } from "./agent-message-state";
import { draftLengthAfter, inputShape } from "./input-draft";
import { CHAIN_WINDOW_MINUTES, chainHolds, MESSAGE_DEPTH_CAP } from "./message-chain";
import { msSincePersonInput, notePersonInput } from "./session-activity";

const queues = new Map<string, PendingMessage[]>();

export const queuedAgentIds = (): string[] => [...queues.keys()];

export const hasQueuedMessages = (): boolean => queues.size > 0;

export function countQueued(count: (queue: PendingMessage[]) => number): number {
  let total = 0;
  for (const q of queues.values()) total += count(q);
  return total;
}

export function storeQueue(agentId: string, queue: PendingMessage[]): void {
  queues.set(agentId, queue);
}

/** Next in line; a queue left empty is gone, so `queues` only ever holds agents with work */
export function shiftQueued(agentId: string): PendingMessage | undefined {
  const queue = queues.get(agentId);
  const next = queue?.shift();
  if (queue?.length === 0) queues.delete(agentId);
  return next;
}

export function drainQueue(agentId: string): PendingMessage[] {
  const pending = queues.get(agentId) ?? [];
  queues.delete(agentId);
  return pending;
}

export function forgetQueueState(agentId: string): void {
  queues.delete(agentId);
  agentsAwaitingApproval.delete(agentId);
  drafts.delete(agentId);
}

// Agents blocked on a permission dialog are `waiting_input` in the DB exactly
// like idle ones — but injecting there ends with Enter, which confirms the
// highlighted option. Track the transient attention flag so a sender can never
// approve another agent's pending action.
const agentsAwaitingApproval = new Set<string>();

export function setAgentAwaitingApproval(agentId: string, awaiting: boolean): void {
  if (awaiting) agentsAwaitingApproval.add(agentId);
  else agentsAwaitingApproval.delete(agentId);
}

// Counts each raise: a holder drops the flag only if no other approval raised it since its own
let approvalRaises = 0;
const approvalRaisedAt = new Map<string, number>();

export function approvalStamp(agentId: string): number | undefined {
  return approvalRaisedAt.get(agentId);
}

export function isAgentAwaitingApproval(agentId: string): boolean {
  return agentsAwaitingApproval.has(agentId);
}

/** A status push seen as the approval flag. A dialog redrawn and scraped as plain waiting_input
 *  is still the dialog, so only leaving waiting_input or a reported turn end clears it. */
export function noteApprovalStatus(
  agentId: string,
  event: { status: string; needsAttention?: boolean; turnEnded?: number },
): void {
  const mayKeep = event.status === "waiting_input" && !event.turnEnded;
  if (event.needsAttention === true) approvalRaisedAt.set(agentId, ++approvalRaises);
  setAgentAwaitingApproval(
    agentId,
    event.needsAttention === true || (mayKeep && agentsAwaitingApproval.has(agentId)),
  );
}

/** A hook-reported approval or a dialog on its screen (CLIs with no hook for it): Enter answers it */
export function needsUser(agentId: string): boolean {
  return agentsAwaitingApproval.has(agentId) || getPtyHost().holdsEnter(agentId);
}

// Bytes cannot see every way a prompt empties (Esc, Ctrl+K), so a quiet draft stops holding
const DRAFT_HOLD_MS = 10 * 60_000;
const drafts = new Map<string, { length: number; at: number }>();

/** The person's keys only: what Exegol types goes straight to the PTY and never lands here */
export function noteDraftInput(agentId: string, data: string): void {
  if (stripTerminalReports(data) !== "") notePersonInput(agentId);
  const current = drafts.get(agentId)?.length ?? 0;
  const length = draftLengthAfter(current, data);
  if (length === 0) {
    drafts.delete(agentId);
    return;
  }
  // A key that answers a dialog is no text in the prompt
  if (current === 0) {
    if (needsUser(agentId)) return;
    logger.info(`[Draft] ${agentId} started: ${inputShape(data)}`);
  }
  // Focus reports, arrows and clicks change no text: they must not restart the quiet period
  if (length === current) return;
  drafts.set(agentId, { length, at: Date.now() });
}

/** Counts only: how much unsent text the keys add up to, and how long since it last changed */
export function draftNote(agentId: string): string {
  const draft = drafts.get(agentId);
  if (!draft) return "";
  return ` (${draft.length} char(s), ${Math.round((Date.now() - draft.at) / 1000)}s since the last one)`;
}

/** Text the person typed and never sent, however old: a restart or suspend would lose it */
export function hasUnsentText(agentId: string): boolean {
  return drafts.has(agentId);
}

function hasDraft(agentId: string): boolean {
  const draft = drafts.get(agentId);
  return !!draft && Date.now() - draft.at < DRAFT_HOLD_MS;
}

export type HoldReason = "approval" | "dialog" | "draft" | "chain";

/** What a sender is told: the person clears each of these in the session's terminal */
export const HOLD_NOTE: Record<HoldReason, string> = {
  approval: "the session waits on an approval",
  dialog: "a dialog is on its screen",
  draft: "the person has unsent text in its prompt",
  chain: `more than ${MESSAGE_DEPTH_CAP} agent messages woke sessions one after another within ${CHAIN_WINDOW_MINUTES} minutes with no word from the person: it waits until the person writes in that session`,
};

/** Pasted text ends with Enter: it would answer a dialog, or send the person's half-typed prompt.
 *  `incoming`: a message about to join the queue */
export function holdReason(agentId: string, incoming?: PendingMessage): HoldReason | null {
  if (agentsAwaitingApproval.has(agentId)) return "approval";
  if (getPtyHost().holdsEnter(agentId)) return "dialog";
  if (hasDraft(agentId)) return "draft";
  const since = msSincePersonInput(agentId);
  const now = Date.now();
  const waits = (p: PendingMessage) => chainHolds(p, since, now);
  return queuedFor(agentId).some(waits) || (incoming && waits(incoming)) ? "chain" : null;
}

export function holdsDelivery(agentId: string): boolean {
  return holdReason(agentId) !== null;
}

/** The queue died; the row is where the sender can still learn that (follow-ups have no row). */
export function markUndeliverable(db: Database.Database, pending: PendingMessage[]): void {
  markMessagesUndeliverable(
    db,
    pending.filter((p) => !p.onDelivered).map((p) => p.messageId),
  );
}

export function queuedFor(agentId: string): readonly PendingMessage[] {
  return queues.get(agentId) ?? [];
}

/** Remove the first queued item that matches, without delivering it */
export function takeQueued(
  agentId: string,
  match: (p: PendingMessage) => boolean,
): PendingMessage | null {
  const queue = queues.get(agentId);
  const idx = queue?.findIndex(match) ?? -1;
  if (!queue || idx === -1) return null;
  const [taken] = queue.splice(idx, 1);
  if (queue.length === 0) queues.delete(agentId);
  return taken ?? null;
}

export function listFollowUps(agentId: string): FollowUpItem[] {
  return queuedFor(agentId)
    .filter((p) => p.onDelivered)
    .map((p) => ({ id: p.messageId, text: p.text }));
}

/** The renderer's follow-up count follows every change to them */
export function notifyFollowUps(agentId: string): void {
  const event: FollowUpsChangedEvent = { agentId, items: listFollowUps(agentId) };
  broadcast("agent:follow-ups", event);
}
