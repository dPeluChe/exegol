import type Database from "libsql";
import { findMessageByClientKey, releaseClientKey } from "../db/queries/messages";
import { requestConflict, requestVerdict } from "../lib/request-idempotency";
import { AgentMessagingError } from "./messaging-error";

/** The message an earlier agent_send with this request_id wrote, when this is its retry. Other
 *  content under the key throws; a key past its window is released, so the send goes ahead */
export function priorRequest(
  db: Database.Database,
  input: { fromAgentId: string; clientKey: string; toAgentId: string; text: string },
  now: number,
): string | null {
  const prior = findMessageByClientKey(db, input.fromAgentId, input.clientKey);
  if (!prior) return null;
  const same = prior.toAgentId === input.toAgentId && prior.content === input.text;
  const verdict = requestVerdict({ at: prior.createdAt * 1000 }, same, now);
  if (verdict === "conflict") {
    throw new AgentMessagingError(requestConflict(input.clientKey, prior.id), -32602);
  }
  if (verdict === "expired") releaseClientKey(db, prior.id);
  return verdict === "duplicate" ? prior.id : null;
}
