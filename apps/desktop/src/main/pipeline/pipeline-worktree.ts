import { basename } from "node:path";
import type { PipelineRun } from "@exegol/shared";
import type Database from "libsql";
import { coreRust, slugifyBranchName } from "../agents/spawn-env";
import { createManagedWorktree, removeManagedWorktree } from "../agents/worktrees";
import { getProject } from "../db/queries";
import { runNative } from "../lib/concurrency";
import { logger } from "../lib/logger";

/** One worktree for the whole run; null (the project's folder is used) when it cannot be made */
export function createPipelineWorktree(
  db: Database.Database,
  projectId: string,
  task: string,
): { path: string; branchName: string } | null {
  const project = coreRust ? getProject(db, projectId) : null;
  if (!project) return null;
  try {
    const branch = `pipeline/${slugifyBranchName(task)}`;
    const { path, branchName } = createManagedWorktree(
      project.path,
      project.name,
      branch,
      "pipelines",
    );
    logger.info("[Pipeline] Created shared worktree:", { path });
    return { path, branchName };
  } catch (err) {
    logger.warn("[Pipeline] Failed to create worktree, using project root:", err);
    return null;
  }
}

export async function cleanupPipelineWorktree(
  db: Database.Database,
  run: PipelineRun,
): Promise<void> {
  const rust = coreRust;
  const worktreePath = run.worktreePath;
  if (!worktreePath || !rust) return;
  try {
    const hasChanges = await runNative(() => rust.worktreeHasChangesAsync(worktreePath));
    if (hasChanges) {
      logger.info("[Pipeline] Worktree has changes — keeping for manual review:", {
        path: worktreePath,
      });
      return;
    }
    const project = getProject(db, run.projectId);
    if (project) {
      const wtName = basename(worktreePath);
      removeManagedWorktree(project.path, wtName, worktreePath, false);
      logger.info("[Pipeline] Cleaned up worktree after completion");
    }
  } catch {
    /* Non-fatal */
  }
}
