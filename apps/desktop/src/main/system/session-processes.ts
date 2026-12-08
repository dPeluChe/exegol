import { pathBase, type SessionProcesses, type SessionProcessGroup } from "@exegol/shared";
import type { LiveSessionProcess } from "../db/queries/agent-live";
import { AGENT_BIN } from "../mcp/agent-cli";
import type { KnownServer } from "../mcp/claude-servers";
import { CLAIM_GUARD_BIN, SHIM_BIN } from "../mcp/exegol-mcp-config";
import type { ProcRow } from "./process-table";
import { indexProcesses, type ProcIndex, terminalProcesses } from "./process-tree";
import { programTokens } from "./shell-clis";

/** `guess`: named like an MCP server but not one the person configured. Shown as one; never a
 *  reason to stop a session over it */
type Kind = Pick<SessionProcessGroup, "kind" | "name"> & { guess?: boolean };

const MCP_NAME = /(^|[-_@.])mcp([-_@.]|$)/i;
const CONFIG_FILE = /\.(json|toml|ya?ml)$/i;

/** Only a program's or a server's name ever leaves main: a command line can carry a token */
function classifyProcess(row: ProcRow, shellPid: number, known: KnownServer[]): Kind {
  const [program = "", ...rest] = programTokens(row.args);
  const name = program.replace(/^-/, "") || "process";
  if (row.pid === shellPid) return { kind: "shell", name };
  if (row.args.includes(SHIM_BIN)) return { kind: "bridge", name: "MCP bridge" };
  if (row.args.includes(CLAIM_GUARD_BIN)) return { kind: "bridge", name: "Claim guard" };
  if (row.args.includes(AGENT_BIN)) return { kind: "bridge", name: "Exegol command" };
  const parts = new Set([program, ...rest, ...row.args.split(/\s+/)]);
  const server = known.find((s) => parts.has(s.hint));
  if (server) return { kind: "mcp", name: server.name };
  // A server another CLI configured (Devin's `npm exec @upstash/context7-mcp`): named by its package
  // The program or package name only: flags (`--mcp-config`) and config paths (`~/.exegol/mcp/x.json`)
  // name the CLI that reads them, not a server
  const mcp = [program, ...rest]
    .filter((t) => !t.startsWith("-") && !CONFIG_FILE.test(t))
    .map(pathBase)
    .find((t) => MCP_NAME.test(t));
  // A fixed label: the matching token may be any argument, and only program names leave main
  return mcp
    ? { kind: "mcp", name: `${pathBase(program)} (MCP)`, guess: true }
    : { kind: "other", name };
}

/** A terminal's processes (its own pid first) and the kind of each: what an MCP server or the
 *  bridge starts (`npx pkg` runs the server as its child) counts with it */
export function terminalKinds(
  pid: number,
  rows: ProcRow[],
  known: KnownServer[],
  index: ProcIndex = indexProcesses(rows),
): { all: ProcRow[]; kindOf: (row: ProcRow) => Kind } {
  const self = index.byPid.get(pid);
  const all = self ? [self, ...terminalProcesses(pid, rows, index)] : [];
  const own = new Map(all.map((r) => [r.pid, r]));
  const kinds = new Map<number, Kind>();
  const kindOf = (row: ProcRow): Kind => {
    const seen = kinds.get(row.pid);
    if (seen) return seen;
    let kind = classifyProcess(row, pid, known);
    const parent = kind.kind === "other" && row.ppid !== row.pid ? own.get(row.ppid) : undefined;
    const above = parent && kindOf(parent);
    if (above && (above.kind === "mcp" || above.kind === "bridge")) kind = above;
    kinds.set(row.pid, kind);
    return kind;
  };
  return { all, kindOf };
}

export function sessionProcesses(
  session: Omit<LiveSessionProcess, "projectPath">,
  rows: ProcRow[],
  known: KnownServer[],
  index: ProcIndex = indexProcesses(rows),
): SessionProcesses {
  const { all, kindOf } = terminalKinds(session.pid, rows, known, index);
  const groups = new Map<string, SessionProcessGroup>();
  let rssKb = 0;
  let cpu: number | null = null;
  for (const row of all) {
    const { kind, name } = kindOf(row);
    const key = `${kind}:${name}`;
    const g = groups.get(key) ?? { kind, name, count: 0, rssKb: 0 };
    g.count += 1;
    g.rssKb += row.rss ?? 0;
    groups.set(key, g);
    rssKb += row.rss ?? 0;
    if (row.cpu !== undefined) cpu = (cpu ?? 0) + row.cpu;
  }
  return {
    agentId: session.id,
    alias: session.alias,
    taskDescription: session.taskDescription,
    cliType: session.cliType,
    projectId: session.projectId,
    projectName: session.projectName,
    count: all.length,
    rssKb,
    cpu: cpu === null ? null : Math.round(cpu * 10) / 10,
    groups: [...groups.values()].sort((a, b) => b.rssKb - a.rssKb),
  };
}
