import { mkdirSync, writeFileSync } from "node:fs";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { logger } from "../lib/logger";
import { trackTask } from "../lib/main-stalls";
import { renameSyncWithRetry } from "../lib/rename-retry";
import type { HeadlessEmulator } from "./headless-emulator";
import {
  SCROLLBACK_MAX_THROTTLE_MS,
  SCROLLBACK_THROTTLE_MS,
  type Session,
} from "./pty-session-types";

/** Emulator revision last written to disk: serialize is 25-40ms per 5000 lines, skip it when nothing changed */
const flushedRevision = new WeakMap<HeadlessEmulator, number>();

/** Characters of the last snapshot: what the next one will cost to serialize and write */
const lastSize = new WeakMap<Session, number>();
/** What one busy session may write per second, on average: a long history is saved less often */
const CHARS_PER_SECOND = 10_000;

/** Time until the next save. The sidecar's ring keeps recent output through an app crash; without
 *  it this file is the only copy, so it stays at 5 s */
export function scrollbackDelay(session: Session): number {
  if (session.mode !== "sidecar") return SCROLLBACK_THROTTLE_MS;
  const ms = ((lastSize.get(session) ?? 0) / CHARS_PER_SECOND) * 1000;
  return Math.min(Math.max(ms, SCROLLBACK_THROTTLE_MS), SCROLLBACK_MAX_THROTTLE_MS);
}

/** The snapshot to write, or null when the disk copy is already current */
function dirtySnapshot(
  session: Session,
): { path: string; emulator: HeadlessEmulator; snapshot: string; revision: number } | null {
  const path = session.scrollbackPath;
  if (!path) return null;
  const { emulator } = session;
  const revision = emulator.revision;
  if (flushedRevision.get(emulator) === revision) return null;
  const snapshot = emulator.snapshot();
  lastSize.set(session, snapshot?.length ?? 0);
  return snapshot ? { path, emulator, snapshot, revision } : null;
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
  const session = next.value;
  void trackTask("scrollback save", () => flushScrollbackAsync(session));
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
  }, scrollbackDelay(session));
}

/** Clear Terminal: the cleared history must not wait on disk for a long history's delay */
export function rescheduleScrollbackFlush(session: Session): void {
  lastSize.delete(session);
  if (session.flushTimer) clearTimeout(session.flushTimer);
  session.flushTimer = null;
  scheduleScrollbackFlush(session);
}

/** Quitting drops the timers, and a restart of the computer the sidecar's ring: save what waits */
export function flushPendingScrollback(sessions: Iterable<Session>): void {
  for (const session of sessions) {
    if (!session.flushTimer && !due.has(session)) continue;
    if (session.flushTimer) clearTimeout(session.flushTimer);
    session.flushTimer = null;
    due.delete(session);
    flushScrollbackSync(session);
  }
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
    // while this write was in flight must never be overwritten by this older snapshot. Nor may one
    // from before a Retry, which rebuilt the model
    if (session.emulator !== dirty.emulator) return;
    if ((flushedRevision.get(dirty.emulator) ?? -1) >= dirty.revision) return;
    renameSyncWithRetry(tmp, dirty.path);
    renamed = true;
    flushedRevision.set(dirty.emulator, dirty.revision);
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
    flushedRevision.set(dirty.emulator, dirty.revision);
  } catch (err) {
    logger.error(`[PtyHost] Sync scrollback write failed for ${session.id}:`, err);
  }
}
