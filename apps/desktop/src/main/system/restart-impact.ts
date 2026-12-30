// Restart terminals, before it runs: which sessions end, what they leave behind, which sidecar goes
import type { AgentStatus, RestartLostProgram, RestartSession } from "@exegol/shared";
import { pathBelow, pathParent, samePath } from "@exegol/shared";
import { type LostSession, splitLost } from "../agents/auto-resume";
import { agentExtras, isShellLike, shellExtras, typedCliExtras } from "../agents/idle-suspend";
import type { KnownServer } from "../mcp/claude-servers";
import type { ProcRow } from "./process-table";
import { indexProcesses, type ProcIndex } from "./process-tree";
import { terminalKinds } from "./session-processes";

export interface LiveRow {
  id: string;
  projectId: string;
  projectName: string;
  projectPath: string | null;
  name: string;
  cliType: string;
  status: AgentStatus;
  launchedInShell: boolean;
  pid: number | null;
  lastActiveAt: number;
}

type KindFields = Pick<LiveRow, "cliType" | "status" | "launchedInShell">;

export function sessionKind(row: KindFields): RestartSession["kind"] {
  if (isShellLike(row)) return "shell";
  return row.status === "running" || row.status === "spawning" ? "turn" : "waiting";
}

/** One read of the machine, shared by every session */
export interface ProcessView {
  rows: ProcRow[];
  index: ProcIndex;
  /** pid to the TCP ports it listens on */
  ports: ReadonlyMap<number, number[]>;
  listening: ReadonlySet<number>;
}

export function processView(rows: ProcRow[], ports: ReadonlyMap<number, number[]>): ProcessView {
  return { rows, index: indexProcesses(rows), ports, listening: new Set(ports.keys()) };
}

/** What ends with the terminal and does not come back with the session: never its CLI, what the
 *  CLI, an MCP server or the bridge started, or an idle shell; a listener always counts */
export function lostPrograms(
  row: KindFields & Pick<LiveRow, "pid">,
  view: ProcessView,
  known: KnownServer[] = [],
): RestartLostProgram[] {
  const { rows, index, ports, listening } = view;
  const pid = row.pid;
  if (!pid || !index.byPid.has(pid)) return [];
  const lost =
    sessionKind(row) === "shell"
      ? shellExtras(pid, rows, undefined, index)
      : row.launchedInShell
        ? (typedCliExtras(pid, rows, listening, index) ?? shellExtras(pid, rows, undefined, index))
        : agentExtras(pid, rows, listening, index, row.cliType);
  const { kindOf } = terminalKinds(pid, rows, known, index);
  const byName = new Map<string, RestartLostProgram>();
  for (const r of lost) {
    const { kind, name, guess } = kindOf(r);
    if (kind !== "other" && !guess) continue;
    const p = byName.get(name) ?? { name, count: 0, ports: [] };
    p.count += 1;
    p.ports = [...new Set([...p.ports, ...(ports.get(r.pid) ?? [])])].sort((a, b) => a - b);
    byName.set(name, p);
  }
  return [...byName.values()].sort(
    (a, b) => b.ports.length - a.ports.length || a.name.localeCompare(b.name),
  );
}

/** Every live session with auto-resume's idle rule as the relaunch applies it (the renderer adds
 *  the pins and the panes) */
export function restartSessions(
  live: LiveRow[],
  view: ProcessView,
  now: number,
  knownIn: ReadonlyMap<string, KnownServer[]> = new Map(),
): RestartSession[] {
  const lost: LostSession[] = live.map((r) => ({ id: r.id, lastActiveAt: r.lastActiveAt }));
  const recent = new Set(splitLost(lost, now).resume.map((s) => s.id));
  return live.map((r) => ({
    id: r.id,
    projectId: r.projectId,
    projectName: r.projectName,
    name: r.name,
    kind: sessionKind(r),
    recent: recent.has(r.id),
    programs: lostPrograms(r, view, knownIn.get(r.projectPath ?? "") ?? []),
  }));
}

/** The sidecar's uptime counts whole seconds, and a fresh launch spawns it right after its build */
const START_SLACK_MS = 2_000;

/** The sidecar started before this app's sidecar script was written (built or installed) */
export function olderBuild(upSeconds: number | null, builtAt: number | null, now: number) {
  if (upSeconds === null || builtAt === null) return null;
  return now - upSeconds * 1000 + START_SLACK_MS < builtAt;
}

/** `~/x` for a path under home */
export function homeShort(path: string, home: string): string {
  if (home && samePath(path, home)) return "~";
  const below = home ? pathBelow(path, home) : null;
  return below === null ? path : `~/${below}`;
}

/** The root the sidecar runs from, read from its command line: this app's when it is in it, else
 *  the `.app` bundle or the executable's folder. null when it cannot be told */
export function sidecarRoot(args: string, thisRoot: string): string | null {
  if (!args) return null;
  if (args.includes(thisRoot)) return thisRoot;
  const bundle = args.match(/^"?(.*?\.app)[\\/]/);
  if (bundle?.[1]) return bundle[1];
  const exe = args.match(/^"([^"]+)"/)?.[1] ?? args.split(/\s+/)[0];
  return exe ? pathParent(exe) : null;
}
