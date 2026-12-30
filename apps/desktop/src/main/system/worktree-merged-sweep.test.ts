import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "libsql";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runMigrations } from "../db/migrations";
import { createParallelRun } from "../db/queries/parallel-runs";
import { createWorktree } from "../db/queries/worktrees";

const pace = vi.hoisted(() => ({ now: "normal" as "normal" | "slow" | "paused" }));
vi.mock("../integrations/github/gh-gateway", () => ({ ghPace: () => pace.now, runGh: vi.fn() }));

import { parseMergedPr, sweepMergedWorktrees } from "./worktree-merged-sweep";

vi.setConfig({ testTimeout: 30_000 });

const NOW = Date.now();
const S = Math.floor(NOW / 1000);
let root = "";
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  pace.now = "normal";
});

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
  root = realpathSync(mkdtempSync(join(tmpdir(), "exegol-wt-merged-")));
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

  /** A branch with one commit, pushed, then deleted on the remote as a merged PR's is */
  const merged = (name: string, opts: { archived?: boolean } = {}) => {
    const path = join(root, "worktrees", "proj", name);
    git(repo, "worktree", "add", "-q", "-b", name, path);
    writeFileSync(join(path, `${name}.txt`), name);
    git(path, "add", ".");
    git(path, "commit", "-q", "-m", name);
    git(path, "push", "-q", "origin", name);
    git(repo, "push", "-q", "origin", "--delete", name);
    git(repo, "fetch", "-q", "--prune", "origin");
    db.prepare(
      `INSERT INTO agents (id, project_id, cli_type, status, task_description, started_at, archived_at)
       VALUES (?, 'p1', 'claude-code', 'stopped', 't', ?, ?)`,
    ).run(name, S - 3600, opts.archived === false ? null : S - 600);
    const wt = createWorktree(db, { projectId: "p1", agentId: name, path, branchName: name });
    db.prepare("UPDATE agents SET worktree_id = ? WHERE id = ?").run(wt.id, name);
    const head = git(path, "rev-parse", "HEAD").trim();
    return { path, head };
  };
  return { db, merged };
}

describe("sweepMergedWorktrees", () => {
  it("removes a closed session's worktree whose PR merged, though its branch left the remote", async () => {
    const { db, merged } = setup();
    const { path, head } = merged("landed");
    const read = vi.fn(async () => ({ merged: true, head }));
    expect(await sweepMergedWorktrees(db, NOW, read, undefined, false, [root])).toBe(1);
    expect(read).toHaveBeenCalledWith("landed", path);
    expect(existsSync(path)).toBe(false);
    expect(db.prepare("SELECT 1 FROM worktrees").get()).toBeUndefined();
  });

  it("keeps it when the worktree moved past the merged head, or has uncommitted work", async () => {
    const { db, merged } = setup();
    const ahead = merged("ahead");
    git(ahead.path, "commit", "-q", "--allow-empty", "-m", "more");
    const dirty = merged("dirty");
    writeFileSync(join(dirty.path, "work.txt"), "unsaved");
    const heads: Record<string, string> = { ahead: ahead.head, dirty: dirty.head };
    const read = async (branch: string) => ({ merged: true, head: heads[branch] ?? null });
    // The rule alone: with the save on, both would be pushed to their branch first, then go
    expect(await sweepMergedWorktrees(db, NOW, read, undefined, false, [root])).toBe(0);
    expect(existsSync(ahead.path) && existsSync(dirty.path)).toBe(true);
  });

  it("never asks for a session that can still resume, and asks an open PR again only hours later", async () => {
    const { db, merged } = setup();
    merged("resumable", { archived: false });
    const open = merged("open");
    const read = vi.fn(async () => ({ merged: false, head: open.head }));
    expect(await sweepMergedWorktrees(db, NOW, read)).toBe(0);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith("open", open.path);
    await sweepMergedWorktrees(db, NOW + 60_000, read);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("leaves a race waiting for its pick", async () => {
    const { db, merged } = setup();
    const { head } = merged("racer");
    // Status 'running' by default: a race in progress
    createParallelRun(db, {
      projectId: "p1",
      taskDescription: "t",
      cliTypes: ["claude-code"],
      agentIds: ["racer"],
    });
    const read = vi.fn(async () => ({ merged: true, head }));
    expect(await sweepMergedWorktrees(db, NOW, read, undefined, false, [root])).toBe(0);
    expect(read).not.toHaveBeenCalled();
  });

  it("asks again next run after no answer, and only hours later after one", async () => {
    const { db, merged } = setup();
    merged("flaky");
    const read = vi.fn(async () => null);
    await sweepMergedWorktrees(db, NOW, read);
    await sweepMergedWorktrees(db, NOW + 60_000, read);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("asks nothing while gh polls are paused", async () => {
    const { db, merged } = setup();
    merged("paused-case");
    pace.now = "paused";
    const read = vi.fn();
    expect(await sweepMergedWorktrees(db, NOW, read)).toBe(0);
    expect(read).not.toHaveBeenCalled();
  });
});

describe("parseMergedPr", () => {
  it("reads state and head; anything else is no answer", () => {
    expect(parseMergedPr('{"state":"MERGED","headRefOid":"abc"}')).toEqual({
      merged: true,
      head: "abc",
    });
    expect(parseMergedPr('{"state":"OPEN","headRefOid":"abc"}')?.merged).toBe(false);
    expect(parseMergedPr("not json")).toBeNull();
  });
});
