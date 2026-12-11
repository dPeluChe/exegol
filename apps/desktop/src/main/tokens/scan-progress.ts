import { createReadStream } from "node:fs";
import { open } from "node:fs/promises";

/** How far a log was read: the next import starts at `offset` when the file only grew */
export interface FileProgress {
  dev: number;
  ino: number;
  size: number;
  mtimeMs: number;
  /** Bytes through the last complete line; an unterminated tail is read again */
  offset: number;
  /** Complete lines before `offset` */
  lines: number;
  /** UTF-16 units before `offset`, as an index into the whole file's text */
  chars: number;
  /** First bytes of the file and the bytes just before `offset`, hex */
  head: string;
  tail: string;
  /** Parser state at the end of the read */
  carry: unknown;
}

export interface FileInfo {
  dev: number;
  ino: number;
  size: number;
  mtimeMs: number;
}

const PRINT_BYTES = 64;

/** `same`: nothing new; `grown`: resume if the printed bytes still match; `reset`: read from 0 */
export function resumeMode(
  prev: FileProgress | undefined,
  info: FileInfo,
): "same" | "grown" | "reset" {
  if (!prev || prev.dev !== info.dev || prev.ino !== info.ino || info.size < prev.size) {
    return "reset";
  }
  if (info.size === prev.size) return info.mtimeMs === prev.mtimeMs ? "same" : "reset";
  return "grown";
}

/** The bytes before `offset` and the file's first ones, read through one handle */
export async function filePrints(
  path: string,
  offset: number,
): Promise<{ head: string; tail: string }> {
  const len = Math.min(PRINT_BYTES, offset);
  if (len <= 0) return { head: "", tail: "" };
  const file = await open(path, "r");
  try {
    const read = async (start: number) => {
      const buf = Buffer.allocUnsafe(len);
      const { bytesRead } = await file.read(buf, 0, len, start);
      return buf.subarray(0, bytesRead).toString("hex");
    };
    const [head, tail] = await Promise.all([read(0), read(offset - len)]);
    return { head, tail };
  } finally {
    await file.close();
  }
}

// Heuristic, not a guarantee: a grown file that also had middle bytes rewritten in place,
// past both 64-byte prints, resumes at the offset. CLI logs are append-only.
export async function stillAppendOnly(path: string, prev: FileProgress): Promise<boolean> {
  const now = await filePrints(path, prev.offset);
  return now.head === prev.head && now.tail === prev.tail;
}

export interface LineCursor {
  offset: number;
  lines: number;
  chars: number;
}

export const START: LineCursor = { offset: 0, lines: 0, chars: 0 };

/**
 * Streams lines from `from.offset`; `onLine` gets the 1-based line number and the line's
 * UTF-16 index in the whole file. Returns the cursor after the last complete line.
 */
export async function readLinesFrom(
  path: string,
  from: LineCursor,
  onLine: (line: string, lineNo: number, charIndex: number) => void,
): Promise<LineCursor> {
  const cursor = { ...from };
  let pending: Buffer[] = [];
  const emit = (buf: Buffer, complete: boolean) => {
    const text = buf.toString("utf-8");
    onLine(text.endsWith("\r") ? text.slice(0, -1) : text, cursor.lines + 1, cursor.chars);
    if (!complete) return;
    cursor.offset += buf.length + 1;
    cursor.lines++;
    cursor.chars += text.length + 1;
  };
  for await (const chunk of createReadStream(path, { start: from.offset })) {
    const data = chunk as Buffer;
    let start = 0;
    for (let nl = data.indexOf(10, start); nl !== -1; nl = data.indexOf(10, start)) {
      const piece = data.subarray(start, nl);
      emit(pending.length > 0 ? Buffer.concat([...pending, piece]) : piece, true);
      pending = [];
      start = nl + 1;
    }
    if (start < data.length) pending.push(data.subarray(start));
  }
  if (pending.length > 0) emit(Buffer.concat(pending), false);
  return cursor;
}
