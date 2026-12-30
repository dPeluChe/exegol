import { userInfo } from "node:os";
import { pathBase } from "@exegol/shared";
import type Database from "libsql";
import { cliHelpers, cliJobs, cliPidOf } from "../agents/cli-idle-restart";
import { agentExtras } from "../agents/idle-suspend";
import { listLiveSessionProcesses } from "../db/queries/agent-live";
import { listTcpListeners } from "./ports";
import { type ProcRow, readProcessTable } from "./process-table";
import { indexProcesses } from "./process-tree";
import { terminalKinds } from "./session-processes";
import { knownServersIn } from "./session-processes-read";
import { programTokens } from "./shell-clis";

const TABLE_MAX_AGE_MS = 10_000;

export interface BackgroundWork {
  agentId: string;
  /** Program names only: a command line can carry a token */
  programs: string[];
}

/** What a session's terminal still runs besides its CLI, MCP servers and Exegol's own helpers:
 *  the same rule idle restart uses to keep a session, plus anything below the CLI that listens */
export function backgroundPrograms(
  s: { pid: number; cliType: string },
  rows: ProcRow[],
  known: Parameters<typeof cliJobs>[2],
  listening: ReadonlySet<number>,
): string[] {
  const index = indexProcesses(rows);
  const jobs = cliJobs(s.pid, rows, known, s.cliType, index) ?? [];
  const helpers = cliHelpers(cliPidOf(s.pid, rows) ?? s.pid, rows, s.cliType, index);
  // opencode's own server listens too: a helper's port is the CLI's, not work it started
  const servers = agentExtras(s.pid, rows, listening, index, s.cliType).filter(
    (r) => listening.has(r.pid) && !helpers.has(r.pid),
  );
  // Named like an MCP server: kept by idle restart to be safe, but no background work to show
  const { kindOf } = terminalKinds(s.pid, rows, known, index);
  const names = new Set<string>();
  for (const r of [...jobs, ...servers]) {
    // `(zsh)`: an exited child its parent has not reaped yet
    if (r.args.startsWith("(") || kindOf(r).guess) continue;
    const program = programTokens(r.args)[0] ?? "";
    // `node --test`: the flag is no name, the interpreter is
    const name = pathBase(program.startsWith("-") ? (r.args.split(" ")[0] ?? "") : program);
    if (name) names.add(name);
  }
  return [...names].sort();
}

export async function readBackgroundWork(db: Database.Database): Promise<BackgroundWork[]> {
  const sessions = listLiveSessionProcesses(db).filter((s) => s.cliType !== "shell");
  if (sessions.length === 0) return [];
  const [rows, knownIn, listeners] = await Promise.all([
    readProcessTable({ maxAgeMs: TABLE_MAX_AGE_MS }),
    knownServersIn(sessions.map((s) => s.projectPath)),
    listTcpListeners(String(userInfo().uid)).catch(() => []),
  ]);
  const listening = new Set(listeners.map((l) => l.pid));
  return sessions.flatMap((s) => {
    const programs = backgroundPrograms(s, rows, knownIn.get(s.projectPath ?? "") ?? [], listening);
    return programs.length > 0 ? [{ agentId: s.id, programs }] : [];
  });
}
