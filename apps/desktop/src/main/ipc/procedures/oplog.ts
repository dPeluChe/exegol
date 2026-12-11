import { isUnderPath, LIVE_STATUSES, samePath } from "@exegol/shared";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { coreRust } from "../../agents/spawn-env";
import { latestTurn, turnDiff, undoLatestTurn } from "../../agents/turn-snapshots";
import { removingWorktrees } from "../../agents/worktrees";
import { createOplogEntry, getAgent, listAgentOplog, listProjectOplog } from "../../db/queries";
import { listLiveAgentFolderRows } from "../../db/queries/agent-live";
import { runNative } from "../../lib/concurrency";
import { logger } from "../../lib/logger";
import { publicProcedure, router } from "../trpc";
import { invalidateProjectDiff } from "./diff-helpers";

// ─── Router ─────────────────────────────────────────────────────────────────

export const oplogRouter = router({
  /** List oplog entries for a project */
  listProject: publicProcedure
    .input(z.object({ projectId: z.string(), limit: z.number().default(100) }))
    .query(({ ctx, input }) => {
      return listProjectOplog(ctx.db, input.projectId, input.limit);
    }),

  /** List oplog entries for a specific agent */
  listAgent: publicProcedure.input(z.object({ agentId: z.string() })).query(({ ctx, input }) => {
    return listAgentOplog(ctx.db, input.agentId);
  }),

  /** Undo an operation by reverting to ref_before.
   *  Creates a new "revert" commit — never force-pushes.
   */
  undo: publicProcedure
    .input(z.object({ oplogId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const rust = coreRust;
      if (!rust) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Rust native module not available — cannot undo",
        });
      }

      const entry = ctx.db.prepare("SELECT * FROM oplog WHERE id = ?").get(input.oplogId) as
        | Record<string, unknown>
        | undefined;

      if (!entry) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Oplog entry not found" });
      }

      const refBefore = entry.ref_before as string | null;
      if (!refBefore) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "No ref_before recorded — cannot undo this operation",
        });
      }

      // Resolve project path
      const projectId = entry.project_id as string;
      const project = ctx.db.prepare("SELECT path FROM projects WHERE id = ?").get(projectId) as
        | { path: string }
        | undefined;

      if (!project) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Project not found" });
      }

      // revertToSnapshot force-checks-out project.path: refuse every case where that destroys work
      if (entry.operation === "worktree_create") {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Worktree creation can't be undone here",
        });
      }
      if (getAgent(ctx.db, entry.agent_id as string)?.worktreeId) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "This agent worked in a worktree; undo would rewrite the main checkout",
        });
      }
      if (await runNative(() => rust.worktreeHasChangesAsync(project.path))) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Uncommitted changes in the project; commit or stash them before undoing",
        });
      }
      const snapshotBefore = rust.getRepoSnapshot(project.path);
      const refAfter = entry.ref_after as string | null;
      if (refAfter && snapshotBefore.headSha !== refAfter) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "HEAD moved since this operation; undoing it would drop later commits",
        });
      }

      // Perform the revert
      const newSha = await runNative(() => rust.revertToSnapshotAsync(project.path, refBefore));

      invalidateProjectDiff(projectId);

      // Record the revert in oplog
      const revertEntry = createOplogEntry(ctx.db, {
        agentId: entry.agent_id as string,
        projectId,
        operation: "revert",
        refBefore: snapshotBefore.headSha,
        refAfter: newSha,
        description: `Reverted to ${refBefore.slice(0, 8)}`,
      });

      logger.info("[Oplog] Undo completed:", {
        oplogId: input.oplogId,
        revertedTo: refBefore.slice(0, 8),
        newCommit: newSha.slice(0, 8),
      });

      return revertEntry;
    }),

  // ─── Oplog v2 (T129) — hidden-ref turn snapshots. Git is the source of
  // truth here: no parallel DB table, just read/write the hidden ref chain.

  /** List turn snapshots straight off the project's hidden oplog chain. */
  listSnapshots: publicProcedure
    .input(z.object({ projectId: z.string(), limit: z.number().default(200) }))
    .query(async ({ ctx, input }) => {
      const rust = coreRust;
      if (!rust) return [];

      const project = ctx.db
        .prepare("SELECT path FROM projects WHERE id = ?")
        .get(input.projectId) as { path: string } | undefined;
      if (!project) return [];

      try {
        return await runNative(() => rust.listOplogSnapshotsAsync(project.path, input.limit));
      } catch (err) {
        logger.warn("[Oplog] Failed to list turn snapshots:", err);
        return [];
      }
    }),

  /** Restore the worktree to a turn snapshot's tree via a new HEAD commit
   *  (never force-pushes, same semantics as the v1 `undo` mutation above). */
  restoreSnapshot: publicProcedure
    .input(z.object({ projectId: z.string(), sha: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const rust = coreRust;
      if (!rust) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Rust native module not available — cannot restore snapshot",
        });
      }

      const project = ctx.db
        .prepare("SELECT path FROM projects WHERE id = ?")
        .get(input.projectId) as { path: string } | undefined;
      if (!project) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Project not found" });
      }

      const newSha = await runNative(() => rust.restoreOplogSnapshotAsync(project.path, input.sha));
      invalidateProjectDiff(input.projectId);
      logger.info("[Oplog] Restored turn snapshot:", {
        sha: input.sha.slice(0, 8),
        newCommit: newSha.slice(0, 8),
      });
      return newSha;
    }),

  // ─── T200.5: an interactive agent's turns (kept in main, by agent id) ───

  /** The newest turn of this agent that changed files, and whether it is in a turn now */
  latestTurn: publicProcedure
    .input(z.object({ agentId: z.string() }))
    .query(({ input }) => latestTurn(input.agentId)),

  /** Unified diff of one turn: its start snapshot against its end */
  turnDiff: publicProcedure
    .input(z.object({ agentId: z.string(), turnIndex: z.number().int() }))
    .query(async ({ input }) => {
      try {
        return await turnDiff(input.agentId, input.turnIndex);
      } catch (err) {
        throw new TRPCError({ code: "NOT_FOUND", message: (err as Error).message });
      }
    }),

  /** Undo turn: put back the newest turn's files that nobody edited since */
  undoTurn: publicProcedure
    .input(z.object({ agentId: z.string(), turnIndex: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      const agent = getAgent(ctx.db, input.agentId);
      const ended = !agent || !LIVE_STATUSES.has(agent.status);
      const overlaps = (a: string, b: string) =>
        samePath(a, b) || isUnderPath(a, b) || isUnderPath(b, a);
      const blocked = (root: string) => {
        if ([...removingWorktrees].some((p) => overlaps(p, root))) {
          return "Its worktree is being saved or removed; try again in a moment";
        }
        // A closed session's checkout may now be another live session's: never undo under it
        const other =
          ended &&
          listLiveAgentFolderRows(ctx.db).some(
            (r) => r.id !== input.agentId && !!r.cwd && overlaps(r.cwd, root),
          );
        return other ? "Another open session works in this folder; nothing was changed" : null;
      };
      try {
        const result = await undoLatestTurn(input.agentId, input.turnIndex, { ended, blocked });
        invalidateProjectDiff(result.projectId);
        return result;
      } catch (err) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: (err as Error).message });
      }
    }),
});
