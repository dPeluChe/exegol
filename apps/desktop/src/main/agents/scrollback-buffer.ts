import type { SessionMaps } from "./session-maps";

/** Small PTY chunks (echo, TUI redraws) are merged up to this size: past ~50k entries V8's
 *  Array#shift copies the whole array, and a 1 MB buffer of 10-byte chunks reaches 100k */
export const SCROLLBACK_CHUNK_CHARS = 4096;

/** Keep the LAST maxScrollbackBytes: attention tails, final output and scoring read the end */
export function appendScrollback(
  maps: SessionMaps,
  agentId: string,
  data: string,
  maxScrollbackBytes: number,
): void {
  const chunks = maps.scrollbackBuffers.get(agentId);
  if (!chunks) return;
  const last = chunks.at(-1);
  if (last !== undefined && last.length + data.length <= SCROLLBACK_CHUNK_CHARS) {
    chunks[chunks.length - 1] = last + data;
  } else {
    chunks.push(data);
  }
  let size = (maps.scrollbackSizes.get(agentId) ?? 0) + data.length;
  while (size > maxScrollbackBytes && chunks.length > 1) size -= chunks.shift()?.length ?? 0;
  maps.scrollbackSizes.set(agentId, size);
}

function tailOf(chunks: readonly string[] | undefined, maxChars: number) {
  if (!chunks || maxChars <= 0) return { text: "", cut: false };
  let start = chunks.length;
  let size = 0;
  while (start > 0 && size < maxChars) size += chunks[--start]?.length ?? 0;
  return { text: chunks.slice(start).join("").slice(-maxChars), cut: start > 0 || size > maxChars };
}

/** The last `maxChars` of the buffer, joining only the chunks that hold them */
export function scrollbackTail(chunks: readonly string[] | undefined, maxChars: number): string {
  return tailOf(chunks, maxChars).text;
}

/** scrollbackTail for escape stripping. A cut can land inside an OSC/DCS payload whose
 *  introducer is gone: start after the first BEL or at the first ESC (state is known there),
 *  and with neither the state is unknown, so nothing is kept */
export function scrollbackStripTail(
  chunks: readonly string[] | undefined,
  maxChars: number,
): string {
  const { text, cut } = tailOf(chunks, maxChars);
  return cut ? fromCleanState(text) : text;
}

function fromCleanState(cut: string): string {
  const esc = cut.indexOf("\x1b");
  const bel = cut.indexOf("\x07");
  if (bel !== -1 && (esc === -1 || bel < esc)) return cut.slice(bel + 1);
  if (esc === -1) return "";
  return cut.slice(cut[esc + 1] === "\\" ? esc + 2 : esc);
}
