import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "libsql";
import { afterAll, describe, expect, it } from "vitest";
import { runMigrations } from "../migrations";
import { listLiveOrRecentAgentIds, listSuspendedSessions, liveSiblingOf } from "./agent-live";

const root = mkdtempSync(join(tmpdir(), "exegol-live-"));
const sub = join(root, "sub");
mkdirSync(sub);
symlinkSync(sub, join(root, "alias"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("liveSiblingOf", () => {
  it("finds a sibling in the same folder however it is spelled, never the agent itself", () => {
    const rows = [
      { id: "self", cwd: sub },
      { id: "b", cwd: `${sub}/` },
    ];
    expect(liveSiblingOf(rows, sub, "self")).toBe("b");
    expect(liveSiblingOf([{ id: "b", cwd: join(root, "alias") }], sub, "self")).toBe("b");
    expect(liveSiblingOf([{ id: "self", cwd: sub }], sub, "self")).toBeNull();
  });

  it("does not count an agent at the root for a subfolder", () => {
    expect(liveSiblingOf([{ id: "b", cwd: root }], sub, "self")).toBeNull();
  });
});

describe("listLiveOrRecentAgentIds", () => {
  it("has live sessions however old and those that just ended, not older ones", () => {
    const db = new Database(":memory:");
    runMigrations(db);
    db.prepare("INSERT INTO projects (id, name, path) VALUES ('p1', 'One', '/a')").run();
    const add = db.prepare(
      `INSERT INTO agents (id, project_id, cli_type, status, task_description, started_at, stopped_at)
       VALUES (?, 'p1', 'claude-code', ?, 't', 100, unixepoch() - ?)`,
    );
    add.run("live", "waiting_input", null);
    add.run("lost", "crashed", 60);
    add.run("old", "stopped", 7200);
    add.run("undated", "failed", null);
    expect([...listLiveOrRecentAgentIds(db, 3600)].sort()).toEqual(["live", "lost"]);
  });
});

describe("listSuspendedSessions", () => {
  it("lists suspended sessions of every project, not live, archived, failed, resumed or plainly stopped ones", () => {
    const db = new Database(":memory:");
    runMigrations(db);
    db.prepare(
      "INSERT INTO projects (id, name, path) VALUES ('p1', 'One', '/a'), ('p2', 'Two', '/b')",
    ).run();
    const add = db.prepare(
      `INSERT INTO agents (id, project_id, cli_type, status, task_description, alias, started_at,
        suspended_at, archived_at) VALUES (?, ?, 'claude-code', ?, 't', ?, unixepoch(), ?, ?)`,
    );
    add.run("s1", "p1", "stopped", "basalt", 100, null);
    add.run("s2", "p2", "stopped", null, 200, null);
    add.run("gone", "p1", "stopped", null, 100, 300);
    add.run("live", "p1", "waiting_input", null, 100, null);
    add.run("ended", "p1", "stopped", null, null, null);
    add.run("failed", "p1", "failed", null, 100, null);
    add.run("crashed", "p1", "crashed", null, 100, null);
    db.prepare(
      `INSERT INTO agents (id, project_id, cli_type, status, task_description, started_at, suspended_at)
       VALUES ('shell', 'p1', 'shell', 'stopped', 't', unixepoch(), 100)`,
    ).run();
    add.run("completed", "p1", "completed", null, 100, null);
    add.run("resumed", "p1", "stopped", null, 100, null);
    db.prepare(
      `INSERT INTO agents (id, project_id, cli_type, status, task_description, started_at, resumed_from)
       VALUES ('next', 'p1', 'claude-code', 'waiting_input', 't', unixepoch(), 'resumed')`,
    ).run();
    expect(listSuspendedSessions(db)).toEqual([
      { id: "s2", projectId: "p2", alias: null, cliType: "claude-code", taskDescription: "t" },
      { id: "s1", projectId: "p1", alias: "basalt", cliType: "claude-code", taskDescription: "t" },
    ]);
  });
});
