import { createHash } from "node:crypto";

/** A retry with the caller's request_id answers with the original for this long */
export const REQUEST_WINDOW_MS = 6 * 60 * 60_000;
/** Without a request_id, the same content to the same place is a CLI's retry after a timeout */
export const REPEAT_WINDOW_MS = 60_000;
const REQUEST_ID_MAX = 200;

/** A hash of what was asked, never the text itself */
export function fingerprint(...parts: string[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export function requestIdOf(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.trim().slice(0, REQUEST_ID_MAX) || null;
}

export type RequestVerdict = "new" | "duplicate" | "conflict" | "expired";

/** What a send with a request_id already used means: the same call again, a different one under
 *  a reused key, or a key old enough to start over */
export function requestVerdict(
  prior: { at: number } | null,
  sameContent: boolean,
  now: number,
): RequestVerdict {
  if (!prior) return "new";
  if (now - prior.at > REQUEST_WINDOW_MS) return "expired";
  return sameContent ? "duplicate" : "conflict";
}

export const requestConflict = (requestId: string, original: string): string =>
  `request_id "${requestId}" was already used for a different message (${original}). ` +
  "A retry must repeat the same content; a new message needs a new request_id.";
