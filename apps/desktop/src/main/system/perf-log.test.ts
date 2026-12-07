import { describe, expect, it } from "vitest";
import { formatPerfLine, parsePerfReport } from "./perf-log";

const report = {
  windowMs: 30_000,
  profiling: true,
  regions: [{ id: "pane:terminal", commits: 40, ms: 120.4, maxMs: 9.2 }],
  pushes: [
    { label: "agent:status", count: 230, applied: 40 },
    { label: "agent:activity", count: 12 },
  ],
  frames: { long: 3, blockingMs: 210, worstMs: 140, by: [{ label: "event-listener", ms: 150 }] },
  terminal: { writes: 3400, bytes: 1_300_000 },
};
const main = {
  loopP99Ms: 12,
  loopMaxMs: 40,
  sent: [{ label: "terminal:data", count: 3400 }],
  terminalBytes: 1_300_000,
};

describe("perf report", () => {
  it("logs each part with its time and count", () => {
    const parsed = parsePerfReport(report);
    expect(parsed).not.toBeNull();
    const line = formatPerfLine(1, parsed!, main);
    expect(line).toContain("render: pane:terminal 40x 120ms (max 9ms)");
    expect(line).toContain("pushes: agent:status 230 (40 changed), agent:activity 12");
    expect(line).toContain("frames: 3 long, blocking 210ms, worst 140ms (event-listener 150ms)");
    expect(line).toContain("terminal: 3400 writes, 1.2 MB");
    expect(line).toContain("main: loop p99 12ms max 40ms, sent terminal:data 3400");
  });

  it("says when the build cannot time regions", () => {
    const line = formatPerfLine(1, parsePerfReport({ ...report, profiling: false })!, main);
    expect(line).toContain("render: not measured");
  });

  it("refuses a label that is not a plain name", () => {
    const bad = {
      ...report,
      regions: [{ id: "/Users/x/secret file", commits: 1, ms: 1, maxMs: 1 }],
    };
    expect(parsePerfReport(bad)).toBeNull();
    expect(parsePerfReport({ ...report, windowMs: -1 })).toBeNull();
  });
});
