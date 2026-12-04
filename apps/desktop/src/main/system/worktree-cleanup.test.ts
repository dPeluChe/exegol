import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "libsql";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runMigrations } from "../db/migrations";
import { createWorktree } from "../db/queries/worktrees";

vi.mock("../integrations/github/gh-gateway", () => ({ ghPace: () => "normal", runGh: vi.fn() }));

import { cleanSafeWorktrees, heavyWorktrees, worktreeCleanupPreview } from "./worktree-cleanup";

vi.setConfig({ testTimeout: 30_000 });

const S = Math.floor(Date.now() / 1000);
let root = "";
afterEach(() => rmSync(root, { recursive: true, force: true }));

const ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
};
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, env: ENV, encoding: "utf-8", stdio: "pipe" });

function setup() {
  root = realpathSync(mkdtempSync(join(tmpdir(), "exegol-wt-cleanup-")));
  const origin = join(root, "origin.git");
  const repo = join(root, "repo");
  git(root, "init", "-q", "--bare", origin);
  git(root, "init", "-q", "-b", "main", repo);
  writeFileSync(join(repo, "a.txt"), "a");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "a");
  git(repo, "remote", "add", "origin", origin);
  git(repo, "push", "-q", "origin", "main");
  const db = new Database(":memory:");
  runMigrations(db);
  db.prepare("INSERT INTO projects (id, name, path) VALUES ('p1', 'Proj', ?)").run(repo);

  /** A pushed worktree whose one session is closed unless `archived` is false */
  const closed = (name: string, opts: { archived?: boolean } = {}) => {
    const path = join(root, "worktrees", "proj", name);
    git(repo, "worktree", "add", "-q", "-b", name, path);
    git(path, "push", "-q", "origin", name);
    db.prepare(
      `INSERT INTO agents (id, project_id, cli_type, status, task_description, started_at, archived_at)
       VALUES (?, 'p1', 'claude-code', 'stopped', 't', ?, ?)`,
    ).run(name, S - 3600, opts.archived === false ? null : S - 600);
    const wt = createWorktree(db, { projectId: "p1", agentId: name, path, branchName: name });
    db.prepare("UPDATE agents SET worktree_id = ? WHERE id = ?").run(wt.id, name);
    return { path, id: wt.id };
  };
  return { db, closed };
}

const measure = async () => 3 * 1024 ** 3;

describe("worktree cleanup", () => {
  it("lists closed sessions' worktrees with the rule's verdict, never a resumable one", async () => {
    const { db, closed } = setup();
    const clean = closed("clean");
    const dirty = closed("dirty");
    writeFileSync(join(dirty.path, "work.txt"), "unsaved");
    closed("resumable", { archived: false });
    const rows = await worktreeCleanupPreview(db, undefined, measure);
    expect(rows.map((r) => [r.id, r.removable, r.reason]).sort()).toEqual(
      [
        [clean.id, true, "clean and pushed"],
        [dirty.id, false, "uncommitted changes"],
      ].sort(),
    );
    expect(rows[0]).toMatchObject({ projectName: "Proj", bytes: 3 * 1024 ** 3 });
  });

  it("removes only the asked ones that still pass the rule", async () => {
    const { db, closed } = setup();
    const clean = closed("clean");
    const other = closed("other");
    const dirty = closed("dirty");
    await worktreeCleanupPreview(db, undefined, measure);
    writeFileSync(join(dirty.path, "work.txt"), "changed after the preview");
    const result = await cleanSafeWorktrees(db, [clean.id, dirty.id], undefined, [root]);
    expect(result).toEqual({ removed: 1, kept: 1 });
    expect(existsSync(clean.path)).toBe(false);
    expect(existsSync(dirty.path) && existsSync(other.path)).toBe(true);
  });

  it("removes nothing the last preview did not show as safe", async () => {
    const { db, closed } = setup();
    await worktreeCleanupPreview(db, undefined, measure);
    const late = closed("late");
    expect(await cleanSafeWorktrees(db, [late.id], undefined, [root])).toEqual({
      removed: 0,
      kept: 1,
    });
    expect(existsSync(late.path)).toBe(true);
  });

  it("warns past the size in all, never with the warning off", async () => {
    const { db, closed } = setup();
    closed("one");
    closed("two");
    expect(await heavyWorktrees(db, 5, measure)).toEqual({ bytes: 6 * 1024 ** 3, count: 2 });
    expect(await heavyWorktrees(db, 10, measure)).toBeNull();
    expect(await heavyWorktrees(db, 0, measure)).toBeNull();
  });
});
