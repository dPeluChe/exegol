import { existsSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { getProject } from "../../db/queries";
import { runNative } from "../../lib/concurrency";
import { TimeoutError, TransientError, withRetry } from "../../lib/errors";
import { execFileAsync } from "../../lib/exec-file";
import { remoteWebUrl } from "../../lib/remote-web-url";
import { publicProcedure, router } from "../trpc";
import { branchDiff, sessionFolder } from "./branch-diff-folder";
import { aiProcedures } from "./diff-ai";
import {
  coreRust,
  diffCache,
  gitErrorSummary,
  invalidateProjectDiff,
  resolveProjectPath,
  runGit,
  runGitDiff,
} from "./diff-helpers";
import { prProcedures } from "./diff-pr";
import { buildReviewSummary } from "./diff-review";
import { buildGitState } from "./diff-state";
import { readGitStatus } from "./git-status";

// Network failure phrases in git stderr — only these are safe to retry;
// rejections (non-fast-forward, auth, no-upstream) must fail immediately.
const GIT_NETWORK_ERRORS = [
  "could not resolve host",
  "unable to access",
  "connection refused",
  "connection timed out",
  "connection reset",
  "network is unreachable",
  "early eof",
  "remote end hung up",
];

async function runGitPush(cwd: string, args: string[]): Promise<string> {
  return withRetry(
    async () => {
      try {
        const { stdout } = await execFileAsync("git", args, { cwd, timeout: 30_000 });
        return stdout;
      } catch (err) {
        const e = err as Error & { killed?: boolean };
        const msg = (e.message ?? String(err)).toLowerCase();
        if (e.killed) throw new TimeoutError(`git ${args[0]} timed out`, err);
        if (GIT_NETWORK_ERRORS.some((phrase) => msg.includes(phrase))) {
          throw new TransientError(`git ${args[0]} network failure`, "GIT_NETWORK", err);
        }
        throw err;
      }
    },
    { label: "diff.push", maxRetries: 2 },
  );
}

/** Push, setting the upstream for a new branch */
async function push(cwd: string): Promise<{ output: string }> {
  try {
    const stdout = await runGitPush(cwd, ["push"]);
    return { output: stdout.trim() };
  } catch (err) {
    // If no upstream, auto-set it and retry
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("no upstream branch") || msg.includes("has no upstream")) {
      const { stdout: branch } = await execFileAsync("git", ["branch", "--show-current"], {
        cwd,
      });
      const out = await runGitPush(cwd, ["push", "--set-upstream", "origin", branch.trim()]).catch(
        (e) => {
          throw new Error(gitErrorSummary((e as Error).cause ?? e));
        },
      );
      return { output: out.trim() || "Pushed with upstream set" };
    }
    throw new Error(gitErrorSummary((err as Error).cause ?? err));
  }
}

// ─── Router ─────────────────────────────────────────────────────────────────

export const diffRouter = router({
  /** T177: branches a worktree can be cut from. Current branch first — it is
   *  what the user is looking at and the base they usually mean. */
  listBranches: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .query(async ({ ctx, input }) => {
      const cwd = resolveProjectPath(ctx.db, input.projectId);
      const [current, all] = await Promise.all([
        execFileAsync("git", ["branch", "--show-current"], { cwd })
          .then((r) => r.stdout.trim())
          .catch(() => ""),
        execFileAsync(
          "git",
          ["for-each-ref", "--format=%(refname:short)", "--sort=-committerdate", "refs/heads"],
          { cwd },
        )
          .then((r) =>
            r.stdout
              .split("\n")
              .map((b) => b.trim())
              .filter(Boolean),
          )
          .catch(() => [] as string[]),
      ]);
      return { current, branches: [current, ...all.filter((b) => b !== current)].filter(Boolean) };
    }),

  /** Structured diff via Rust git2 — returns FileDiff[] */
  structuredDiff: publicProcedure
    .input(z.object({ projectId: z.string(), staged: z.boolean().default(false) }))
    .query(async ({ ctx, input }) => {
      const projectPath = resolveProjectPath(ctx.db, input.projectId);
      if (!coreRust) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Rust native module not available for structured diff",
        });
      }
      const rust = coreRust;
      const key = `${input.projectId}|structured|${input.staged}|`;
      return diffCache.getOrCompute(key, () =>
        runNative(() => rust.getDiffAsync(projectPath, input.staged)),
      );
    }),

  /** Legacy string diff — kept for backward compat, prefers Rust when available */
  projectDiff: publicProcedure
    .input(z.object({ projectId: z.string(), pathOverride: z.string().optional() }))
    .query(async ({ ctx, input }) => {
      const projectPath = input.pathOverride || resolveProjectPath(ctx.db, input.projectId);
      const key = `${input.projectId}|project|false|${input.pathOverride ?? ""}`;
      return diffCache.getOrCompute(key, async () => {
        if (coreRust) {
          try {
            const rust = coreRust;
            return await runNative(() => rust.getWorktreeDiffAsync(projectPath));
          } catch {
            // Fall through to CLI
          }
        }
        // Gap vs Rust: git diff cannot list untracked files without touching the index
        return runGitDiff(projectPath, ["--unified=3"]);
      });
    }),

  /** The session's branch against its base (the repo's default branch): the PR so far */
  branchDiff: publicProcedure
    .input(
      z.object({
        projectId: z.string(),
        agentId: z.string().optional(),
        prBase: z.string().max(200).optional(),
        patch: z.boolean().default(false),
      }),
    )
    .query(({ ctx, input }) => {
      const cwd = sessionFolder(ctx.db, input.projectId, input.agentId);
      const key = `${input.projectId}|branch|${cwd}|${input.prBase ?? ""}|${input.patch}`;
      return diffCache.getOrCompute(key, () =>
        branchDiff(cwd, { prBase: input.prBase, patch: input.patch }),
      );
    }),

  /** Legacy staged diff */
  stagedDiff: publicProcedure
    .input(z.object({ projectId: z.string(), pathOverride: z.string().optional() }))
    .query(async ({ ctx, input }) => {
      const projectPath = input.pathOverride || resolveProjectPath(ctx.db, input.projectId);
      const key = `${input.projectId}|staged|true|${input.pathOverride ?? ""}`;
      return diffCache.getOrCompute(key, async () =>
        runGitDiff(projectPath, ["--cached", "--find-renames", "--unified=3"]),
      );
    }),

  /** Git status: list changed files with their staging state */
  status: publicProcedure
    .input(z.object({ projectId: z.string(), pathOverride: z.string().optional() }))
    .query(async ({ ctx, input }) => {
      const cwd = input.pathOverride || resolveProjectPath(ctx.db, input.projectId);
      return readGitStatus(cwd).catch(() => []);
    }),

  /** Stage specific files or all */
  stage: publicProcedure
    .input(
      z.object({
        projectId: z.string(),
        files: z.array(z.string()).optional(),
        pathOverride: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const cwd = input.pathOverride || resolveProjectPath(ctx.db, input.projectId);
      const args =
        input.files && input.files.length > 0 ? ["add", "--", ...input.files] : ["add", "-A"];
      await runGit(cwd, args).finally(() => invalidateProjectDiff(input.projectId));
      return { success: true };
    }),

  /** Unstage specific files or all */
  unstage: publicProcedure
    .input(
      z.object({
        projectId: z.string(),
        files: z.array(z.string()).optional(),
        pathOverride: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const cwd = input.pathOverride || resolveProjectPath(ctx.db, input.projectId);
      const args =
        input.files && input.files.length > 0
          ? ["reset", "-q", "HEAD", "--", ...input.files]
          : ["reset", "-q", "HEAD"];
      await runGit(cwd, args).finally(() => invalidateProjectDiff(input.projectId));
      return { success: true };
    }),

  /** Commit staged changes (auto-stages all if nothing staged) */
  commit: publicProcedure
    .input(
      z.object({
        projectId: z.string(),
        message: z.string().min(1),
        pathOverride: z.string().optional(),
        stageAll: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const cwd = input.pathOverride || resolveProjectPath(ctx.db, input.projectId);
      // Only a lock nobody has touched for a minute is stale; an agent's live git op holds a fresh one
      const lockPath = join(cwd, ".git", "index.lock");
      if (existsSync(lockPath) && Date.now() - statSync(lockPath).mtimeMs > 60_000) {
        try {
          unlinkSync(lockPath);
        } catch {
          /* */
        }
      }
      try {
        // Stage all if requested (avoids race condition from separate stage+commit calls)
        if (input.stageAll) {
          await runGit(cwd, ["add", "-A"]);
        }
        const stdout = await runGit(cwd, ["commit", "-m", input.message]);
        return { output: stdout.trim() };
      } finally {
        // A refused commit after the add still changed the index
        invalidateProjectDiff(input.projectId);
      }
    }),

  /** Push to remote (auto-sets upstream for new branches) */
  push: publicProcedure
    .input(z.object({ projectId: z.string(), pathOverride: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const cwd = input.pathOverride || resolveProjectPath(ctx.db, input.projectId);
      return push(cwd).finally(() => invalidateProjectDiff(input.projectId));
    }),

  /** Get current branch name */
  branch: publicProcedure
    .input(z.object({ projectId: z.string(), pathOverride: z.string().optional() }))
    .query(async ({ ctx, input }) => {
      const cwd = input.pathOverride || resolveProjectPath(ctx.db, input.projectId);
      try {
        const { stdout } = await execFileAsync("git", ["branch", "--show-current"], { cwd });
        return stdout.trim();
      } catch {
        return "unknown";
      }
    }),

  /** The repo's web page (origin), for the terminal toolbar's repo chip; null without a web remote */
  remoteWebUrl: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .query(async ({ ctx, input }) => {
      const cwd = resolveProjectPath(ctx.db, input.projectId);
      try {
        const { stdout } = await execFileAsync("git", ["config", "--get", "remote.origin.url"], {
          cwd,
        });
        return remoteWebUrl(stdout);
      } catch {
        return null;
      }
    }),

  /** Review summary: risk signals for changed files before diving into full diff */
  reviewSummary: publicProcedure
    .input(
      z.object({
        projectId: z.string(),
        pathOverride: z.string().optional(),
        staged: z.boolean().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const cwd = input.pathOverride || resolveProjectPath(ctx.db, input.projectId);
      return buildReviewSummary(cwd, input.staged);
    }),

  /** Comprehensive git state for the Smart Git Action button */
  gitState: publicProcedure
    .input(z.object({ projectId: z.string(), pathOverride: z.string().optional() }))
    .query(async ({ ctx, input }) => {
      const cwd = input.pathOverride || resolveProjectPath(ctx.db, input.projectId);
      return buildGitState(cwd, getProject(ctx.db, input.projectId)?.defaultBranch ?? undefined);
    }),

  ...prProcedures,
  ...aiProcedures,
});
