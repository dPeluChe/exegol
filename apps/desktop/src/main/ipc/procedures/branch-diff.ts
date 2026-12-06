import { execFileAsync } from "../../lib/exec-file";
import { runGitDiff } from "./diff-helpers";

export interface BranchDiff {
  /** What it is compared with, as git names it (origin/main), or null with no base found */
  base: string | null;
  diff: string;
}

const git = async (cwd: string, args: string[]): Promise<string | null> => {
  try {
    return (await execFileAsync("git", args, { cwd })).stdout.trim() || null;
  } catch {
    return null;
  }
};

/** The remote's default branch, else origin/main or origin/master, else a local main/master */
async function baseRef(cwd: string): Promise<string | null> {
  const head = await git(cwd, ["rev-parse", "--abbrev-ref", "origin/HEAD"]);
  if (head && head !== "origin/HEAD") return head;
  for (const ref of ["origin/main", "origin/master", "main", "master"]) {
    if (await git(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])) return ref;
  }
  return null;
}

/** Everything the branch holds over its base: its commits since the fork point plus what is not
 *  committed yet (tracked files), so a PR's progress shows before it is pushed */
export async function branchDiff(cwd: string): Promise<BranchDiff> {
  const base = await baseRef(cwd);
  if (!base) return { base: null, diff: "" };
  const fork = await git(cwd, ["merge-base", "HEAD", base]);
  if (!fork) return { base, diff: "" };
  return {
    base,
    diff: await runGitDiff(cwd, ["--no-ext-diff", "--no-textconv", "--unified=3", fork]),
  };
}
