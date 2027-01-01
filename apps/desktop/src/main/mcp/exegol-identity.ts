import { type AgentStatus, LIVE_STATUSES } from "@exegol/shared";
import type Database from "libsql";
import { logger } from "../lib/logger";
import { parentPidSync, readProcessTable } from "../system/process-table";
import type { ExegolAccessMode, ExegolToolContext } from "./exegol-protocol";
import { boundAgents, type McpConnectionState, type TokenEntry } from "./exegol-tokens";

const PID_WALK_MAX_HOPS = 4;

/**
 * Which session a shim belongs to, when sessions share a token: the shim descends from its CLI,
 * the PTY process. The caller sends the pid, so it only picks among the token's own sessions; one
 * it names outside them is a refusal, never that identity.
 */
function ancestorPids(conn: McpConnectionState | undefined, ppid: number | undefined): number[] {
  if (conn?.ancestors) return conn.ancestors;
  // Some CLIs interpose a wrapper. On Windows `primeAncestors` read the table first
  const chain = ppid === undefined ? [] : ancestorChain(ppid, parentPidSync);
  if (conn) conn.ancestors = chain;
  return chain;
}

/** A PTY's PowerShell sits above the CLI, and the walk needs a process table Windows reads in a
 *  second or two: off the main thread, once per connection and only for a live token. Always a
 *  fresh read: the chain stays for the connection and an older table can miss the shim's parent */
export async function primeAncestors(
  conn: McpConnectionState | undefined,
  token: string | undefined,
  ppid: number | undefined,
): Promise<void> {
  if (process.platform !== "win32" || !conn || conn.ancestors || ppid === undefined) return;
  if (!token || !boundAgents(token)?.length) return;
  const rows = await readProcessTable().catch(() => []);
  const parents = new Map(rows.map((r) => [r.pid, r.ppid]));
  conn.ancestors = ancestorChain(ppid, (pid) => parents.get(pid));
}

export function ancestorChain(ppid: number, parent: (pid: number) => number | null | undefined) {
  const chain = [ppid];
  while (chain.length < PID_WALK_MAX_HOPS) {
    const next = parent(chain.at(-1) as number);
    if (!next) break;
    chain.push(next);
  }
  return chain;
}

/** Anything unknown is read: this gates write tools, so it never fails open */
const toAccessMode = (raw: string | undefined): ExegolAccessMode =>
  raw === "write" || raw === "plan" ? raw : "read";

/** The live sessions of those projects whose CLI is one of `ancestors` */
function sessionsInTree(
  db: Database.Database,
  ancestors: number[],
  projectIds: string[],
): string[] {
  if (ancestors.length === 0 || projectIds.length === 0) return [];
  const statuses = [...LIVE_STATUSES];
  try {
    const rows = db
      .prepare(
        `SELECT id FROM agents
         WHERE pid IN (${ancestors.map(() => "?").join(",")})
           AND project_id IN (${projectIds.map(() => "?").join(",")})
           AND status IN (${statuses.map(() => "?").join(",")})`,
      )
      .all(...ancestors, ...projectIds, ...statuses) as { id: string }[];
    return rows.map((r) => r.id);
  } catch {
    return [];
  }
}

function readLiveAccessMode(db: Database.Database, agentId: string): ExegolAccessMode | null {
  try {
    const row = db.prepare("SELECT access_mode, status FROM agents WHERE id = ?").get(agentId) as
      | { access_mode?: string; status?: string }
      | undefined;
    // A token whose agent is gone authorizes nothing, even if still on disk
    if (!row || !LIVE_STATUSES.has(row.status as AgentStatus)) return null;
    return toAccessMode(row.access_mode);
  } catch (err) {
    logger.warn("[ExegolMcp] Failed to read agent access mode (defaulting to read):", err);
    return "read";
  }
}

type Resolution =
  | { ok: true; context: ExegolToolContext }
  | { ok: false; code: number; message: string };

/** T173: whether each CLI forwards the session's own token, once per connection its process tree
 *  names (a lone binding proves nothing: it is the only answer, forwarded or not) */
function noteTokenUse(db: Database.Database, agentId: string, own: boolean): void {
  const how = own
    ? "its own token"
    : "another session's token (its CLI did not pass its own): refused";
  let cli = "?";
  try {
    const row = db.prepare("SELECT cli_type FROM agents WHERE id = ?").get(agentId) as
      | { cli_type: string }
      | undefined;
    cli = row?.cli_type ?? "?";
  } catch {
    /* a diagnostic: the call it describes already resolved */
  }
  logger.info(`[ExegolMcp] ${agentId} (${cli}) calls with ${how}`);
}

export function resolveContext(
  db: Database.Database,
  token: string | undefined,
  ppid?: number,
  conn?: McpConnectionState,
): Resolution {
  if (!token) {
    return { ok: false, code: -32002, message: "Unauthorized: no EXEGOL_MCP_TOKEN sent" };
  }
  const bound = boundAgents(token);
  if (!bound?.length) {
    return {
      ok: false,
      code: -32002,
      message: "Unauthorized: missing or revoked EXEGOL_MCP_TOKEN",
    };
  }

  // Sticky first: a pinned identity only expires when that agent stops being live.
  if (conn?.pinnedAgentId) {
    const entry = bound.find((e) => e.agentId === conn.pinnedAgentId);
    const accessMode = entry ? readLiveAccessMode(db, entry.agentId) : null;
    if (entry && accessMode) {
      return {
        ok: true,
        context: { agentId: entry.agentId, projectId: entry.projectId, accessMode },
      };
    }
    conn.pinnedAgentId = undefined;
  }

  const live = bound
    .map((e) => ({ ...e, accessMode: readLiveAccessMode(db, e.agentId) }))
    .filter((e): e is TokenEntry & { accessMode: ExegolAccessMode } => e.accessMode !== null);
  if (live.length === 0) {
    return {
      ok: false,
      code: -32002,
      message: "Unauthorized: this token's session is no longer running",
    };
  }

  // Before the single-binding shortcut: a sibling that overwrote a shared config makes `live`
  // length 1 with the wrong session, and only the process tree shows it.
  const inTree = sessionsInTree(db, ancestorPids(conn, ppid), [
    ...new Set(live.map((e) => e.projectId)),
  ]);
  const own = live.find((e) => inTree.includes(e.agentId));
  const named = own?.agentId ?? inTree[0];
  if (named && conn && conn.tokenUseLogged !== named) {
    conn.tokenUseLogged = named;
    noteTokenUse(db, named, own !== undefined);
  }
  if (own) {
    if (conn) conn.pinnedAgentId = own.agentId;
    return {
      ok: true,
      context: { agentId: own.agentId, projectId: own.projectId, accessMode: own.accessMode },
    };
  }
  if (named) {
    return {
      ok: false,
      code: -32003,
      message:
        "This session called with the token of another one, read from the folder's shared MCP " +
        "config: its CLI did not pass its own, or was typed in a terminal and has none. Ask the " +
        "user to launch it as an agent from Exegol, in its own worktree if this happens again.",
    };
  }

  const only = live[0];
  if (live.length === 1 && only) {
    if (conn) conn.pinnedAgentId = only.agentId;
    return {
      ok: true,
      context: { agentId: only.agentId, projectId: only.projectId, accessMode: only.accessMode },
    };
  }

  // Guessing here is what swapped two agents' identities: refuse
  return {
    ok: false,
    code: -32003,
    message:
      `Ambiguous identity: ${live.length} live sessions share this MCP config file ` +
      `(${live.map((e) => e.agentId).join(", ")}) and Exegol could not tell which one is calling. ` +
      "Ask the user to give one of them its own worktree, or use a CLI that supports per-session MCP config.",
  };
}
