import type { SessionProcesses } from "@exegol/shared";
import type Database from "libsql";
import { listLiveSessionProcesses } from "../db/queries/agent-live";
import { type KnownServer, knownClaudeServers } from "../mcp/claude-servers";
import { readProcessTable } from "./process-table";
import { indexProcesses } from "./process-tree";
import { sessionProcesses } from "./session-processes";

const TABLE_MAX_AGE_MS = 5_000;

/** The person's Claude MCP servers per project folder, to name them in a terminal's processes */
export async function knownServersIn(
  projectPaths: (string | null)[],
): Promise<Map<string, KnownServer[]>> {
  const paths = [...new Set(projectPaths.flatMap((p) => (p ? [p] : [])))];
  const known = await Promise.all(paths.map(knownClaudeServers));
  return new Map(paths.map((p, i) => [p, known[i] ?? []]));
}

export async function readSessionProcesses(db: Database.Database): Promise<SessionProcesses[]> {
  const sessions = listLiveSessionProcesses(db);
  if (sessions.length === 0) return [];
  const [rows, knownIn] = await Promise.all([
    readProcessTable({ maxAgeMs: TABLE_MAX_AGE_MS }),
    knownServersIn(sessions.map((s) => s.projectPath)),
  ]);
  const index = indexProcesses(rows);
  return sessions
    .map((s) => sessionProcesses(s, rows, knownIn.get(s.projectPath ?? "") ?? [], index))
    .filter((s) => s.count > 0)
    .sort((a, b) => b.rssKb - a.rssKb);
}
