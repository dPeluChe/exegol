// Ring buffer eviction policy for the PTY sidecar (T143).
// Global cap on pre-allocated ring buffer memory across all sessions. When
// over budget, the least-recently-active idle sessions get their buffer
// content flushed to disk and freed; content is transparently reloaded on
// their next write. Keeps a demo with many idle agents from ballooning
// memory (8MB × N sessions, pre-allocated eagerly by RingBuffer).

import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  EXEGOL_DIR,
  GLOBAL_RING_BUFFER_CAP_BYTES,
  RING_BUFFER_EVICTION_IDLE_MS,
  type SessionMemoryInfo,
} from "./pty-sidecar-protocol";
import type { RingBuffer } from "./ring-buffer";

interface EvictableSession {
  id: string;
  ringBuffer: RingBuffer;
  pendingBytes: number;
  lastActivityAt: number;
  evictedPath: string | null;
}

const RING_EVICT_DIR = join(EXEGOL_DIR, "ring-evicted");

function evictedPathFor(id: string): string {
  return join(RING_EVICT_DIR, `${id}.bin`);
}

/** Synchronously reload an evicted session's buffer before it's written to or read. */
export function reloadIfEvicted(s: EvictableSession): void {
  if (!s.evictedPath) return;
  // release() dropped the backing allocation — regrow before writing, or the
  // reloaded snapshot (and every subsequent PTY byte) is silently discarded.
  s.ringBuffer.ensureCapacity();
  try {
    const data = readFileSync(s.evictedPath);
    s.ringBuffer.write(data);
  } catch {
    // File missing/unreadable — buffer just starts empty again, non-fatal.
  } finally {
    try {
      unlinkSync(s.evictedPath);
    } catch {
      /* already gone */
    }
    s.evictedPath = null;
  }
}

/** A session leaving the sidecar takes its evicted ring with it */
export function dropEvicted(s: EvictableSession): void {
  if (!s.evictedPath) return;
  try {
    unlinkSync(s.evictedPath);
  } catch {
    /* already gone */
  }
  s.evictedPath = null;
}

/** At start no session is ours yet: every ring file was left by a sidecar that ended */
export function sweepEvictedFiles(dir = RING_EVICT_DIR): number {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of names) {
    if (!name.endsWith(".bin")) continue;
    try {
      unlinkSync(join(dir, name));
      removed++;
    } catch {
      /* in use or gone: the next start tries again */
    }
  }
  return removed;
}

/** Clear Terminal: forget the history, in memory or on disk, keeping the screen mode. */
export function clearHistory(s: EvictableSession): void {
  if (s.evictedPath) {
    try {
      // Empty, not deleted: the buffer stays released and reloads as nothing
      writeFileSync(s.evictedPath, "");
    } catch {
      /* disk error: the old history stays, as before this clear */
    }
  }
  s.ringBuffer.clear();
}

function evictToDisk(s: EvictableSession): void {
  if (s.evictedPath) return; // already evicted
  try {
    mkdirSync(RING_EVICT_DIR, { recursive: true });
    // rawSnapshot: the alt-screen prefix is presentation. Persisting it would
    // store a forged escape as real content and re-prefix it on reload.
    writeFileSync(evictedPathFor(s.id), s.ringBuffer.rawSnapshot());
    // release(), not clear(): clear only resets pointers and keeps the 8MB
    // allocation resident — eviction would free zero actual memory.
    s.ringBuffer.release();
    s.evictedPath = evictedPathFor(s.id);
  } catch {
    // Disk write failed — leave the buffer resident, try again next sweep.
  }
}

/** Active rings are trimmed no lower than this under memory pressure */
export const ACTIVE_RING_FLOOR_BYTES = 2 * 1024 * 1024;

export interface RingTrim {
  id: string;
  before: number;
  after: number;
}

/** Pure: the largest rings to shrink to the floor until the total fits; a busy agent keeps a tail */
export function planTrims<T>(
  items: T[],
  capacityOf: (item: T) => number,
  total: number,
  cap: number,
  floor = ACTIVE_RING_FLOOR_BYTES,
): Array<{ item: T; before: number; after: number }> {
  const trims: Array<{ item: T; before: number; after: number }> = [];
  let over = total - cap;
  const largest = items
    .filter((i) => capacityOf(i) > floor)
    .sort((a, b) => capacityOf(b) - capacityOf(a));
  for (const item of largest) {
    if (over <= 0) break;
    const before = capacityOf(item);
    trims.push({ item, before, after: floor });
    over -= before - floor;
  }
  return trims;
}

/** Evicts LRU-idle rings to disk while over the global cap; if busy rings alone still pass it
 *  (33 agents = 264 MiB), the largest shrink to the floor */
export function evictIfOverCap(sessions: Iterable<EvictableSession>): RingTrim[] {
  const all = Array.from(sessions);
  let total = 0;
  for (const s of all) {
    if (!s.evictedPath) total += s.ringBuffer.capacity;
  }
  if (total <= GLOBAL_RING_BUFFER_CAP_BYTES) return [];

  const now = Date.now();
  const idleCandidates = all
    .filter((s) => !s.evictedPath && now - s.lastActivityAt >= RING_BUFFER_EVICTION_IDLE_MS)
    .sort((a, b) => a.lastActivityAt - b.lastActivityAt); // oldest activity first (LRU)

  for (const s of idleCandidates) {
    if (total <= GLOBAL_RING_BUFFER_CAP_BYTES) break;
    const freed = s.ringBuffer.capacity;
    evictToDisk(s);
    if (s.evictedPath) total -= freed;
  }
  if (total <= GLOBAL_RING_BUFFER_CAP_BYTES) return [];

  const resident = all.filter((s) => !s.evictedPath);
  return planTrims(resident, (s) => s.ringBuffer.capacity, total, GLOBAL_RING_BUFFER_CAP_BYTES).map(
    ({ item, before, after }) => {
      item.ringBuffer.shrinkTo(after);
      return { id: item.id, before, after };
    },
  );
}

/** Per-session memory report for the `session.memory` RPC (Monitor > Resources). */
export function computeMemoryInfo(sessions: Iterable<EvictableSession>): {
  sessions: SessionMemoryInfo[];
  totalCapacityBytes: number;
} {
  const memInfo: SessionMemoryInfo[] = Array.from(sessions).map((s) => ({
    id: s.id,
    capacityBytes: s.evictedPath ? 0 : s.ringBuffer.capacity,
    pendingBytes: s.pendingBytes,
    evicted: s.evictedPath !== null,
  }));
  const totalCapacityBytes = memInfo.reduce((sum, m) => sum + m.capacityBytes, 0);
  return { sessions: memInfo, totalCapacityBytes };
}
