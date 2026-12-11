import { mkdirSync, writeFileSync } from "node:fs";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { logger } from "../lib/logger";
import { renameSyncWithRetry } from "../lib/rename-retry";
import { SCROLLBACK_THROTTLE_MS, type Session } from "./pty-session-types";

/** Emulator revision last written to disk: serialize is 25-40ms per 5000 lines, skip it when nothing changed */
const flushedRevision = new WeakMap<Session, number>();

/** The snapshot to write, or null when the disk copy is already current */
function dirtySnapshot(
  session: Session,
): { path: string; snapshot: string; revision: number } | null {
  const path = session.scrollbackPath;
  if (!path) return null;
  const revision = session.emulator.revision;
  if (flushedRevision.get(session) === revision) return null;
  const snapshot = session.emulator.snapshot();
  return snapshot ? { path, snapshot, revision } : null;
}

/** Due flushes, one serialize per macrotask: sessions whose 5 s timers fire together (a broadcast,
 *  a reattach) no longer serialize back to back in one tick, blocking main for all of them */
const due = new Set<Session>();
let draining = false;
let tmpSeq = 0;

function drainOne(): void {
  const next = due.values().next();
  if (next.done) {
    draining = false;
    return;
  }
  due.delete(next.value);
  void flushScrollbackAsync(next.value);
  setImmediate(drainOne);
}

export function queueScrollbackFlush(session: Session): void {
  due.add(session);
  if (draining) return;
  draining = true;
  setImmediate(drainOne);
}

export function scheduleScrollbackFlush(session: Session): void {
  if (!session.scrollbackPath || session.flushTimer) return;
  session.flushTimer = setTimeout(() => {
    session.flushTimer = null;
    queueScrollbackFlush(session);
  }, SCROLLBACK_THROTTLE_MS);
}

async function flushScrollbackAsync(session: Session): Promise<void> {
  const dirty = dirtySnapshot(session);
  if (!dirty) return;
  const tmp = `${dirty.path}.${process.pid}.${++tmpSeq}.tmp`;
  let renamed = false;
  try {
    await mkdir(dirname(dirty.path), { recursive: true });
    await writeFile(tmp, dirty.snapshot, "utf-8");
    // Check and rename in one synchronous step: a newer save (the final one at exit) that landed
    // while this write was in flight must never be overwritten by this older snapshot
    if ((flushedRevision.get(session) ?? -1) >= dirty.revision) return;
    renameSyncWithRetry(tmp, dirty.path);
    renamed = true;
    flushedRevision.set(session, dirty.revision);
  } catch (err) {
    logger.error(`[PtyHost] Scrollback write failed for ${session.id}:`, err);
  } finally {
    if (!renamed) await unlink(tmp).catch(() => {});
  }
}

export function flushScrollbackSync(session: Session): void {
  const dirty = dirtySnapshot(session);
  if (!dirty) return;
  try {
    mkdirSync(dirname(dirty.path), { recursive: true });
    writeFileSync(dirty.path, dirty.snapshot, "utf-8");
    flushedRevision.set(session, dirty.revision);
  } catch (err) {
    logger.error(`[PtyHost] Sync scrollback write failed for ${session.id}:`, err);
  }
}
