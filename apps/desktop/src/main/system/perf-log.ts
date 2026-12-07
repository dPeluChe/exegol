import { type IntervalHistogram, monitorEventLoopDelay } from "node:perf_hooks";
import type { PerfCount, PerfRegionStat, PerfReport } from "@exegol/shared";
import { logger } from "../lib/logger";

// T237: main's side of the render monitor. Counts every broadcast by channel (cheap, always on)
// and logs them with the window's 30 s summary, so a log shows where the time went by part.

const LABEL = /^[\w:.-]{1,48}$/;
const MAX_ITEMS = 40;

const sent = new Map<string, number>();
let terminalBytes = 0;
let loop: IntervalHistogram | null = null;

export function noteBroadcast(channel: string, args: unknown[]): void {
  sent.set(channel, (sent.get(channel) ?? 0) + 1);
  if (channel === "terminal:data" && typeof args[1] === "string") terminalBytes += args[1].length;
}

const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

function list<T>(v: unknown, item: (o: Record<string, unknown>) => T | null): T[] | null {
  if (!Array.isArray(v)) return null;
  const out: T[] = [];
  for (const o of v.slice(0, MAX_ITEMS)) {
    const parsed = o && typeof o === "object" ? item(o as Record<string, unknown>) : null;
    if (!parsed) return null;
    out.push(parsed);
  }
  return out;
}

const label = (v: unknown): string | null => (typeof v === "string" && LABEL.test(v) ? v : null);

function region(o: Record<string, unknown>): PerfRegionStat | null {
  const id = label(o.id);
  const commits = num(o.commits);
  const ms = num(o.ms);
  const maxMs = num(o.maxMs);
  return id && commits !== null && ms !== null && maxMs !== null
    ? { id, commits, ms, maxMs }
    : null;
}

function count(o: Record<string, unknown>): PerfCount | null {
  const l = label(o.label);
  const c = num(o.count);
  if (!l || c === null) return null;
  const applied = o.applied === undefined ? undefined : num(o.applied);
  if (applied === null) return null;
  return applied === undefined ? { label: l, count: c } : { label: l, count: c, applied };
}

/** Only labels from a fixed shape and numbers get through: the line goes to a public bug report */
export function parsePerfReport(input: unknown): PerfReport | null {
  if (!input || typeof input !== "object") return null;
  const r = input as Record<string, unknown>;
  const f = (r.frames ?? {}) as Record<string, unknown>;
  const t = (r.terminal ?? {}) as Record<string, unknown>;
  const windowMs = num(r.windowMs);
  const regions = list(r.regions, region);
  const pushes = list(r.pushes, count);
  const by = list(f.by, (o) => {
    const l = label(o.label);
    const ms = num(o.ms);
    return l && ms !== null ? { label: l, ms } : null;
  });
  const long = num(f.long);
  const blockingMs = num(f.blockingMs);
  const worstMs = num(f.worstMs);
  const writes = num(t.writes);
  const bytes = num(t.bytes);
  if (windowMs === null || !regions || !pushes || !by || long === null || blockingMs === null)
    return null;
  if (worstMs === null || writes === null || bytes === null) return null;
  return {
    windowMs,
    profiling: r.profiling === true,
    regions,
    pushes,
    frames: { long, blockingMs, worstMs, by },
    terminal: { writes, bytes },
  };
}

export interface MainPerf {
  loopP99Ms: number;
  loopMaxMs: number;
  sent: PerfCount[];
  terminalBytes: number;
}

const kb = (b: number) =>
  b >= 1_048_576 ? `${(b / 1_048_576).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`;
const ms = (n: number) => `${Math.round(n)}ms`;

/** One line per window and 30 s: render by region, pushes, long frames, terminal, main */
export function formatPerfLine(windowId: number, r: PerfReport, main: MainPerf): string {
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
    `terminal: ${r.terminal.writes} writes, ${kb(r.terminal.bytes)}`,
    `main: loop p99 ${ms(main.loopP99Ms)} max ${ms(main.loopMaxMs)}, sent ${sentTop || "none"}, terminal ${kb(main.terminalBytes)}`,
  ].join(" | ");
}

function takeMain(): MainPerf {
  if (!loop) {
    loop = monitorEventLoopDelay({ resolution: 20 });
    loop.enable();
  }
  const main: MainPerf = {
    loopP99Ms: loop.count ? loop.percentile(99) / 1e6 : 0,
    loopMaxMs: loop.count ? loop.max / 1e6 : 0,
    sent: [...sent].map(([l, c]) => ({ label: l, count: c })).sort((a, b) => b.count - a.count),
    terminalBytes,
  };
  loop.reset();
  sent.clear();
  terminalBytes = 0;
  return main;
}

export function logPerfReport(windowId: number, input: unknown): void {
  const report = parsePerfReport(input);
  if (!report) {
    logger.warn(`[Perf] w${windowId} report refused: not the expected shape`);
    return;
  }
  logger.info(formatPerfLine(windowId, report, takeMain()));
}
