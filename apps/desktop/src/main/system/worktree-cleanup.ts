import type { WorktreeCleanupRow, WorktreesHeavyEvent } from "@exegol/shared";
import type Database from "libsql";
import { WORKTREE_ROOTS } from "../agents/worktrees";
import { removeWorktree as dbRemoveWorktree } from "../db/queries";
import { countLiveAgentsInWorktree } from "../db/queries/agent-live";
import { mapWithConcurrency } from "../lib/concurrency";
import {
  type GitRunner,
  isLockedOrUnknown,
  repoOf,
  runGit,
  worktreeSafety,
} from "../lib/worktree-safety";
import { worktreeSizes } from "./storage";
import { projectRepoKeys, removeIfSafe } from "./worktree-housekeeping";
import { closedWorktrees } from "./worktree-merged-sweep";

const GB = 1024 ** 3;
/** What the last preview showed as safe: a cleanup removes nothing else */
let previewedSafe = new Set<string>();

/** Closed sessions' worktrees with their size and whether the safety rule lets one go */
export async function worktreeCleanupPreview(
  db: Database.Database,
  git: GitRunner = runGit,
  measure?: (path: string) => Promise<number | null>,
): Promise<WorktreeCleanupRow[]> {
  const rows = closedWorktrees(db);
  const sizes = await worktreeSizes(rows, measure);
  const verdicts = await mapWithConcurrency(rows, 4, async (row) => {
    const repo = repoOf(row.path);
    if (!repo || (await isLockedOrUnknown(repo, row.path, git))) {
      return { removable: false, reason: "locked or not a checkout" };
    }
    return worktreeSafety(row.path, git);
  });
  previewedSafe = new Set(rows.filter((_, i) => verdicts[i]?.removable).map((r) => r.id));
  return rows.map((row, i) => ({
    id: row.id,
    projectName: row.project_name,
    branchName: row.branch_name,
    bytes: sizes[row.id] ?? null,
    removable: verdicts[i]?.removable ?? false,
    reason: verdicts[i]?.reason ?? "git check failed",
  }));
}

/** Removes the asked ones the last preview showed as safe, still closed and still passing the
 *  rule; the rest stay */
export async function cleanSafeWorktrees(
  db: Database.Database,
  ids: readonly string[],
  git: GitRunner = runGit,
  roots: readonly string[] = Object.values(WORKTREE_ROOTS),
): Promise<{ removed: number; kept: number }> {
  const asked = new Set(ids.filter((id) => previewedSafe.has(id)));
  const repos = projectRepoKeys(db);
  let removed = 0;
  for (const row of closedWorktrees(db)) {
    if (!asked.has(row.id)) continue;
    const free = () =>
      countLiveAgentsInWorktree(db, row.id) === 0 && closedWorktrees(db, row.id).length > 0;
    if (await removeIfSafe(row.path, roots, repos, free, git, null)) {
      dbRemoveWorktree(db, row.id);
      removed++;
    }
  }
  return { removed, kept: ids.length - removed };
}

/** The daily check: closed sessions' worktrees over `warnGb` in all, or null */
export async function heavyWorktrees(
  db: Database.Database,
  warnGb: number,
  measure?: (path: string) => Promise<number | null>,
): Promise<WorktreesHeavyEvent | null> {
  if (warnGb <= 0) return null;
  const rows = closedWorktrees(db);
  if (rows.length === 0) return null;
  const sizes = await worktreeSizes(rows, measure);
  const bytes = Object.values(sizes).reduce<number>((sum, b) => sum + (b ?? 0), 0);
  return bytes > warnGb * GB ? { bytes, count: rows.length } : null;
}
