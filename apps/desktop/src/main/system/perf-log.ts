import { type IntervalHistogram, monitorEventLoopDelay } from "node:perf_hooks";
import {
  PERF_FRAME_LABEL,
  PERF_PUSH_LABEL,
  PERF_REGION_LABEL,
  type PerfCount,
  type PerfRegionStat,
  type PerfReport,
} from "@exegol/shared";
import { logger } from "../lib/logger";

// T237: main's side of the render monitor. While a window monitors, broadcasts are counted by
// channel; each window gets its own deltas and event-loop histogram, so two never share a window.

const MAX_ITEMS = 40;
const MIN_GAP_MS = 20_000;

interface Sampler {
  sent: Map<string, number>;
  chars: number;
  loop: IntervalHistogram;
  lastAt: number;
}

const samplers = new Map<number, Sampler>();

export function noteBroadcast(channel: string, args: unknown[]): void {
  if (samplers.size === 0) return;
  const chars = channel === "terminal:data" && typeof args[1] === "string" ? args[1].length : 0;
  for (const s of samplers.values()) {
    s.sent.set(channel, (s.sent.get(channel) ?? 0) + 1);
    s.chars += chars;
  }
}

const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

/** Known labels only; an unknown one is dropped and counted, never logged */
function list<T>(
  v: unknown,
  item: (o: Record<string, unknown>) => T | null,
  dropped: { n: number },
): T[] | null {
  if (!Array.isArray(v)) return null;
  const out: T[] = [];
  for (const o of v.slice(0, MAX_ITEMS)) {
    const parsed = o && typeof o === "object" ? item(o as Record<string, unknown>) : null;
    if (parsed) out.push(parsed);
    else dropped.n++;
  }
  return out;
}

const label = (v: unknown, allowed: RegExp): string | null =>
  typeof v === "string" && allowed.test(v) ? v : null;

export function parsePerfReport(input: unknown): { report: PerfReport; dropped: number } | null {
  if (!input || typeof input !== "object") return null;
  const r = input as Record<string, unknown>;
  const f = (r.frames ?? {}) as Record<string, unknown>;
  const t = (r.terminal ?? {}) as Record<string, unknown>;
  const dropped = { n: 0 };
  const regions = list(
    r.regions,
    (o): PerfRegionStat | null => {
      const id = label(o.id, PERF_REGION_LABEL);
      const commits = num(o.commits);
      const ms = num(o.ms);
      const maxMs = num(o.maxMs);
      return id && commits !== null && ms !== null && maxMs !== null
        ? { id, commits, ms, maxMs }
        : null;
    },
    dropped,
  );
  const pushes = list(
    r.pushes,
    (o): PerfCount | null => {
      const l = label(o.label, PERF_PUSH_LABEL);
      const c = num(o.count);
      const applied = o.applied === undefined ? undefined : num(o.applied);
      if (!l || c === null || applied === null) return null;
      return applied === undefined ? { label: l, count: c } : { label: l, count: c, applied };
    },
    dropped,
  );
  const by = list(
    f.by,
    (o) => {
      const l = label(o.label, PERF_FRAME_LABEL);
      const ms = num(o.ms);
      return l && ms !== null ? { label: l, ms } : null;
    },
    dropped,
  );
  const windowMs = num(r.windowMs);
  const long = num(f.long);
  const blockingMs = num(f.blockingMs);
  const worstMs = num(f.worstMs);
  const deliveries = num(t.deliveries);
  const chars = num(t.chars);
  if (windowMs === null || !regions || !pushes || !by || long === null || blockingMs === null)
    return null;
  if (worstMs === null || deliveries === null || chars === null) return null;
  return {
    report: {
      windowMs,
      profiling: r.profiling === true,
      regions,
      pushes,
      frames: { long, blockingMs, worstMs, by },
      terminal: { deliveries, chars },
    },
    dropped: dropped.n,
  };
}

export interface MainPerf {
  loopP99Ms: number;
  loopMaxMs: number;
  sent: PerfCount[];
  terminalChars: number;
}

const k = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : `${Math.round(n / 1000)}k`;
const ms = (n: number) => `${Math.round(n)}ms`;

/** One line per window and 30 s: render by region, pushes, long frames, terminal, main */
export function formatPerfLine(
  windowId: number,
  r: PerfReport,
  main: MainPerf,
  dropped = 0,
): string {
  const render = !r.profiling
    ? "not measured (build without React profiling)"
    : r.regions.length === 0
      ? "none"
      : r.regions
          .slice(0, 12)
          .map((g) => `${g.id} ${g.commits}x ${ms(g.ms)} (max ${ms(g.maxMs)})`)
          .join(", ");
  const pushes =
    r.pushes
      .slice(0, 8)
      .map(
        (p) => `${p.label} ${p.count}${p.applied === undefined ? "" : ` (${p.applied} changed)`}`,
      )
      .join(", ") || "none";
  const by = r.frames.by
    .slice(0, 4)
    .map((b) => `${b.label} ${ms(b.ms)}`)
    .join(", ");
  const frames = `${r.frames.long} long, blocking ${ms(r.frames.blockingMs)}, worst ${ms(r.frames.worstMs)}${by ? ` (${by})` : ""}`;
  const sentTop = main.sent
    .slice(0, 8)
    .map((s) => `${s.label} ${s.count}`)
    .join(", ");
  return [
    `[Perf] w${windowId} ${Math.round(r.windowMs / 1000)}s`,
    `render: ${render}`,
    `pushes: ${pushes}`,
    `frames: ${frames}`,
    `terminal: ${r.terminal.deliveries} deliveries, ${k(r.terminal.chars)} chars`,
    `main: loop p99 ${ms(main.loopP99Ms)} max ${ms(main.loopMaxMs)}, sent ${sentTop || "none"}, terminal ${k(main.terminalChars)} chars`,
    ...(dropped > 0 ? [`${dropped} unknown label(s) dropped`] : []),
  ].join(" | ");
}

function startSampler(windowId: number): void {
  samplers.get(windowId)?.loop.disable();
  const loop = monitorEventLoopDelay({ resolution: 20 });
  loop.enable();
  samplers.set(windowId, { sent: new Map(), chars: 0, loop, lastAt: Date.now() });
}

function stopSampler(windowId: number): void {
  samplers.get(windowId)?.loop.disable();
  samplers.delete(windowId);
}

function takeMain(s: Sampler): MainPerf {
  const main: MainPerf = {
    loopP99Ms: s.loop.count ? s.loop.percentile(99) / 1e6 : 0,
    loopMaxMs: s.loop.count ? s.loop.max / 1e6 : 0,
    sent: [...s.sent].map(([l, c]) => ({ label: l, count: c })).sort((a, b) => b.count - a.count),
    terminalChars: s.chars,
  };
  s.loop.reset();
  s.sent.clear();
  s.chars = 0;
  s.lastAt = Date.now();
  return main;
}

/** "start" opens this window's main sampler, "stop" or a closed window ends it, a report logs */
export function onPerfMessage(windowId: number, input: unknown): void {
  if (input === "start" || input === "stop") {
    if (input === "start") startSampler(windowId);
    else stopSampler(windowId);
    return;
  }
  const sampler = samplers.get(windowId);
  if (!sampler || Date.now() - sampler.lastAt < MIN_GAP_MS) return;
  const parsed = parsePerfReport(input);
  if (!parsed) {
    logger.warn(`[Perf] w${windowId} report refused: not the expected shape`);
    return;
  }
  logger.info(formatPerfLine(windowId, parsed.report, takeMain(sampler), parsed.dropped));
}

export function forgetPerfWindow(windowId: number): void {
  stopSampler(windowId);
}
