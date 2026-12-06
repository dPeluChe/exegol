import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { branchDiff } from "./branch-diff";

const ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
};
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, env: ENV, encoding: "utf-8", stdio: "pipe" });

let root = "";
afterEach(() => rmSync(root, { recursive: true, force: true }));

function repo(withRemote: boolean) {
  root = realpathSync(mkdtempSync(join(tmpdir(), "exegol-branch-diff-")));
  const dir = join(root, "repo");
  git(root, "init", "-q", "-b", "main", dir);
  writeFileSync(join(dir, "a.txt"), "a\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "a");
  if (withRemote) {
    git(root, "init", "-q", "--bare", join(root, "origin.git"));
    git(dir, "remote", "add", "origin", join(root, "origin.git"));
    git(dir, "push", "-q", "origin", "main");
  }
  return dir;
}

describe("branchDiff", () => {
  it("holds the branch's commits and its uncommitted edits over the remote main", async () => {
    const dir = repo(true);
    git(dir, "checkout", "-q", "-b", "feat");
    writeFileSync(join(dir, "b.txt"), "b\n");
    git(dir, "add", ".");
    git(dir, "commit", "-q", "-m", "b");
    writeFileSync(join(dir, "a.txt"), "a changed\n");
    const { base, files, diff } = await branchDiff(dir, { patch: true });
    expect(base).toBe("origin/main");
    expect(files).toBe(2);
    expect(diff).toContain("b/b.txt");
    expect(diff).toContain("a changed");
    expect((await branchDiff(dir)).diff).toBe("");
  });

  it("compares with the PR's base when it has one", async () => {
    const dir = repo(true);
    git(dir, "checkout", "-q", "-b", "release");
    writeFileSync(join(dir, "r.txt"), "r\n");
    git(dir, "add", ".");
    git(dir, "commit", "-q", "-m", "r");
    git(dir, "push", "-q", "origin", "release");
    git(dir, "checkout", "-q", "-b", "fix");
    writeFileSync(join(dir, "f.txt"), "f\n");
    git(dir, "add", ".");
    git(dir, "commit", "-q", "-m", "f");
    expect(await branchDiff(dir, { prBase: "release" })).toMatchObject({
      base: "origin/release",
      files: 1,
    });
    expect((await branchDiff(dir, { prBase: "--output=x" })).base).toBe("origin/main");
  });

  it("says so when there is no common history, never an empty diff", async () => {
    const dir = repo(true);
    git(dir, "checkout", "-q", "--orphan", "lone");
    writeFileSync(join(dir, "z.txt"), "z\n");
    git(dir, "add", ".");
    git(dir, "commit", "-q", "-m", "z");
    expect((await branchDiff(dir)).problem).toMatch(/No common history/);
  });

  it("falls back to a local main with no remote, and says when nothing is over it", async () => {
    const dir = repo(false);
    expect(await branchDiff(dir)).toEqual({ base: "main", files: 0, diff: "" });
  });
});
