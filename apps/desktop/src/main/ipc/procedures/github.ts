import { acceptsFollowUps, type GitHubIssue, type GitHubRepoRef } from "@exegol/shared";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { queueFollowUp } from "../../agents/follow-up-queue";
import { getAgent } from "../../db/queries";
import { getProject } from "../../db/queries/projects";
import { detectGhCli, ghEnv } from "../../integrations/github/gh";
import { runGh } from "../../integrations/github/gh-gateway";
import {
  buildTask,
  type GhTarget,
  noOverview,
  projectOverview,
  taskBranch,
} from "../../integrations/github/overview";
import {
  forgetProjectRepos,
  type ProjectRepo,
  parseGitHubRemote,
  projectRepos,
} from "../../integrations/github/repos";
import { logger } from "../../lib/logger";
import { sanitizeAgentMessage } from "../../lib/untrusted-text";
import { liveSessionsByRepo } from "../../system/session-repos";
import { publicProcedure, router } from "../trpc";

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Resolve project and parse owner/repo, throwing tRPC errors on failure */
function resolveProjectRepo(
  db: Parameters<typeof getProject>[0],
  projectId: string,
): { repoSlug: string; projectPath: string } {
  const project = getProject(db, projectId);
  if (!project) {
    throw new TRPCError({ code: "NOT_FOUND", message: `Project ${projectId} not found` });
  }
  if (!project.gitRemote) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Project has no git remote configured",
    });
  }
  const repoSlug = parseGitHubRemote(project.gitRemote);
  if (!repoSlug) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Project remote is not a GitHub repo",
    });
  }
  return { repoSlug, projectPath: project.path };
}

const targetOf = (repo: ProjectRepo, env: NodeJS.ProcessEnv): GhTarget => ({
  repo: repo.name,
  folder: repo.folder,
  cwd: repo.path,
  env,
});

async function repoOfTask(
  db: Parameters<typeof getProject>[0],
  projectId: string,
  ref: GitHubRepoRef,
): Promise<ProjectRepo> {
  const project = getProject(db, projectId);
  if (!project) {
    throw new TRPCError({ code: "NOT_FOUND", message: `Project ${projectId} not found` });
  }
  const repos = await projectRepos(project.path);
  const repo = repos.find((r) => r.name === ref.name && r.folder === ref.folder);
  if (!repo) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Repo not found in this project" });
  }
  return repo;
}

const taskInput = z.object({
  projectId: z.string(),
  kind: z.enum(["pr", "issue"]),
  number: z.number().int().positive(),
  fixCi: z.boolean().optional(),
  repo: z.object({ name: z.string().max(200), folder: z.string().max(1000) }),
});

async function taskText(
  { projectId, ...ref }: z.infer<typeof taskInput>,
  repo: ProjectRepo,
  options: { withLog: boolean; runIn?: string | null },
): Promise<string> {
  const text = await buildTask(ref, targetOf(repo, ghEnv()), options);
  if (!text) {
    throw new TRPCError({ code: "NOT_FOUND", message: `#${ref.number} is no longer open` });
  }
  return text;
}

// ─── Router ─────────────────────────────────────────────────────────────────

export const githubRouter = router({
  /** Open PRs with CI and open issues for the top bar; `unavailable` says why there are none.
   *  `full`: every repo, for the open menu; `fresh`: every repo past the cache, for a refresh the
   *  person asked for; else `dueRepos` picks */
  overview: publicProcedure
    .input(
      z.object({
        projectId: z.string(),
        full: z.boolean().optional(),
        fresh: z.boolean().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      if (!(await detectGhCli())) return noOverview("no-gh");
      const project = getProject(ctx.db, input.projectId);
      const fresh = input.fresh ?? false;
      const full = fresh || (input.full ?? false);
      if (project && full) forgetProjectRepos(project.path);
      const repos = project ? await projectRepos(project.path) : [];
      if (repos.length === 0) return noOverview("no-remote");
      const env = ghEnv();
      return projectOverview(
        repos.map((r) => targetOf(r, env)),
        liveSessionsByRepo(ctx.db, input.projectId, repos),
        full,
        fresh,
      );
    }),

  /** The prompt for a new session; built here so what runs comes from gh, not the renderer */
  taskPrompt: publicProcedure.input(taskInput).mutation(async ({ ctx, input }) => {
    const repo = await repoOfTask(ctx.db, input.projectId, input.repo);
    const text = await taskText(input, repo, { withLog: false });
    return {
      prompt: sanitizeAgentMessage(text).trim(),
      branch: taskBranch(repo.folder, input.kind, input.number),
      worktreeRepo: repo.folder ? repo.path : undefined,
    };
  }),

  /** Sent as the user's follow-up: the user assigned it, so it is no automatic notice */
  sendTask: publicProcedure
    .input(taskInput.extend({ agentId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const { agentId, ...task } = input;
      const agent = getAgent(ctx.db, agentId);
      if (agent?.projectId !== task.projectId || !acceptsFollowUps(agent)) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Session is not running" });
      }
      const repo = await repoOfTask(ctx.db, task.projectId, task.repo);
      const inRepo = liveSessionsByRepo(ctx.db, task.projectId, [repo]).get(repo.folder);
      const runIn = inRepo?.includes(agentId) ? null : repo.path;
      const text = await taskText(task, repo, { withLog: true, runIn });
      return { delivered: queueFollowUp(ctx.db, agentId, text).delivered };
    }),

  /** List GitHub issues for a project */
  listIssues: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .query(async ({ ctx, input }) => {
      const { repoSlug, projectPath } = resolveProjectRepo(ctx.db, input.projectId);

      try {
        const stdout = await runGh(
          [
            "issue",
            "list",
            "--repo",
            repoSlug,
            "--state",
            "all",
            "--json",
            "number,title,body,state,labels,assignees,url,createdAt,updatedAt",
            "--limit",
            "100",
          ],
          { cwd: projectPath },
        );

        const raw = JSON.parse(stdout) as Array<{
          number: number;
          title: string;
          body: string | null;
          state: string;
          labels: Array<{ name: string }>;
          assignees: Array<{ login: string }>;
          url: string;
          createdAt: string;
          updatedAt: string;
        }>;

        const issues: GitHubIssue[] = raw.map((r) => ({
          number: r.number,
          title: r.title,
          body: r.body ?? null,
          state: r.state === "CLOSED" ? "closed" : "open",
          labels: r.labels.map((l) => l.name),
          assignees: r.assignees.map((a) => a.login),
          url: r.url,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        }));

        return issues;
      } catch (err) {
        logger.error("[GitHub] Failed to list issues:", err);
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: `Failed to list GitHub issues: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }),

  /** Close or reopen a GitHub issue */
  updateIssueState: publicProcedure
    .input(
      z.object({
        projectId: z.string(),
        issueNumber: z.number(),
        state: z.enum(["open", "closed"]),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { repoSlug, projectPath } = resolveProjectRepo(ctx.db, input.projectId);
      const action = input.state === "closed" ? "close" : "reopen";

      try {
        await runGh(["issue", action, String(input.issueNumber), "--repo", repoSlug], {
          cwd: projectPath,
        });
        return { success: true };
      } catch (err) {
        logger.error(`[GitHub] Failed to ${action} issue #${input.issueNumber}:`, err);
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: `Failed to ${action} issue #${input.issueNumber}: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }),

  /** Add or remove labels from a GitHub issue */
  updateIssueLabels: publicProcedure
    .input(
      z.object({
        projectId: z.string(),
        issueNumber: z.number(),
        addLabels: z.array(z.string()).default([]),
        removeLabels: z.array(z.string()).default([]),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { repoSlug, projectPath } = resolveProjectRepo(ctx.db, input.projectId);

      const args = ["issue", "edit", String(input.issueNumber), "--repo", repoSlug];
      for (const label of input.addLabels) {
        args.push("--add-label", label);
      }
      for (const label of input.removeLabels) {
        args.push("--remove-label", label);
      }

      try {
        await runGh(args, { cwd: projectPath });
        return { success: true };
      } catch (err) {
        logger.error(`[GitHub] Failed to update labels on issue #${input.issueNumber}:`, err);
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: `Failed to update labels on issue #${input.issueNumber}: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }),
});
