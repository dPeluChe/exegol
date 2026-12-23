import Database from "libsql";
import { describe, expect, it } from "vitest";
import { wave3Migrations } from "../migration-sets/wave3";
import { runMigrations } from "../migrations";
import { getAgentFinalOutput, sessionAliases, setAgentFinalOutput } from "./agent-history";
import { listLiveAgentClis } from "./agent-live";
import { recoverStaleAgents } from "./agent-recovery";
import { AGENT_COLUMNS, activateAgent, agentPtySize, getAgent, listAgentsByIds } from "./agents";

function setupDb(): Database.Database {
  const db = new Database(":memory:");
  runMigrations(db);
  db.prepare("INSERT INTO projects (id, name, path) VALUES ('p1', 'One', '/a')").run();
  db.prepare(
    "INSERT INTO worktrees (id, project_id, agent_id, path, branch_name) VALUES ('w1', 'p1', NULL, '/wt', 'feat')",
  ).run();
  const insert = db.prepare(
    `INSERT INTO agents (id, project_id, cli_type, status, task_description, worktree_id, started_at)
     VALUES (?, 'p1', ?, ?, 't', ?, ?)`,
  );
  insert.run("a1", "codex", "running", "w1", 1);
  insert.run("a2", "shell", "running", null, 2);
  insert.run("a3", "claude-code", "completed", null, 3);
  return db;
}

describe("agent rows", () => {
  it("the shared column list never reads final_output", () => {
    expect(AGENT_COLUMNS).not.toContain("final_output");
    expect(AGENT_COLUMNS).toContain("w.branch_name");
  });

  it("names a CLI's sessions as Exegol did: the latest agent wins, another CLI's stay out", () => {
    const db = setupDb();
    const set = db.prepare(
      "UPDATE agents SET cli_type = ?, claude_session_id = ?, resume_command = ?, alias = ? WHERE id = ?",
    );
    set.run("claude-code", "sess-1", null, "jade", "a1");
    set.run("codex", null, "codex resume sess-2", "onyx", "a2");
    set.run("claude-code", "sess-1", null, "exegoldev", "a3");
    expect([...sessionAliases(db, "p1", "claude-code")]).toEqual([["sess-1", "exegoldev"]]);
    expect([...sessionAliases(db, "p1", "codex")]).toEqual([["sess-2", "onyx"]]);
  });

  it("activation records the grid the PTY was created at", () => {
    const db = setupDb();
    expect(agentPtySize(db, "a1")).toBeNull();
    activateAgent(db, "a1", 42, { cols: 177, rows: 66 });
    expect(agentPtySize(db, "a1")).toEqual({ cols: 177, rows: 66 });
    expect(getAgent(db, "a1")?.status).toBe("running");
  });

  it("a resume stored before the spawn grid takes its source's grid once", () => {
    const db = setupDb();
    db.prepare("UPDATE agents SET pty_cols = 177, pty_rows = 66 WHERE id = 'a3'").run();
    db.prepare("UPDATE agents SET resumed_from = 'a3' WHERE id = 'a1'").run();
    const fix = wave3Migrations.find((m) => m.id === "w3_031_resumed_pty_grid");
    db.exec(fix?.sql ?? "");
    expect(agentPtySize(db, "a1")).toEqual({ cols: 177, rows: 66 });
    expect(agentPtySize(db, "a2")).toBeNull();
  });

  it("final_output is read only by its own getter", () => {
    const db = setupDb();
    setAgentFinalOutput(db, "a3", "the tail");
    expect(getAgent(db, "a3")).not.toHaveProperty("finalOutput");
    expect(getAgentFinalOutput(db, "a3")).toBe("the tail");
  });

  it("listAgentsByIds maps rows like getAgent, branch included", () => {
    const db = setupDb();
    const [a1] = listAgentsByIds(db, ["a1"]);
    expect(a1).toEqual(getAgent(db, "a1"));
    expect(a1?.branchName).toBe("feat");
  });

  it("listLiveAgentClis returns live non-shell sessions only", () => {
    expect(listLiveAgentClis(setupDb())).toMatchObject([{ id: "a1", cliType: "codex" }]);
  });

  it("recoverStaleAgents marks every stale session crashed in one sweep", () => {
    const db = setupDb();
    const out = recoverStaleAgents(db, new Set(["a2"]));
    expect(out.crashedIds).toEqual(["a1"]);
    expect(getAgent(db, "a1")?.status).toBe("crashed");
    expect(getAgent(db, "a2")?.status).toBe("running");
  });
});
