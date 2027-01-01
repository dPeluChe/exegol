import { userInfo } from "node:os";
import { basename } from "node:path";
import type { DevServer } from "@exegol/shared";
import type Database from "libsql";
import { listLiveSessionProcesses } from "../db/queries/agent-live";
import { logger } from "../lib/logger";
import { isProcessAlive } from "../terminal/pty-sidecar-discovery";
import { getProcessCwds, isInside, listTcpListeners } from "./ports";
import {
  type ProcSummary,
  readCommandLines,
  readProcessSummaries,
  readStartTime,
} from "./process-table";

/** Deepest project folder that holds `cwd` */
export function matchProject<T extends { path: string }>(
  cwd: string | null,
  projects: T[],
): T | null {
  let best: T | null = null;
  for (const p of projects) {
    if (isInside(cwd, p.path) && (!best || p.path.length > best.path.length)) best = p;
  }
  return best;
}

/** The pid itself or its first ancestor that is in `targets` */
export function findAncestorIn(
  pid: number,
  parentOf: Map<number, number>,
  targets: Set<number>,
): number | null {
  let current: number | undefined = pid;
  for (let depth = 0; current && current > 1 && depth < 16; depth++) {
    if (targets.has(current)) return current;
    current = parentOf.get(current);
  }
  return null;
}

const parentsIn = (procs: Iterable<ProcSummary>) => new Map([...procs].map((p) => [p.pid, p.ppid]));

/**
 * Every TCP port the user's own processes listen on, with where each one came
 * from: the project folder it runs in and the Exegol terminal that started it.
 * A dev server left behind by a closed pane or an old session shows up here
 * with no terminal, which is what "hung" looks like.
 */
export async function listDevServers(db: Database.Database): Promise<DevServer[]> {
  const listeners = await listTcpListeners(String(userInfo().uid)).catch(() => []);
  if (listeners.length === 0) return [];

  const portsOf = new Map<number, Set<number>>();
  const portOwners = new Map<number, number>();
  for (const l of listeners) {
    const set = portsOf.get(l.pid) ?? new Set<number>();
    if (!set.has(l.port)) portOwners.set(l.port, (portOwners.get(l.port) ?? 0) + 1);
    set.add(l.port);
    portsOf.set(l.pid, set);
  }
  const pids = [...portsOf.keys()];
  const lsofName = new Map(listeners.map((l) => [l.pid, l.process]));

  let procs = new Map<number, ProcSummary>();
  let commandOf = new Map<number, string>();
  try {
    procs = new Map((await readProcessSummaries()).map((p) => [p.pid, p]));
    commandOf = await readCommandLines(pids);
  } catch (err) {
    logger.warn("[DevServers] ps failed:", err);
  }
  const parentOf = parentsIn(procs.values());

  const projects = db.prepare("SELECT id, name, path FROM projects").all() as {
    id: string;
    name: string;
    path: string;
  }[];
  const agents = listLiveSessionProcesses(db);
  const agentByPid = new Map(agents.map((a) => [a.pid, a]));
  const cwds = await getProcessCwds(pids);

  return pids
    .map((pid): DevServer => {
      const ports = [...(portsOf.get(pid) ?? [])].sort((a, b) => a - b);
      const cwd = cwds.get(pid) ?? null;
      const project = matchProject(cwd, projects);
      const ancestor = findAncestorIn(pid, parentOf, new Set(agentByPid.keys()));
      const agent = ancestor ? agentByPid.get(ancestor) : undefined;
      const proc = procs.get(pid);
      return {
        pid,
        ports,
        // lsof cuts names at 9 chars ("ControlCe")
        process: (proc && basename(proc.comm)) || lsofName.get(pid) || "?",
        command: commandOf.get(pid) ?? "",
        uptimeSeconds: proc?.ageSec ?? null,
        cwd,
        project: project ? { id: project.id, name: project.name } : null,
        agent: agent
          ? {
              id: agent.id,
              projectId: agent.projectId,
              cliType: agent.cliType,
              alias: agent.alias,
            }
          : null,
        conflict: ports.some((p) => (portOwners.get(p) ?? 0) > 1),
      };
    })
    .sort(
      (a, b) => Number(!!b.project) - Number(!!a.project) || (a.ports[0] ?? 0) - (b.ports[0] ?? 0),
    );
}

/** Each live agent's lowest listening port: `listDevServers`' agent match, with none of its
 *  per-process reads */
export async function listAgentPorts(db: Database.Database): Promise<Map<string, number>> {
  const ports = new Map<string, number>();
  const listeners = await listTcpListeners(String(userInfo().uid));
  if (listeners.length === 0) return ports;
  const agentOf = new Map(listLiveSessionProcesses(db).map((a) => [a.pid, a.id]));
  const pids = new Set(agentOf.keys());
  const parentOf = parentsIn(await readProcessSummaries());
  for (const { pid, port } of [...listeners].sort((a, b) => a.port - b.port)) {
    const ancestor = findAncestorIn(pid, parentOf, pids);
    const agentId = ancestor ? agentOf.get(ancestor) : undefined;
    if (agentId && !ports.has(agentId)) ports.set(agentId, port);
  }
  return ports;
}

/**
 * Stop a listed server: SIGTERM, then SIGKILL if it is still up after 3s.
 * Refused unless the pid listens on TCP right now under this user, so the
 * renderer cannot turn this into "kill any process". Also refused: Exegol
 * itself and its parents (the dev server that runs it), and an agent's own
 * PTY process, which must go through the agent's Stop so its row is closed.
 */
export async function killDevServer(
  db: Database.Database,
  pid: number,
): Promise<{ stopped: boolean; forced: boolean }> {
  const uid = String(userInfo().uid);
  const listening = (await listTcpListeners(uid, true)).some((l) => l.pid === pid);
  if (!listening) throw new Error(`Process ${pid} is not listening on a port`);

  const parentOf = parentsIn(await readProcessSummaries());
  const ownChain = new Set<number>();
  for (let p: number | undefined = process.pid; p && p > 1; p = parentOf.get(p)) ownChain.add(p);
  if (ownChain.has(pid)) throw new Error("That process runs Exegol itself");
  if (listLiveSessionProcesses(db).some((a) => a.pid === pid)) {
    throw new Error("That is an agent's own process: stop the agent instead");
  }

  const started = await readStartTime(pid);
  process.kill(pid, "SIGTERM");
  for (let waited = 0; waited < 3000; waited += 100) {
    await new Promise((r) => setTimeout(r, 100));
    if (!isProcessAlive(pid)) return { stopped: true, forced: false };
  }
  // A reused pid is a different process: never SIGKILL that
  if (started && (await readStartTime(pid)) !== started) return { stopped: true, forced: false };
  process.kill(pid, "SIGKILL");
  await new Promise((r) => setTimeout(r, 200));
  return { stopped: !isProcessAlive(pid), forced: true };
}
