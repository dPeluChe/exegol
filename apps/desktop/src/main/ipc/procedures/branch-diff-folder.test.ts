import Database from "libsql";
import { describe, expect, it } from "vitest";
import { runMigrations } from "../../db/migrations";
import { sessionFolder } from "./branch-diff-folder";

function db() {
  const d = new Database(":memory:");
  runMigrations(d);
  d.prepare(
    "INSERT INTO projects (id, name, path) VALUES ('p1', 'A', '/work/a'), ('p2', 'B', '/work/b')",
  ).run();
  const agent = (id: string, project: string, cwd: string | null) =>
    d
      .prepare(
        `INSERT INTO agents (id, project_id, cli_type, status, task_description, started_at, last_cwd)
         VALUES (?, ?, 'claude-code', 'running', 't', 0, ?)`,
      )
      .run(id, project, cwd);
  agent("in", "p1", "/work/a/pkg");
  agent("other", "p2", null);
  agent("out", "p1", "/elsewhere");
  return d;
}

describe("sessionFolder", () => {
  it("is the session's folder inside its project, else the root", () => {
    const d = db();
    expect(sessionFolder(d, "p1", "in")).toBe("/work/a/pkg");
    expect(sessionFolder(d, "p1", undefined)).toBe("/work/a");
  });

  it("refuses a session of another project or a folder outside it", () => {
    const d = db();
    expect(() => sessionFolder(d, "p1", "other")).toThrow(/not in this project/);
    expect(() => sessionFolder(d, "p1", "out")).toThrow(/outside the project/);
  });
});
