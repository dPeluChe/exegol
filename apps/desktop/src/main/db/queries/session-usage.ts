import type { AgentUsage } from "@exegol/shared";
import type Database from "libsql";
import { providerSessionId } from "../../agents/provider-session-id";
import { isUnpriced } from "../../tokens/usage-aggregation";

interface SessionRun {
  id: string;
  session: string;
  since: number;
  until: number;
}

/** A resume is a new row on the same CLI session: each run owns it until the next one starts */
function sessionRuns(db: Database.Database): SessionRun[] {
  const rows = db
    .prepare(
      `SELECT id, cli_type AS cliType, claude_session_id AS claudeSessionId,
         resume_command AS resumeCommand, started_at AS startedAt, rowid AS position
       FROM agents
       WHERE started_at IS NOT NULL
         AND (claude_session_id IS NOT NULL OR resume_command IS NOT NULL)
       UNION ALL
       SELECT a.id, a.cli_type, p.session_id, NULL, a.started_at, a.rowid
       FROM agent_past_sessions p JOIN agents a ON a.id = p.agent_id
       WHERE a.started_at IS NOT NULL
       ORDER BY startedAt, position`,
    )
    .all() as {
    id: string;
    cliType: string;
    claudeSessionId: string | null;
    resumeCommand: string | null;
    startedAt: number;
  }[];
  const latest = new Map<string, SessionRun>();
  const runs: SessionRun[] = [];
  for (const r of rows) {
    const session = providerSessionId(r.cliType, r.claudeSessionId, r.resumeCommand);
    if (!session) continue;
    const run = { id: r.id, session, since: r.startedAt, until: Number.MAX_SAFE_INTEGER };
    const previous = latest.get(session);
    if (previous) previous.until = run.since;
    latest.set(session, run);
    runs.push(run);
  }
  return runs;
}

/**
 * What each agent spent; one with no imported record is left out. Joined when read: the import
 * runs after the session, and `token_usage` knows the CLI's session, not the agent.
 */
export function usageByAgent(
  db: Database.Database,
  agentIds: Iterable<string>,
): Map<string, AgentUsage> {
  const wanted = new Set(agentIds);
  const usage = new Map<string, AgentUsage>();
  if (wanted.size === 0) return usage;
  const runs = sessionRuns(db).filter((r) => wanted.has(r.id));
  // CROSS JOIN keeps the runs outside, so each one reads its range of the session index
  const rows = db
    .prepare(
      `WITH runs AS (
         SELECT json_extract(value, '$.id') AS id, json_extract(value, '$.session') AS session,
           json_extract(value, '$.since') AS since, json_extract(value, '$.until') AS until
         FROM json_each(?)
       )
       SELECT runs.id, t.model, t.cost_source AS costSource,
         SUM(t.input_tokens + t.output_tokens + t.cache_read_tokens + t.cache_write_tokens) AS tokens,
         SUM(t.estimated_cost_usd) AS costUsd
       FROM runs CROSS JOIN token_usage t
         ON t.session_id = runs.session AND t.recorded_at >= runs.since AND t.recorded_at < runs.until
       GROUP BY 1, 2, 3`,
    )
    .all(JSON.stringify(runs)) as {
    id: string;
    model: string;
    costSource: string;
    tokens: number;
    costUsd: number;
  }[];
  for (const r of rows) {
    const total = usage.get(r.id) ?? { tokens: 0, costUsd: null };
    total.tokens += r.tokens;
    if (!isUnpriced(r.costSource, r.model)) total.costUsd = (total.costUsd ?? 0) + r.costUsd;
    usage.set(r.id, total);
  }
  return usage;
}
