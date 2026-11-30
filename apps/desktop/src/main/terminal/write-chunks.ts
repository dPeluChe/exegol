/**
 * UTF-16 units per `session.write`. JSON escapes a control character as `\uXXXX`, so a chunk is at
 * most 6 bytes a unit: 1.5 MB, well under the sidecar's 8 MB frame ceiling, past which it drops
 * the whole frame without a word.
 */
export const WRITE_CHUNK_UNITS = 256 * 1024;

/** Splits a terminal write into frames the sidecar accepts, never between a surrogate pair */
export function writeChunks(data: string, max: number = WRITE_CHUNK_UNITS): string[] {
  if (data.length <= max) return [data];
  const chunks: string[] = [];
  let start = 0;
  while (start < data.length) {
    let end = Math.min(start + max, data.length);
    const last = data.charCodeAt(end - 1);
    if (end < data.length && last >= 0xd800 && last <= 0xdbff) end -= 1;
    chunks.push(data.slice(start, end));
    start = end;
  }
  return chunks;
}
