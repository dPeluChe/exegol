import type Database from "libsql";
import {
  findRepeatedMessage,
  findRequestedMessage,
  type InboxRequest,
  releaseRequestKey,
} from "../db/queries/inbox";
import { InboxError } from "../inbox/threads";
import { text } from "../lib/names";
import {
  fingerprint,
  REPEAT_WINDOW_MS,
  requestConflict,
  requestIdOf,
  requestVerdict,
} from "../lib/request-idempotency";

/** What a post or a reply asks: the same call again has the same fingerprint */
export function inboxRequest(kind: "post" | "reply", args: Record<string, unknown>): InboxRequest {
  const asked =
    kind === "post"
      ? [args.target, args.colab, args.to_project, args.to_session, args.title, args.body, args.url]
      : [args.thread, args.body];
  const refs = kind === "post" ? JSON.stringify(args.refs ?? []) : "";
  return {
    requestId: requestIdOf(args.request_id),
    fingerprint: fingerprint(kind, ...asked.map(text), refs),
  };
}

/** The message this call already wrote, if it is a retry; a reused key with other content throws */
export function priorInbox(
  db: Database.Database,
  agentId: string,
  request: InboxRequest,
  now: number,
): { thread: string; seq: number } | null {
  if (!request.requestId) {
    const since = Math.floor((now - REPEAT_WINDOW_MS) / 1000);
    const repeat = findRepeatedMessage(db, agentId, request.fingerprint, since);
    return repeat && { thread: repeat.threadId, seq: repeat.seq };
  }
  const prior = findRequestedMessage(db, agentId, request.requestId);
  if (!prior) return null;
  const { threadId: thread, seq, createdAt } = prior.message;
  const same = prior.fingerprint === request.fingerprint;
  const verdict = requestVerdict({ at: createdAt * 1000 }, same, now);
  if (verdict === "conflict") {
    throw new InboxError(requestConflict(request.requestId, `${thread} #${seq}`));
  }
  if (verdict === "expired") releaseRequestKey(db, thread, seq);
  return verdict === "duplicate" ? { thread, seq } : null;
}

export const ALREADY_WRITTEN =
  "Already written by an earlier call with the same content — not again.";
