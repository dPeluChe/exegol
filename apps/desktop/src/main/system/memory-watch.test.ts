import type { SessionProcesses } from "@exegol/shared";
import { describe, expect, it } from "vitest";
import {
  describeSession,
  GB_KB,
  memoryAlerts,
  PRESSURE_WARN_EVERY_MS,
  pressureLine,
} from "./memory-watch";

const session = (agentId: string, gb: number): SessionProcesses => ({
  agentId,
  alias: null,
  taskDescription: null,
  cliType: "claude-code",
  projectId: "p",
  projectName: "P",
  count: 3,
  rssKb: gb * GB_KB,
  cpu: null,
  groups: [{ kind: "other", name: "node", count: 2, rssKb: gb * GB_KB }],
});

describe("memoryAlerts", () => {
  const limit = 8 * GB_KB;

  it("alerts once per crossing, again only after doubling", () => {
    const alerted = new Map<string, number>();
    expect(memoryAlerts([session("a", 4)], limit, alerted)).toEqual([]);
    expect(memoryAlerts([session("a", 10)], limit, alerted).map(describeSession)).toEqual([
      "a claude-code: node 10.0 GB (3 procs)",
    ]);
    expect(memoryAlerts([session("a", 15)], limit, alerted)).toEqual([]);
    expect(memoryAlerts([session("a", 20)], limit, alerted)).toHaveLength(1);
  });

  it("re-arms only once well under the limit, and forgets ended sessions", () => {
    const alerted = new Map<string, number>();
    memoryAlerts([session("a", 10)], limit, alerted);
    memoryAlerts([session("a", 7)], limit, alerted);
    expect(memoryAlerts([session("a", 9)], limit, alerted)).toEqual([]);
    memoryAlerts([session("a", 5)], limit, alerted);
    expect(memoryAlerts([session("a", 9)], limit, alerted)).toHaveLength(1);
    memoryAlerts([], limit, alerted);
    expect(alerted.size).toBe(0);
  });
});

describe("pressureLine", () => {
  it("names the heaviest session under pressure, rate-limited", () => {
    const now = 10 * PRESSURE_WARN_EVERY_MS;
    expect(pressureLine(1, session("a", 14), 0, now)).toBeNull();
    expect(pressureLine(4, session("a", 14), 0, now)).toBe(
      "[MemoryWatch] system memory pressure critical, heaviest session a claude-code: node 14.0 GB (3 procs)",
    );
    expect(pressureLine(2, session("a", 14), now - 1000, now)).toBeNull();
  });
});
