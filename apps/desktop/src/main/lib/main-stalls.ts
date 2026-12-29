import { powerMonitor } from "electron";
import { logger } from "./logger";

// T237: when main stops answering, say which tracked code ran meanwhile (measured: the synchronous
// stretch of each `trackTask` call) apart from the async tasks only waiting then (candidates).

const TICK_MS = 50;
/** No window focused: 1 s ticks (laptop wakeups); tracked stretches over 100 ms still log */
const IDLE_TICK_MS = 1_000;
export const STALL_MS = 100;
/** Longer is a machine asleep or a debugger pause: the health watch already reports real ones */
const IGNORE_OVER_MS = 10_000;
const LOG_EVERY_MS = 10_000;
const KEPT = 64;
/** Wall clock ahead of the monotonic one by more than this: the machine slept in between */
const CLOCK_SKEW_MS = 1_000;

export interface Run {
  label: string;
  start: number;
  /** When `fn` returned: the end of its synchronous stretch */
  syncEnd?: number;
}

const waiting = new Set<Run>();
const recent: Run[] = [];
let next = 0;
/** The longest tracked stretch of 100 ms since the last tick, kept apart: the ring may rotate it out */
let longest: Run | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let tickMs = TICK_MS;
let lastLogAt = -Infinity;
let listening = false;
let held = { count: 0, worstMs: 0 };

const spanOf = (r: Run) => (r.syncEnd ?? r.start) - r.start;

function keep(run: Run): void {
  recent[next] = run;
  next = (next + 1) % KEPT;
}

/** Runs `fn` as a named task, sync or async; labels are fixed names, never data */
export function trackTask<T>(label: string, fn: () => T): T {
  const run: Run = { label, start: performance.now() };
  let result: T;
  try {
    result = fn();
  } finally {
    run.syncEnd = performance.now();
    const ms = run.syncEnd - run.start;
    if (ms >= STALL_MS && (!longest || ms > spanOf(longest))) longest = run;
    keep(run);
  }
  if (result instanceof Promise) {
    waiting.add(run);
    return result.finally(() => waiting.delete(run)) as T;
  }
  return result;
}

export interface Blame {
  ran: { label: string; ms: number }[];
  waiting: string[];
}

/** Code whose synchronous stretch overlaps [from, to], longest first; async tasks waiting across it */
export function blame(
  runs: Iterable<Run>,
  pending: Iterable<Run>,
  from: number,
  to: number,
): Blame {
  const ran = new Map<string, number>();
  for (const r of runs) {
    if (r.syncEnd === undefined || r.start > to || r.syncEnd < from) continue;
    ran.set(r.label, (ran.get(r.label) ?? 0) + (r.syncEnd - r.start));
  }
  const wait = new Set<string>();
  for (const r of pending) if (r.syncEnd !== undefined && r.syncEnd < from) wait.add(r.label);
  return {
    ran: [...ran]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([label, ms]) => ({ label, ms })),
    waiting: [...wait].slice(0, 6),
  };
}

export function stallLine(blockMs: number, b: Blame, suppressed: typeof held): string {
  const more =
    suppressed.count > 0
      ? ` (+${suppressed.count} more since the last line, worst ${Math.round(suppressed.worstMs)}ms)`
      : "";
  return [
    `[Stall] main blocked ${Math.round(blockMs)}ms${more}`,
    `ran: ${b.ran.map((r) => `${r.label} ${Math.round(r.ms)}ms`).join(", ") || "no tracked code"}`,
    ...(b.waiting.length ? [`waiting: ${b.waiting.join(", ")}`] : []),
  ].join(" | ");
}

export interface Clocks {
  wall: number;
  mono: number;
}

/**
 * Whether the machine slept between two ticks. Two independent signals, because each fails
 * somewhere: the wall clock gaining on the monotonic one (macOS and Linux monotonic clocks stop
 * in sleep, Windows' does not; and no event can arrive late), and a `powerMonitor` suspend or
 * resume stamped (monotonic) inside the stretch (covers Windows; an event delivered after the
 * process woke is still stamped at delivery, so a late one is caught by the next tick or the clocks).
 */
export function spansSuspend(
  prev: Clocks,
  now: Clocks,
  powerMarks: readonly number[],
  skewMs = CLOCK_SKEW_MS,
): boolean {
  if (now.wall - prev.wall - (now.mono - prev.mono) > skewMs) return true;
  return powerMarks.some((t) => t >= prev.mono && t <= now.mono);
}

/** Monotonic stamps of powerMonitor suspend/resume events not yet past a tick */
let powerMarks: number[] = [];
const markPower = () => {
  powerMarks.push(performance.now());
};

/** The tick came late, or a tracked stretch ran long between two ticks */
function tick(last: number, lastWall: number): void {
  const now = performance.now();
  const slept = spansSuspend(
    { wall: lastWall, mono: last },
    { wall: Date.now(), mono: now },
    powerMarks,
  );
  powerMarks = [];
  if (slept) {
    longest = null;
    return;
  }
  const lateMs = now - last - tickMs;
  const long = longest;
  longest = null;
  if (lateMs > IGNORE_OVER_MS || (lateMs < STALL_MS && !long)) return;
  const from = lateMs >= STALL_MS ? now - lateMs : last;
  if (now - lastLogAt < LOG_EVERY_MS) {
    held.count++;
    held.worstMs = Math.max(held.worstMs, lateMs, long ? spanOf(long) : 0);
    return;
  }
  const runs = long && !recent.includes(long) ? [...recent, long] : recent;
  const b = blame(runs, waiting, Math.min(from, long?.start ?? from), now);
  logger.warn(stallLine(Math.max(lateMs, b.ran[0]?.ms ?? 0), b, held));
  lastLogAt = now;
  held = { count: 0, worstMs: 0 };
}

export function startStallWatch(): void {
  if (timer) return;
  if (!listening) {
    powerMonitor.on("suspend", markPower);
    powerMonitor.on("resume", markPower);
    listening = true;
  }
  let last = performance.now();
  let lastWall = Date.now();
  timer = setInterval(() => {
    tick(last, lastWall);
    last = performance.now();
    lastWall = Date.now();
  }, tickMs);
  timer.unref?.();
}

function stopTimer(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

/** Stops the tick and the power listeners */
export function stopStallWatch(): void {
  stopTimer();
  if (listening) {
    powerMonitor.off("suspend", markPower);
    powerMonitor.off("resume", markPower);
    listening = false;
  }
  powerMarks = [];
}

/** Ticks every 50 ms while a window has the focus, else every second */
export function setStallWatchPace(focused: boolean): void {
  const next = focused ? TICK_MS : IDLE_TICK_MS;
  if (next === tickMs) return;
  tickMs = next;
  if (!timer) return;
  stopTimer();
  startStallWatch();
}
