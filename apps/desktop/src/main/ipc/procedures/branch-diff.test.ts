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
    const { base, diff } = await branchDiff(dir);
    expect(base).toBe("origin/main");
    expect(diff).toContain("b/b.txt");
    expect(diff).toContain("a changed");
  });

  it("falls back to a local main with no remote, and says when nothing is over it", async () => {
    const dir = repo(false);
    expect(await branchDiff(dir)).toEqual({ base: "main", diff: "" });
  });
});
