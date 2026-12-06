import { execFileAsync } from "../../lib/exec-file";
import { runGitDiff } from "./diff-helpers";

export interface BranchDiff {
  /** What it is compared with, as git names it (origin/main), or null with no base found */
  base: string | null;
  /** Files over the base; the patch only when asked */
  files: number;
  diff: string;
  /** Why nothing could be compared, said instead of an empty diff */
  problem?: string;
}

const git = async (cwd: string, args: string[]): Promise<string | null> => {
  try {
    return (await execFileAsync("git", args, { cwd })).stdout.trim() || null;
  } catch {
    return null;
  }
};

/** A plain branch name, never an option or a range */
const BRANCH_NAME = /^[A-Za-z0-9._/-]{1,200}$/;

/** The PR's base when known, else the remote's default branch, origin/main or master, a local one */
async function baseRef(cwd: string, prBase?: string): Promise<string | null> {
  const tried =
    prBase && BRANCH_NAME.test(prBase) && !prBase.startsWith("-") ? [`origin/${prBase}`] : [];
  const head = await git(cwd, ["rev-parse", "--abbrev-ref", "origin/HEAD"]);
  if (head && head !== "origin/HEAD") tried.push(head);
  tried.push("origin/main", "origin/master", "main", "master");
  for (const ref of tried) {
    if (await git(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])) return ref;
  }
  return null;
}

/** Everything the branch holds over its base: its commits since the fork point plus uncommitted
 *  edits to tracked files (new untracked files are not in it). The count costs one name-only diff */
export async function branchDiff(
  cwd: string,
  opts: { prBase?: string; patch?: boolean } = {},
): Promise<BranchDiff> {
  const base = await baseRef(cwd, opts.prBase);
  if (!base) return { base: null, files: 0, diff: "", problem: "No base branch found" };
  const fork = await git(cwd, ["merge-base", "HEAD", base]);
  if (!fork) {
    return { base, files: 0, diff: "", problem: `No common history with ${base} (shallow clone?)` };
  }
  const names = await runGitDiff(cwd, ["--name-only", fork]);
  const files = names.split("\n").filter(Boolean).length;
  const diff =
    opts.patch && files > 0
      ? await runGitDiff(cwd, ["--no-ext-diff", "--no-textconv", "--unified=3", fork])
      : "";
  return { base, files, diff };
}
