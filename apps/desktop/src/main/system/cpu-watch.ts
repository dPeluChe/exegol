import type { SessionProcesses } from "@exegol/shared";
import type { LiveSessionProcess } from "../db/queries/agent-live";
import { safeProgramName } from "./memory-watch";
import type { ProcRow } from "./process-table";
import type { ProcIndex } from "./process-tree";
import { terminalKinds } from "./session-processes";

/** A build or a test run crosses the limit all day: only a load held this long is reported */
export const SUSTAINED_MS = 5 * 60_000;
/** After an alert, under this share of the limit counts as over: the next long load alerts */
const REARM_SHARE = 0.75;

export interface CpuSample {
  at: number;
  seconds: Map<number, number>;
}

export const cpuSample = (rows: ProcRow[], at: number): CpuSample => ({
  at,
  seconds: new Map(rows.flatMap((r) => (r.cpuSec === undefined ? [] : [[r.pid, r.cpuSec]]))),
});

/** `rows` with `cpu` as the average since `prev` (100 = one core), from the CPU time each process
 *  used. One that started since keeps ps's own figure, or without one (Windows) its average so far */
export function measureCpu(rows: ProcRow[], at: number, prev: CpuSample): ProcRow[] {
  const elapsed = (at - prev.at) / 1000;
  const share = (seconds: number, over: number) => (seconds / Math.max(over, 1)) * 100;
  return rows.map((r) => {
    if (r.cpuSec === undefined) return r;
    const before = prev.seconds.get(r.pid);
    // Less time than before: the pid belongs to another process now
    const known = before !== undefined && r.cpuSec >= before;
    const cpu = known
      ? share(r.cpuSec - before, elapsed)
      : (r.cpu ?? share(r.cpuSec, Math.min(r.ageSec ?? elapsed, elapsed)));
    return { ...r, cpu };
  });
}

export interface CpuLoad {
  key: string;
  cpu: number;
}
interface Episode {
  since: number;
  /** The first reading over the limit: the load may have started late in its interval */
  firstAt: number;
  peak: number;
  alerted: boolean;
  /** The person was told, not only counted */
  reported: boolean;
}
export type CpuEpisodes = Map<string, Episode>;

/** Loads at or over `limit` in every interval for SUSTAINED_MS, once per episode, and the alerted
 *  ones that ended. The interval it started in does not count. `from` and `at` bound the interval the loads were measured over */
export function cpuAlerts(
  loads: CpuLoad[],
  limit: number,
  episodes: CpuEpisodes,
  from: number,
  at: number,
): { started: CpuLoad[]; ended: (CpuLoad & { ms: number })[] } {
  const started: CpuLoad[] = [];
  const ended: (CpuLoad & { ms: number })[] = [];
  const now = new Map(loads.map((l) => [l.key, l.cpu]));
  for (const [key, e] of episodes) {
    const cpu = now.get(key) ?? 0;
    if (cpu >= (e.alerted ? limit * REARM_SHARE : limit)) continue;
    episodes.delete(key);
    if (e.alerted) ended.push({ key, cpu: e.peak, ms: from - e.since });
  }
  for (const load of loads) {
    let e = episodes.get(load.key);
    if (!e) {
      if (load.cpu < limit) continue;
      e = { since: from, firstAt: at, peak: 0, alerted: false, reported: false };
      episodes.set(load.key, e);
    }
    e.peak = Math.max(e.peak, load.cpu);
    if (e.alerted || at - e.firstAt < SUSTAINED_MS) continue;
    e.alerted = true;
    started.push(load);
  }
  return { started, ended };
}

const PROJECT = "project:";

/** One load per session and one per project: several sessions can fill the machine together */
export function cpuLoads(sessions: SessionProcesses[]): CpuLoad[] {
  const projects = new Map<string, number>();
  for (const s of sessions) {
    projects.set(s.projectId, (projects.get(s.projectId) ?? 0) + (s.cpu ?? 0));
  }
  return [
    ...sessions.map((s) => ({ key: s.agentId, cpu: s.cpu ?? 0 })),
    ...[...projects].map(([id, cpu]) => ({ key: PROJECT + id, cpu })),
  ];
}

/** The loads to tell the person about: a project says nothing new while one of its sessions was
 *  reported, nor a session while its project was. Sessions come first in `started` */
export function toReport(
  started: CpuLoad[],
  sessions: SessionProcesses[],
  episodes: CpuEpisodes,
): CpuLoad[] {
  const projectOf = new Map(sessions.map((s) => [s.agentId, PROJECT + s.projectId]));
  const reported = (key: string | undefined) => !!key && !!episodes.get(key)?.reported;
  return started.filter(({ key }) => {
    const repeat = key.startsWith(PROJECT)
      ? sessions.some((s) => PROJECT + s.projectId === key && reported(s.agentId))
      : reported(projectOf.get(key));
    const episode = episodes.get(key);
    if (episode && !repeat) episode.reported = true;
    return !repeat;
  });
}

/** After a sleep: the slept time belongs to no load, so counts start again and alerts stay given */
export function dropUnalerted(episodes: CpuEpisodes): void {
  for (const [key, e] of episodes) if (!e.alerted) episodes.delete(key);
}

/** The sessions a load is about, the busiest first */
export function sessionsOf(key: string, sessions: SessionProcesses[]): SessionProcesses[] {
  return sessions
    .filter((s) =>
      key.startsWith(PROJECT) ? s.projectId === key.slice(PROJECT.length) : s.agentId === key,
    )
    .filter((s) => (s.cpu ?? 0) > 0)
    .sort((a, b) => (b.cpu ?? 0) - (a.cpu ?? 0));
}

export const formatCores = (cpu: number) => (cpu / 100).toFixed(1);

/** The program using the most CPU in the session's terminal: a name only */
export function busiestProgram(session: LiveSessionProcess, rows: ProcRow[], index: ProcIndex) {
  const { all, kindOf } = terminalKinds(session.pid, rows, [], index);
  const byName = new Map<string, number>();
  for (const row of all) {
    const { name } = kindOf(row);
    byName.set(name, (byName.get(name) ?? 0) + (row.cpu ?? 0));
  }
  const top = [...byName].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  return safeProgramName(top, session.cliType);
}
