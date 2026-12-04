import type Database from "libsql";
import {
  clearAgentWorktree,
  removeWorktree as dbRemoveWorktree,
  getAgent,
  getWorktreeByAgentId,
} from "../db/queries";
import { countLiveAgentsInWorktree } from "../db/queries/agent-live";
import { getAppSettings } from "../db/queries/settings";
import { invalidateProjectDiff } from "../ipc/procedures/diff-helpers";
import { runNative } from "../lib/concurrency";
import { logger } from "../lib/logger";
import { moveAsideAndDelete } from "../lib/worktree-safety";
import { loadLifecycleConfig, runLifecycleScript } from "../lifecycle/loader";
import { coreRust } from "./spawn-env";
import { announceSave, saveWorktreeWork } from "./worktree-save";
import { getWorktreeName, removingWorktrees, WORKTREE_ROOTS } from "./worktrees";

export interface WorktreeRecord {
  dbId: string;
  worktreeName: string;
  worktreePath: string;
  repoPath: string;
}

export function hydrateTrackedWorktree(
  db: Database.Database,
  agentId: string,
  worktrees: Map<string, WorktreeRecord>,
): void {
  if (worktrees.has(agentId)) return;
  const wt = getWorktreeByAgentId(db, agentId);
  if (!wt) return;

  const project = db.prepare("SELECT path FROM projects WHERE id = ?").get(wt.projectId) as
    | { path: string }
    | undefined;
  if (!project) return;

  worktrees.set(agentId, {
    dbId: wt.id,
    worktreeName: getWorktreeName(wt.branchName),
    worktreePath: wt.path,
    repoPath: wt.repoPath ?? project.path,
  });
}

/** Stopped to be resumed later (idle sweep): its worktree stays as it is, unsaved and in place */
const keepOnExit = new Set<string>();

export function keepWorktreeOnExit(agentId: string): void {
  keepOnExit.add(agentId);
}

export async function cleanupWorktree(
  db: Database.Database,
  agentId: string,
  worktrees: Map<string, WorktreeRecord>,
): Promise<void> {
  if (keepOnExit.delete(agentId)) {
    worktrees.delete(agentId);
    return;
  }
  hydrateTrackedWorktree(db, agentId, worktrees);
  const wt = worktrees.get(agentId);
  const rust = coreRust;
  if (!wt || !rust) return;
  // A shell only borrows a worktree and its row is deleted on close (agents are archived, so no
  // row means a shell): it never saves or removes it; the daily sweep handles a real orphan
  const agent = getAgent(db, agentId);
  if (!agent || agent.cliType === "shell") {
    worktrees.delete(agentId);
    return;
  }
  // findReusableWorktree lets agents share a branch's worktree; never pull it out from under one
  if (countLiveAgentsInWorktree(db, wt.dbId, agentId) > 0) {
    logger.info(`[AgentManager] Worktree '${wt.worktreeName}' still in use — keeping it`);
    worktrees.delete(agentId);
    return;
  }
  // Out of spawn's reach from the first await: a spawn reusing this tree meanwhile would lose it
  removingWorktrees.add(wt.worktreePath);
  try {
    if (getAppSettings(db).saveWorktreeWork) {
      const alias = agent.alias || agent.cliType;
      const outcome = await saveWorktreeWork({
        dir: wt.worktreePath,
        expectedBranch: getWorktreeByAgentId(db, agentId)?.branchName ?? null,
        alias,
      });
      // The save commits and pushes: a Git pane on this worktree must not show the old state
      invalidateProjectDiff(agent.projectId);
      announceSave(outcome, { alias, agentId, projectId: agent.projectId });
      // Not saved (push failed, secret, hook...): the worktree is the only copy, keep it
      if (outcome.status === "refused") {
        worktrees.delete(agentId);
        return;
      }
    }
    const hasChanges = () => runNative(() => rust.worktreeHasChangesAsync(wt.worktreePath));
    if (await hasChanges()) {
      logger.info(`[AgentManager] Worktree '${wt.worktreeName}' has changes — keeping it`);
    } else {
      // Lifecycle: run teardown script before removing worktree (T91)
      const lifecycle = loadLifecycleConfig(wt.repoPath, "teardown");
      if (lifecycle?.teardown) {
        try {
          await runLifecycleScript(lifecycle.teardown, wt.worktreePath, "teardown");
        } catch {
          /* Non-fatal: proceed with cleanup even if teardown fails */
        }
      }
      // Checked again right before it goes: a session or the teardown may have touched it
      if (countLiveAgentsInWorktree(db, wt.dbId, agentId) > 0 || (await hasChanges())) {
        logger.info(`[AgentManager] Worktree '${wt.worktreeName}' in use or changed — keeping it`);
      } else {
        await moveAsideAndDelete(wt.repoPath, wt.worktreePath, Object.values(WORKTREE_ROOTS));
        dbRemoveWorktree(db, wt.dbId);
        clearAgentWorktree(db, agentId);
        logger.info(`[AgentManager] Cleaned up empty worktree '${wt.worktreeName}'`);
      }
    }
  } catch (err) {
    logger.error(`[AgentManager] Failed to clean up worktree '${wt.worktreeName}':`, err);
  } finally {
    removingWorktrees.delete(wt.worktreePath);
  }
  worktrees.delete(agentId);
}
