import type { SessionProcesses } from "@exegol/shared";
import { describe, expect, it } from "vitest";
import {
  type CpuEpisodes,
  cpuAlerts,
  cpuLoads,
  cpuSample,
  dropUnalerted,
  measureCpu,
  sessionsOf,
  toReport,
} from "./cpu-watch";

const MIN = 60_000;
const LIMIT = 500;

/** One load, a reading per minute: the minutes that alerted and the ones that ended */
function run(perMinute: number[]) {
  const episodes: CpuEpisodes = new Map();
  const started: number[] = [];
  const ended: number[] = [];
  perMinute.forEach((cpu, i) => {
    const r = cpuAlerts([{ key: "a", cpu }], LIMIT, episodes, i * MIN, (i + 1) * MIN);
    if (r.started.length > 0) started.push(i + 1);
    if (r.ended.length > 0) ended.push(i + 1);
  });
  return { started, ended };
}

describe("measureCpu", () => {
  const row = (pid: number, cpuSec: number, cpu?: number) => ({
    pid,
    ppid: 1,
    args: "x",
    cpuSec,
    cpu,
  });

  it("averages over the interval instead of taking ps's figure", () => {
    const prev = cpuSample([row(1, 100), row(2, 50), row(3, 900)], 0);
    // 1: a full core. 2: idle now, whatever ps says. 3: the pid was reused. 4 and 5: new
    const rows = [
      row(1, 160, 5),
      row(2, 50, 300),
      row(3, 2, 80),
      row(4, 6, 90),
      { ...row(5, 6), ageSec: 12 },
    ];
    expect(measureCpu(rows, MIN, prev).map((r) => r.cpu)).toEqual([100, 0, 80, 90, 50]);
  });
});

describe("cpuAlerts", () => {
  it("alerts once five whole minutes passed in a row, and not for spikes", () => {
    expect(run([800, 0, 800, 800, 800, 800, 800, 100, 800]).started).toEqual([]);
    expect(run([600, 600, 600, 600, 600, 600, 600]).started).toEqual([6]);
  });

  it("alerts again only after the load went well under the limit", () => {
    const held = [600, 600, 600, 600, 600, 600];
    expect(run([...held, 400, ...held])).toEqual({ started: [6], ended: [] });
    expect(run([...held, 100, ...held])).toEqual({ started: [6, 13], ended: [7] });
  });

  it("counts the time a failed reading left out, and forgets a session that ended", () => {
    const episodes: CpuEpisodes = new Map();
    const load = [{ key: "a", cpu: 600 }];
    cpuAlerts(load, LIMIT, episodes, 0, MIN);
    expect(cpuAlerts(load, LIMIT, episodes, MIN, 6 * MIN).started).toEqual(load);
    const { ended } = cpuAlerts([], LIMIT, episodes, 6 * MIN, 7 * MIN);
    expect(ended).toEqual([{ key: "a", cpu: 600, ms: 6 * MIN }]);
    expect(episodes.size).toBe(0);
  });
});

describe("toReport", () => {
  const session = (agentId: string, cpu: number) =>
    ({ agentId, projectId: "p", cpu }) as SessionProcesses;
  /** The keys reported after each run of six minutes at these loads */
  const reports = (...steps: SessionProcesses[][]) => {
    const episodes: CpuEpisodes = new Map();
    let at = 0;
    return steps.map((sessions) => {
      const keys: string[] = [];
      for (let i = 0; i < 6; i++, at += MIN) {
        const { started } = cpuAlerts(cpuLoads(sessions), LIMIT, episodes, at, at + MIN);
        keys.push(...toReport(started, sessions, episodes).map((l) => l.key));
      }
      return keys;
    });
  };

  it("names the project whose sessions pass the limit only together, and not one of them later", () => {
    const together = [session("a", 250), session("b", 300), session("c", 0)];
    expect(reports(together, [session("a", 100), session("b", 700)])).toEqual([["project:p"], []]);
    expect(sessionsOf("project:p", together).map((s) => s.agentId)).toEqual(["b", "a"]);
  });

  it("names the session alone, and a second one that joins it", () => {
    const one = [session("a", 700), session("b", 100)];
    expect(reports(one, [session("a", 700), session("b", 600)])).toEqual([["a"], ["b"]]);
  });
});

describe("dropUnalerted", () => {
  it("starts the count again after a sleep and keeps the alert given", () => {
    const episodes: CpuEpisodes = new Map();
    const a = { key: "a", cpu: 600 };
    cpuAlerts([a], LIMIT, episodes, 0, MIN);
    cpuAlerts([a, { key: "b", cpu: 600 }], LIMIT, episodes, MIN, 6 * MIN);
    dropUnalerted(episodes);
    expect([...episodes.keys()]).toEqual(["a"]);
  });
});
