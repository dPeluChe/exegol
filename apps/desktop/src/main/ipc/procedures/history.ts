import { isAbsolute } from "node:path";
import { samePath } from "@exegol/shared";
import { z } from "zod";
import { continuesById } from "../../agents/agent-spawn-flow";
import { liveSessionIds } from "../../agents/recover-lost-session";
import { getProject, listWorktrees } from "../../db/queries";
import {
  getAgentFinalOutput,
  listHistoryCliTypes,
  listSessionHistory,
  sessionAliases,
} from "../../db/queries/agent-history";
import { lastLocalSession, listLocalSessions } from "../../history";
import { mergeHistory } from "../../history/merge";
import { claudeCodeHistory } from "../../history/providers/claude-code";
import { isPathAllowed } from "../../security/path-guard";
import { publicProcedure, router } from "../trpc";

/** The base view is the last 30 days; older sessions stay for reference behind
 *  the range filter (Antonio, 2026-08-18: "el historico si exista para
 *  referencia unicamente"). */
const DEFAULT_WINDOW_DAYS = 30;

const CWD = z
  .string()
  .max(4096)
  .refine((c) => isAbsolute(c) && !c.includes("\0"), "Not an absolute path");

/** The launcher's folder while it is inside the project or a worktree, else the project root */
async function launchFolder(
  db: Parameters<typeof getProject>[0],
  projectId: string,
  cwd: string | undefined,
): Promise<string | null> {
  const project = getProject(db, projectId);
  if (!project) return null;
  if (!cwd) return project.path;
  const bases = [project.path, ...listWorktrees(db, project.id).map((w) => w.path)];
  return (await isPathAllowed(cwd, bases)) ? cwd : project.path;
}

export const historyRouter = router({
  /**
   * T181: what has been done on this repo — Exegol's own sessions plus whatever
   * the installed CLIs recorded for the same directories. An isolated agent's
   * cwd is its worktree, not the project path, so every worktree counts as this
   * repo too.
   */
  list: publicProcedure
    .input(
      z.object({
        projectId: z.string(),
        /** 0 = everything ever recorded. */
        days: z.number().int().min(0).max(3650).optional(),
        limit: z.number().int().min(1).max(500).optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const project = getProject(ctx.db, input.projectId);
      if (!project) return { entries: [], providers: [] };

      const days = input.days ?? DEFAULT_WINDOW_DAYS;
      const since = days === 0 ? 0 : Math.floor(Date.now() / 1000) - days * 86_400;

      const rows = listSessionHistory(ctx.db, {
        projectId: input.projectId,
        since,
        limit: input.limit ?? 100,
      });

      const cwds = [project.path, ...listWorktrees(ctx.db, input.projectId).map((w) => w.path)];
      // The window key is the STABLE input; `since` is derived from now and
      // would defeat any cache keyed on it.
      const local = await listLocalSessions(cwds, since, String(days));

      // The page bound belongs to the merged list: applying it to the SQL side
      // alone would let a local session reappear on every page.
      const entries = mergeHistory(rows, local).slice(0, input.limit ?? 100);

      return {
        entries,
        // The filter offers what this repo has actually been worked with, from
        // both sources — not the full provider registry.
        providers: [
          ...new Set([
            ...listHistoryCliTypes(ctx.db, input.projectId),
            ...local.map((s) => s.provider),
          ]),
        ].sort(),
      };
    }),

  /** Claude Code sessions in the project folder, newest first, for the launcher's resume picker
   *  (a folder with several: pick one by its /rename name instead of --continue's latest) */
  resumableLocal: publicProcedure
    .input(
      z.object({ projectId: z.string(), provider: z.literal("claude-code"), cwd: CWD.optional() }),
    )
    .query(async ({ ctx, input }) => {
      const cwd = await launchFolder(ctx.db, input.projectId, input.cwd);
      if (!cwd) return [];
      const since = Math.floor(Date.now() / 1000) - DEFAULT_WINDOW_DAYS * 86_400;
      // Claude's store alone: the full scan also runs every CLI's listing (seconds) to drop them
      const local = await claudeCodeHistory.list([cwd], since).catch(() => []);
      const aliases = sessionAliases(ctx.db, input.projectId, input.provider);
      return local
        .filter((s) => !s.headless && samePath(s.cwd, cwd))
        .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
        .slice(0, 15)
        .map((s) => ({ ...s, alias: aliases.get(s.sessionId) ?? null }));
    }),

  /** What the launcher's "Continue last" would find of this CLI in the project folder, with its
   *  names. No session hides it; null (no adapter, CLI missing) shows it with a caveat */
  lastLocal: publicProcedure
    .input(
      z.object({
        projectId: z.string(),
        provider: z.string().regex(/^[a-z0-9-]{1,40}$/),
        cwd: CWD.optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const cwd = await launchFolder(ctx.db, input.projectId, input.cwd);
      if (!cwd) return null;
      const live = liveSessionIds(ctx.db, input.projectId, input.provider);
      let last = await lastLocalSession(input.provider, cwd, live);
      // The CLI's own flag takes the newest session, a live agent's included
      if (last && live.size > 0 && !continuesById(input.provider)) {
        last = await lastLocalSession(input.provider, cwd);
      }
      if (last === undefined) return null;
      if (!last) return { session: null };
      const alias = sessionAliases(ctx.db, input.projectId, input.provider).get(last.sessionId);
      const { sessionId, name, title } = last;
      return { session: { sessionId, name, title, alias: alias ?? null } };
    }),

  /** The tail of what a past Exegol session said. Local sessions have none —
   *  their transcripts belong to the CLI and are not ours to reformat. */
  finalOutput: publicProcedure
    .input(z.object({ agentId: z.string() }))
    .query(({ ctx, input }) => ({ output: getAgentFinalOutput(ctx.db, input.agentId) })),
});
