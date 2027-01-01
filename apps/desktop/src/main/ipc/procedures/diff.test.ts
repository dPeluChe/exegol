import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "libsql";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runMigrations } from "../../db/migrations";
import { createProject, createWorktree } from "../../db/queries";

vi.mock("../../agents/spawn-env", () => ({ coreRust: null }));

const { diffRouter } = await import("./diff");

describe("the Git pane's changes", () => {
  let root: string;
  let repo: string;
  let projectId: string;
  let db: Database.Database;
  let caller: ReturnType<typeof diffRouter.createCaller>;
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf-8" }).trim();
  const makeRepo = (name: string) => {
    const dir = join(root, name);
    mkdirSync(dir);
    git(dir, "init", "-q", "-b", "main");
    git(dir, "config", "user.name", "t");
    git(dir, "config", "user.email", "t@t.dev");
    git(dir, "config", "commit.gpgsign", "false");
    writeFileSync(join(dir, "a.txt"), "one\n");
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", "first");
    return dir;
  };
  const staged = (cwd: string) => git(cwd, "diff", "--cached", "--name-only");

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "exegol-diff-"));
    repo = makeRepo("repo");
    db = new Database(":memory:");
    runMigrations(db);
    projectId = createProject(db, {
      name: "p",
      path: repo,
      gitRemote: null,
      defaultBranch: "main",
    }).id;
    caller = diffRouter.createCaller({ db } as never);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }));

  it("stages and unstages only the files named, and every file with none", async () => {
    writeFileSync(join(repo, "b.txt"), "b");
    writeFileSync(join(repo, "-c.txt"), "a name that looks like a flag");
    await caller.stage({ projectId, files: ["-c.txt"] });
    expect(staged(repo)).toBe("-c.txt");
    await caller.unstage({ projectId, files: ["-c.txt"] });
    expect(staged(repo)).toBe("");
    await caller.stage({ projectId });
    expect(staged(repo).split("\n")).toEqual(["-c.txt", "b.txt"]);
  });

  it("commits what was staged, or everything when asked", async () => {
    writeFileSync(join(repo, "a.txt"), "two\n");
    writeFileSync(join(repo, "b.txt"), "b");
    await caller.stage({ projectId, files: ["a.txt"] });
    await caller.commit({ projectId, message: "only a" });
    expect(git(repo, "status", "--porcelain")).toBe("?? b.txt");
    await caller.commit({ projectId, message: "the rest", stageAll: true });
    expect(git(repo, "log", "--format=%s")).toBe("the rest\nonly a\nfirst");
  });

  it("keeps the lock of a git that is running", async () => {
    writeFileSync(join(repo, "b.txt"), "b");
    writeFileSync(join(repo, ".git", "index.lock"), "");
    await expect(caller.commit({ projectId, message: "x", stageAll: true })).rejects.toThrow();
    expect(git(repo, "log", "--format=%s")).toBe("first");
  });

  it("works in a nested repo, in a worktree kept elsewhere, and in no other folder", async () => {
    const outside = makeRepo("outside");
    const nested = join(repo, "nested");
    git(root, "clone", "-q", outside, nested);
    writeFileSync(join(nested, "n.txt"), "n");
    await caller.stage({ projectId, pathOverride: nested });
    expect(staged(nested)).toBe("n.txt");

    const worktree = join(root, "elsewhere");
    git(repo, "worktree", "add", "-q", "-b", "side", worktree);
    createWorktree(db, { projectId, agentId: null, path: worktree, branchName: "side" });
    writeFileSync(join(worktree, "w.txt"), "w");
    await caller.stage({ projectId, pathOverride: worktree });
    expect(staged(worktree)).toBe("w.txt");

    writeFileSync(join(outside, "b.txt"), "b");
    const there = { projectId, pathOverride: outside };
    const calls = [
      () => caller.stage(there),
      () => caller.unstage(there),
      () => caller.commit({ ...there, message: "x", stageAll: true }),
      () => caller.push(there),
      () => caller.status(there),
      () => caller.projectDiff(there),
      () => caller.stagedDiff(there),
      () => caller.reviewSummary(there),
      () => caller.branch(there),
      () => caller.gitState(there),
      () => caller.suggestCommitMessage(there),
      () => caller.createPullRequest(there),
      () => caller.mergePullRequest(there),
    ];
    for (const call of calls) await expect(call()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(git(outside, "status", "--porcelain")).toBe("?? b.txt");
  });
});
