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
  terminal: { deliveries: 3400, chars: 1_300_000 },
};
const main = {
  loopP99Ms: 12,
  loopMaxMs: 40,
  sent: [{ label: "terminal:data", count: 3400 }],
  terminalChars: 1_300_000,
};

describe("perf report", () => {
  it("logs each part with its time and count", () => {
    const parsed = parsePerfReport(report);
    expect(parsed?.dropped).toBe(0);
    const line = formatPerfLine(1, parsed?.report ?? report, main);
    expect(line).toContain("render: pane:terminal 40x 120ms (max 9ms)");
    expect(line).toContain("pushes: agent:status 230 (40 changed), agent:activity 12");
    expect(line).toContain("frames: 3 long, blocking 210ms, worst 140ms (event-listener 150ms)");
    expect(line).toContain("terminal: 3400 deliveries, 1.3M chars");
    expect(line).toContain("main: loop p99 12ms max 40ms, sent terminal:data 3400");
  });

  it("says when the build cannot time regions", () => {
    expect(formatPerfLine(1, { ...report, profiling: false }, main)).toContain(
      "render: not measured",
    );
  });

  it("drops any label outside the known ones, and refuses a broken shape", () => {
    const leaky = {
      ...report,
      regions: [...report.regions, { id: "my-private-repo", commits: 1, ms: 1, maxMs: 1 }],
      pushes: [{ label: "ghp_abc123", count: 1 }],
    };
    const parsed = parsePerfReport(leaky);
    expect(parsed?.dropped).toBe(2);
    const line = formatPerfLine(1, parsed?.report ?? report, main, parsed?.dropped);
    expect(line).not.toContain("my-private-repo");
    expect(line).not.toContain("ghp_abc123");
    expect(line).toContain("2 unknown label(s) dropped");
    expect(parsePerfReport({ ...report, windowMs: -1 })).toBeNull();
  });
});
