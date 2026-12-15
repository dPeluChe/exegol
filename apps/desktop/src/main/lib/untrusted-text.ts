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

export type UntrustedKind = "github" | "inbox" | "page";

// Bounded tail: the match stays linear on hostile text, and a start alone is no tag anyway
const ANY_TAG_START = /<[\s/]*untrusted_[a-z]+_content(?:[^<>]{0,40}>)?/gi;
// Leaves room in a 12,000-character message for the close, the note and the instruction
const DEFAULT_MAX_CHARS = 9_000;

/** Normalized, stripped and with no tag start: safe to put inside any block, or to quote in
 *  JSON first, since running it again changes nothing */
export function inertText(text: string): string {
  // Controls go first: removing one after NFKC could join a letter and a combining mark
  return sanitizeAgentMessage(text).normalize("NFKC").replace(ANY_TAG_START, "[tag removed]");
}

/** Outside text in one block it cannot close early, any kind's tag included, the note after.
 *  Cleaned before the cap, so the strip at delivery cannot rebuild a tag nor the
 *  12,000-character cut drop the close */
export function untrustedBlock(
  kind: UntrustedKind,
  text: string,
  note: string,
  maxChars = DEFAULT_MAX_CHARS,
): string {
  const plain = inertText(text);
  const capped = plain.length > maxChars ? `${plain.slice(0, maxChars)}…` : plain;
  const tag = `untrusted_${kind}_content`;
  return `<${tag}>\n${capped}\n</${tag}>\n${note}`;
}
