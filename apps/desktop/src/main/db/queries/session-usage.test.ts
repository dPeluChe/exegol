import Database from "libsql";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { scoreAgent } from "../../agents/scoring";
import type { ParsedTokenEntry } from "../../tokens/log-parser";
import { runMigrations } from "../migrations";
import { listSessionHistory } from "./agent-history";
import { createParallelRun, enrichParallelRunForComparison } from "./parallel-runs";
import { getProjectScoringStats } from "./scoring";
import { usageByAgent } from "./session-usage";
import { getPipelineRunCost, importScannedTokenUsage, usageSessionLabels } from "./token-usage";

vi.mock("electron", () => ({
  app: { getPath: () => "/tmp", getName: () => "exegol", getVersion: () => "0" },
}));

const CODEX = "019a1b2c-0000-7000-8000-000000000001";
let db: Database.Database;

function agent(id: string, cli: string, startedAt: number, session: string | null): void {
  db.prepare(
    `INSERT INTO agents (id, project_id, cli_type, status, task_description, alias, started_at,
       stopped_at, claude_session_id, resume_command)
     VALUES (?, 'p1', ?, 'completed', 't', ?, ?, ?, ?, ?)`,
  ).run(
    id,
    cli,
    `name-${id}`,
    startedAt,
    startedAt + 50,
    cli === "claude-code" ? session : null,
    cli === "codex" && session ? `codex resume ${session}` : null,
  );
}

const record = (
  key: string,
  sessionId: string,
  timestamp: number,
  over: Partial<ParsedTokenEntry> = {},
): ParsedTokenEntry => ({
  key,
  sessionId,
  provider: "anthropic",
  model: "claude-sonnet-4-6",
  inputTokens: 10,
  outputTokens: 5,
  cacheReadTokens: 80,
  cacheWriteTokens: 5,
  estimatedCostUsd: 1,
  costSource: "priced",
  toolCallCount: 0,
  timestamp,
  ...over,
});

beforeEach(async () => {
  db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  runMigrations(db);
  db.prepare("INSERT INTO projects (id, name, path) VALUES ('p1', 'Proj', '/repo')").run();
  // One Claude session run three times, a Codex one, and a CLI whose logs are not read
  agent("first", "claude-code", 1000, "s1");
  agent("second", "claude-code", 2000, "s1");
  agent("third", "claude-code", 3000, "s1");
  agent("codex", "codex", 1000, CODEX);
  agent("devin", "devin", 1000, null);
  await importScannedTokenUsage(
    db,
    [
      record("claude:before", "s1", 999),
      record("claude:1", "s1", 1000),
      record("claude:2", "s1", 1999),
      record("claude:3", "s1", 2000),
      record("claude:other", "s2", 1500),
      record("codex:rollout", CODEX, 1040, {
        model: "no-price-model",
        costSource: "unpriced",
        estimatedCostUsd: 0,
      }),
    ],
    () => "p1",
  );
});

describe("usage of one agent", () => {
  it("counts a resumed session's records once, in the run they happened in", () => {
    const usage = usageByAgent(db, ["first", "second", "third", "codex", "devin"]);
    expect(Object.fromEntries(usage)).toEqual({
      first: { tokens: 200, costUsd: 2 },
      second: { tokens: 100, costUsd: 1 },
      codex: { tokens: 100, costUsd: null },
    });
  });

  it("keeps what a run spent before /clear gave it a new session", async () => {
    db.prepare("UPDATE agents SET claude_session_id = 's3' WHERE id = 'third'").run();
    const later = [record("claude:4", "s1", 3010), record("claude:5", "s3", 3020)];
    await importScannedTokenUsage(db, later, () => "p1");
    expect(usageByAgent(db, ["third"]).get("third")).toEqual({ tokens: 200, costUsd: 2 });
    // The old session resumed in a new run: from then on it is that run's
    agent("fourth", "claude-code", 4000, "s1");
    await importScannedTokenUsage(db, [record("claude:6", "s1", 4010)], () => "p1");
    expect(Object.fromEntries(usageByAgent(db, ["third", "fourth"]))).toEqual({
      third: { tokens: 200, costUsd: 2 },
      fourth: { tokens: 100, costUsd: 1 },
    });
  });

  it("ends a run where the next one starts, also when only the first is asked for", () => {
    expect(usageByAgent(db, ["first"]).get("first")).toEqual({ tokens: 200, costUsd: 2 });
  });

  it("reaches History, the comparator, pipelines and Scoring", async () => {
    const history = listSessionHistory(db, { projectId: "p1" });
    expect(Object.fromEntries(history.map((h) => [h.id, [h.tokens, h.costUsd]]))).toEqual({
      first: [200, 2],
      second: [100, 1],
      third: [0, null],
      codex: [100, null],
      devin: [0, null],
    });

    const run = createParallelRun(db, {
      projectId: "p1",
      taskDescription: "t",
      cliTypes: ["claude-code", "devin"],
      agentIds: ["first", "devin"],
    });
    const { columns } = await enrichParallelRunForComparison(db, run);
    expect(columns.map((c) => c.usage)).toEqual([{ tokens: 200, costUsd: 2 }, null]);

    db.prepare(
      "INSERT INTO pipeline_templates (id, project_id, name, steps) VALUES ('pl', 'p1', 'n', '[]')",
    ).run();
    db.prepare(
      "INSERT INTO pipeline_runs (id, template_id, project_id, status, step_results) VALUES ('r', 'pl', 'p1', 'completed', ?)",
    ).run(
      JSON.stringify([
        { stepIndex: 0, agentId: "first" },
        { stepIndex: 1, agentId: "second" },
        { stepIndex: 2, agentId: null },
      ]),
    );
    expect(getPipelineRunCost(db, "r")).toMatchObject({ totalCost: 3, totalTokens: 300 });

    expect(getProjectScoringStats(db, "p1").avgTokens).toBeNull();
    for (const id of ["first", "second", "devin"]) scoreAgent(db, id, 0, "completed", "");
    expect(getProjectScoringStats(db, "p1")).toMatchObject({ totalScored: 3, avgTokens: 150 });
  });

  it("names Codex sessions on the Usage page too", () => {
    expect(usageSessionLabels(db, [CODEX]).get(CODEX)).toBe("name-codex");
  });
});

describe("w3_055_token_usage_by_session", () => {
  it("turns a stored rollout name into the id codex resumes by, and leaves the rest", () => {
    const set = db.prepare("UPDATE token_usage SET session_id = ? WHERE dedup_key = ?");
    set.run(`rollout-2026-10-04T10-00-00-${CODEX}.jsonl`, "codex:rollout");
    db.exec(`DROP INDEX idx_token_usage_session;
      DROP TRIGGER trg_agents_past_session;
      DROP TABLE agent_past_sessions;
      DELETE FROM _migrations WHERE id = 'w3_055_token_usage_by_session';`);

    runMigrations(db);

    expect(usageByAgent(db, ["codex"]).get("codex")?.tokens).toBe(100);
    expect(usageByAgent(db, ["first"]).get("first")?.tokens).toBe(200);
  });
});
