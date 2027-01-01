import { write as fsWrite } from "node:fs";

const MIN_BACKOFF_MS = 2;
const MAX_BACKOFF_MS = 50;

export interface PtyWriteTarget {
  /** The PTY's descriptor: written without blocking. Null (no such field) falls back to `write` */
  fd: number | null;
  write(data: string): void;
}

/** Input for one PTY, in order, with a backoff while the kernel's buffer is full (Superset's
 *  pattern). Any other error drops what is queued, and `onDropped` says so: a code and a size */
export function createPtyWriteQueue(
  target: () => PtyWriteTarget | null,
  onDropped: (code: string, bytes: number) => void,
  writeFd: typeof fsWrite = fsWrite,
): (data: Buffer) => void {
  const queue: Buffer[] = [];
  let flushing = false;
  let backoffMs = 0;

  const drop = (err: unknown) => {
    const bytes = queue.reduce((sum, b) => sum + b.length, 0);
    queue.length = 0;
    flushing = false;
    onDropped((err as NodeJS.ErrnoException).code ?? "unknown", bytes);
  };

  const flush = (): void => {
    const pty = target();
    const buf = queue[0];
    if (!buf) {
      flushing = false;
      return;
    }
    if (!pty) {
      drop({ code: "PTY_GONE" });
      return;
    }
    if (pty.fd !== null && pty.fd > 0) {
      writeFd(pty.fd, buf, 0, buf.length, null, (err, written) => {
        if (err?.code === "EAGAIN" || err?.code === "EWOULDBLOCK") {
          backoffMs = backoffMs === 0 ? MIN_BACKOFF_MS : Math.min(backoffMs * 2, MAX_BACKOFF_MS);
          setTimeout(flush, backoffMs);
          return;
        }
        if (err) {
          drop(err);
          return;
        }
        backoffMs = 0;
        if (written >= buf.length) queue.shift();
        else queue[0] = buf.subarray(written);
        next();
      });
      return;
    }
    // Blocks the event loop, but always works
    try {
      pty.write(buf.toString("utf-8"));
    } catch (err) {
      drop(err);
      return;
    }
    queue.shift();
    next();
  };

  const next = () => {
    if (queue.length > 0) setImmediate(flush);
    else flushing = false;
  };

  return (data) => {
    queue.push(data);
    if (flushing) return;
    flushing = true;
    flush();
  };
}
