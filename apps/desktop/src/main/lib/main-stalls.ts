import { logger } from "./logger";

// T237: a block of the main thread names the tracked tasks that were active while it lasted.
// A block is one synchronous stretch, so it belongs to a task whose run overlaps it.

const TICK_MS = 50;
export const STALL_MS = 100;
/** Longer is a machine asleep or a debugger pause: the health watch already reports real ones */
const IGNORE_OVER_MS = 10_000;
const LOG_EVERY_MS = 10_000;
const ENDED_KEPT = 64;

interface Run {
  label: string;
  start: number;
  end?: number;
}

const active = new Set<Run>();
const ended: Run[] = [];
let timer: ReturnType<typeof setInterval> | null = null;
let lastLogAt = -Infinity;
let held = { count: 0, worstMs: 0 };

function finish(run: Run): void {
  run.end = performance.now();
  active.delete(run);
  ended.push(run);
  if (ended.length > ENDED_KEPT) ended.shift();
}

/** Runs `fn` as a named task, sync or async; labels are fixed names, never data */
export function trackTask<T>(label: string, fn: () => T): T {
  const run: Run = { label, start: performance.now() };
  active.add(run);
  let result: T;
  try {
    result = fn();
  } catch (err) {
    finish(run);
    throw err;
  }
  if (result instanceof Promise) {
    return result.finally(() => finish(run)) as T;
  }
  finish(run);
  return result;
}

/** Tasks whose run overlaps the block [from, to], most often named first */
export function blamed(runs: Iterable<Run>, from: number, to: number): string[] {
  const counts = new Map<string, number>();
  for (const r of runs) {
    if (r.start <= to && (r.end ?? to) >= from) counts.set(r.label, (counts.get(r.label) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([label, n]) => (n > 1 ? `${label} x${n}` : label));
}

export function stallLine(blockMs: number, tasks: string[], suppressed: typeof held): string {
  const during = tasks.length ? tasks.join(", ") : "no tracked task";
  const more =
    suppressed.count > 0
      ? ` (+${suppressed.count} more since the last line, worst ${Math.round(suppressed.worstMs)}ms)`
      : "";
  return `[Stall] main blocked ${Math.round(blockMs)}ms during: ${during}${more}`;
}

function tick(last: number): number {
  const now = performance.now();
  const blockMs = now - last - TICK_MS;
  if (blockMs < STALL_MS || blockMs > IGNORE_OVER_MS) return now;
  const tasks = blamed([...ended, ...active], now - blockMs, now);
  if (now - lastLogAt < LOG_EVERY_MS) {
    held.count++;
    held.worstMs = Math.max(held.worstMs, blockMs);
    return performance.now();
  }
  logger.warn(stallLine(blockMs, tasks, held));
  lastLogAt = now;
  held = { count: 0, worstMs: 0 };
  return performance.now();
}

export function startStallWatch(): void {
  if (timer) return;
  let last = performance.now();
  timer = setInterval(() => {
    last = tick(last);
  }, TICK_MS);
  timer.unref?.();
}
