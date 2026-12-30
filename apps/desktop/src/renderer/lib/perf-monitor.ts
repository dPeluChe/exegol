import type { PerfReport } from "@exegol/shared";
import { createElement, Profiler, type ProfilerOnRenderCallback, type ReactNode } from "react";

// T237: render cost by region, pushes, long frames and terminal bytes, summed per window and sent
// to main's log. Off by default; the switch is a per-viewer convenience, so localStorage holds it.
declare const __REACT_PROFILING__: boolean;

const KEY = "exegol.perfMonitor";
const WINDOW_MS = 30_000;

interface Region {
  commits: number;
  ms: number;
  maxMs: number;
}

let on = readFlag();
let started = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let observer: PerformanceObserver | null = null;
const regions = new Map<string, Region>();
const pushes = new Map<string, { count: number; applied: number; knows: boolean }>();
const frameBy = new Map<string, number>();
const frames = { long: 0, blockingMs: 0, worstMs: 0 };
const terminal = { deliveries: 0, chars: 0 };

function readFlag(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function perfMonitorOn(): boolean {
  return on;
}

export function setPerfMonitor(next: boolean): void {
  on = next;
  try {
    if (next) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // Not kept for the next launch; this one still follows the switch
  }
  if (next) startPerfMonitor();
  else stopPerfMonitor();
}

const recordRender: ProfilerOnRenderCallback = (id, _phase, actualDuration) => {
  if (!on) return;
  const r = regions.get(id) ?? { commits: 0, ms: 0, maxMs: 0 };
  r.commits++;
  r.ms += actualDuration;
  if (actualDuration > r.maxMs) r.maxMs = actualDuration;
  regions.set(id, r);
};

/** A measured part of the UI; ids are fixed labels such as "sidebar" or "pane:terminal" */
export function PerfRegion({ id, children }: { id: string; children: ReactNode }) {
  return createElement(Profiler, { id, onRender: recordRender }, children);
}

/** A push from main; `applied` says whether it changed the store, when the handler knows */
export function notePush(channel: string, applied?: boolean): void {
  if (!on) return;
  const p = pushes.get(channel) ?? { count: 0, applied: 0, knows: false };
  p.count++;
  if (applied !== undefined) {
    p.knows = true;
    if (applied) p.applied++;
  }
  pushes.set(channel, p);
}

/** One delivery of terminal output to a view; a pane and its mirror both count */
export function noteTerminalData(chars: number): void {
  if (!on) return;
  terminal.deliveries++;
  terminal.chars += chars;
}

interface FrameScript {
  invokerType?: string;
  duration: number;
}

function observeFrames(): void {
  if (observer || !PerformanceObserver.supportedEntryTypes?.includes("long-animation-frame")) {
    return;
  }
  observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const frame = entry as PerformanceEntry & {
        blockingDuration?: number;
        scripts?: FrameScript[];
      };
      frames.long++;
      frames.blockingMs += frame.blockingDuration ?? 0;
      if (entry.duration > frames.worstMs) frames.worstMs = entry.duration;
      for (const s of frame.scripts ?? []) {
        const label = s.invokerType ?? "other";
        frameBy.set(label, (frameBy.get(label) ?? 0) + s.duration);
      }
    }
  });
  observer.observe({ type: "long-animation-frame", buffered: false });
}

const round = (n: number) => Math.round(n * 10) / 10;

function takeReport(): PerfReport {
  const report: PerfReport = {
    windowMs: Math.round(performance.now() - started),
    profiling:
      import.meta.env.DEV || (typeof __REACT_PROFILING__ !== "undefined" && __REACT_PROFILING__),
    regions: [...regions]
      .map(([id, r]) => ({ id, commits: r.commits, ms: round(r.ms), maxMs: round(r.maxMs) }))
      .sort((a, b) => b.ms - a.ms),
    pushes: [...pushes]
      .map(([label, p]) => ({ label, count: p.count, ...(p.knows ? { applied: p.applied } : {}) }))
      .sort((a, b) => b.count - a.count),
    frames: {
      long: frames.long,
      blockingMs: Math.round(frames.blockingMs),
      worstMs: Math.round(frames.worstMs),
      by: [...frameBy]
        .map(([label, ms]) => ({ label, ms: Math.round(ms) }))
        .sort((a, b) => b.ms - a.ms),
    },
    terminal: { ...terminal },
  };
  regions.clear();
  pushes.clear();
  frameBy.clear();
  frames.long = frames.blockingMs = frames.worstMs = 0;
  terminal.deliveries = terminal.chars = 0;
  started = performance.now();
  return report;
}

/** Starts the 30 s reports when the switch is on; called once from the main window */
export function startPerfMonitor(): void {
  if (!on || timer) return;
  takeReport();
  window.api.perfReport("start");
  observeFrames();
  timer = setInterval(() => window.api.perfReport(takeReport()), WINDOW_MS);
}

function stopPerfMonitor(): void {
  if (timer) clearInterval(timer);
  timer = null;
  window.api.perfReport("stop");
  observer?.disconnect();
  observer = null;
}
