import { existsSync, statSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import {
  DEFAULT_WORKTREE_COPY,
  MAX_BROWSER_HOSTS,
  parseBrowserHosts,
  parseWorktreeCopy,
  projectCreateSchema,
} from "@exegol/shared";
import { TRPCError } from "@trpc/server";
import { shell } from "electron";
import { z } from "zod";
import { coreRust } from "../../agents/spawn-env";
import { removingWorktrees, WORKTREE_ROOTS } from "../../agents/worktrees";
import { copyCookiesForHosts } from "../../browser/browser-cookies";
import {
  forgetProjectPermissions,
  forgetSitePermission,
  listSitePermissions,
} from "../../browser/page-permissions";
import {
  deleteProject,
  getProject,
  getWorktreeByAgentId,
  listAllWorktreeRows,
  listProjects,
  listWorktrees,
  removeWorktree,
  renameProject,
  updateProjectGroup,
  updateProjectLastOpened,
  updateProjectSortOrder,
} from "../../db/queries";
import { countLiveAgentsInWorktree, listLiveAgentIds } from "../../db/queries/agent-live";
import {
  setProjectBrowserEval,
  setProjectBrowserHosts,
  setProjectMcpServers,
  setProjectWorktreeCopy,
} from "../../db/queries/projects";
import { runArchiveHook } from "../../hooks/project-hooks";
import { openInIde, resolveIde } from "../../ide/opener";
import { runNative } from "../../lib/concurrency";
import { logger } from "../../lib/logger";
import {
  isLockedOrUnknown,
  moveAsideAndDelete,
  pruneWorktrees,
  worktreeSafety,
} from "../../lib/worktree-safety";
import { listClaudeServers } from "../../mcp/claude-servers";
import { isPathAllowed } from "../../security/path-guard";
import {
  adoptDetectedIcon,
  detectProjectIcons,
  iconDataUrl,
  isIconFile,
} from "../../system/project-icons";
import { projectShapes } from "../../system/project-shape";
import { publicProcedure, router } from "../trpc";
import { addProjectFolder, inspectFolder, ProjectAddError } from "./project-folder";
import { resolveProjectFolder } from "./project-paths";

const appearanceSchema = z.object({
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .nullable(),
  icon: z.string().max(40).nullable(),
  iconImage: z.string().nullable(),
});

/** Color, built-in icon or an image from the repo. The image must be an icon file inside the
 *  project: its path is read back as a data URL */
async function applyAppearance(
  db: Parameters<typeof getProject>[0],
  project: { id: string; path: string },
  appearance: z.infer<typeof appearanceSchema>,
) {
  if (
    appearance.iconImage &&
    (!isIconFile(appearance.iconImage) ||
      !(await isPathAllowed(appearance.iconImage, [project.path])))
  ) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Icon must be an image inside the project",
    });
  }
  db.prepare("UPDATE projects SET color = ?, icon = ?, icon_image = ? WHERE id = ?").run(
    appearance.color,
    appearance.icon,
    appearance.iconImage,
    project.id,
  );
}

export const projectRouter = router({
  list: publicProcedure.query(({ ctx }) => {
    return listProjects(ctx.db);
  }),

  /** Repo, workspace or folder per project, from the folder walk the GitHub menu shares (30 min) */
  shapes: publicProcedure.query(({ ctx }) => projectShapes(listProjects(ctx.db))),

  // Returns null (not throws) when project not found: stale persisted
  // activeProjectId is a normal state to recover from, not an error.
  get: publicProcedure.input(z.object({ id: z.string() })).query(({ ctx, input }) => {
    return getProject(ctx.db, input.id) ?? null;
  }),

  /** Add project: what the picked folder is before it is added (already a project, a repo,
   *  a folder inside one, or no repo) */
  inspectFolder: publicProcedure
    .input(z.object({ path: z.string().min(1) }))
    .query(({ ctx, input }) =>
      isAbsolute(input.path) ? inspectFolder(input.path, listProjects(ctx.db)) : null,
    ),

  create: publicProcedure
    .input(
      projectCreateSchema.extend({
        appearance: appearanceSchema.optional(),
        /** No repo there yet: `git init` on defaultBranch first */
        initGit: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input: { appearance, initGit, ...input } }) => {
      const project = await addProjectFolder(ctx.db, input, initGit).catch((err) => {
        if (!(err instanceof ProjectAddError)) throw err;
        throw new TRPCError({
          code: err.existing ? "CONFLICT" : "BAD_REQUEST",
          message: err.message,
        });
      });
      // What the user picked in the dialog; otherwise its app icon, found once and kept
      if (appearance) await applyAppearance(ctx.db, project, appearance);
      else await adoptDetectedIcon(ctx.db, project.id).catch(() => {});
      return getProject(ctx.db, project.id) ?? project;
    }),

  rename: publicProcedure
    .input(z.object({ id: z.string(), name: z.string().min(1) }))
    .mutation(({ ctx, input }) => {
      renameProject(ctx.db, input.id, input.name);
      return getProject(ctx.db, input.id);
    }),

  /** Agent browser: hosts beyond the local ones this project's agents may open, and whether
   *  browser_eval is allowed. A newly added host brings its logins from the old shared session */
  setBrowserHosts: publicProcedure
    .input(
      z.object({
        id: z.string(),
        hosts: z.array(z.string().max(300)).max(MAX_BROWSER_HOSTS * 2),
        allowEval: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const before = getProject(ctx.db, input.id);
      if (!before) throw new TRPCError({ code: "NOT_FOUND", message: "Project not found" });
      const hosts = parseBrowserHosts(input.hosts);
      setProjectBrowserHosts(ctx.db, input.id, hosts);
      if (input.allowEval !== undefined) setProjectBrowserEval(ctx.db, input.id, input.allowEval);
      const added = hosts.filter((h) => !(before.browserHosts ?? []).includes(h));
      await copyCookiesForHosts(input.id, added).catch((err) =>
        logger.warn("[AgentBrowser] cookie copy for new hosts failed:", err),
      );
      return getProject(ctx.db, input.id);
    }),

  /** Local files (.env) copied into the project's new worktrees; the default list is kept as null */
  setWorktreeCopy: publicProcedure
    .input(z.object({ id: z.string(), patterns: z.array(z.string()).nullable() }))
    .mutation(({ ctx, input }) => {
      const patterns = input.patterns === null ? null : parseWorktreeCopy(input.patterns);
      const isDefault = patterns?.join("\n") === DEFAULT_WORKTREE_COPY.join("\n");
      setProjectWorktreeCopy(ctx.db, input.id, isDefault ? null : patterns);
      return getProject(ctx.db, input.id);
    }),

  mcpServers: publicProcedure.input(z.object({ id: z.string() })).query(({ ctx, input }) => {
    const project = getProject(ctx.db, input.id);
    if (!project) throw new TRPCError({ code: "NOT_FOUND", message: "Project not found" });
    return listClaudeServers(project.path);
  }),

  setMcpServers: publicProcedure
    .input(z.object({ id: z.string(), servers: z.array(z.string().max(200)).max(200).nullable() }))
    .mutation(({ ctx, input }) => setProjectMcpServers(ctx.db, input.id, input.servers)),

  /** Site permissions saved from a browser pane's bar (Always allow / Block) */
  browserPermissions: publicProcedure
    .input(z.object({ id: z.string() }))
    .query(({ ctx, input }) => listSitePermissions(ctx.db, input.id)),

  forgetBrowserPermission: publicProcedure
    .input(
      z.object({ id: z.string(), origin: z.string().max(300), permission: z.string().max(40) }),
    )
    .mutation(({ ctx, input }) =>
      forgetSitePermission(ctx.db, input.id, input.origin, input.permission),
    ),

  reorder: publicProcedure
    .input(z.object({ orderedIds: z.array(z.string()) }))
    .mutation(({ ctx, input }) => {
      for (let i = 0; i < input.orderedIds.length; i++) {
        updateProjectSortOrder(ctx.db, input.orderedIds[i] as string, i);
      }
      return { success: true };
    }),

  /** Icons found in the project and its subrepos, as thumbnails to pick from */
  detectIcons: publicProcedure.input(z.object({ id: z.string() })).query(async ({ ctx, input }) => {
    const project = getProject(ctx.db, input.id);
    return project ? detectProjectIcons(project.path) : [];
  }),

  /** Add project: the folder the user picked, before it is a project. Reads only the fixed
   *  icon file names, so a path from the renderer cannot read anything else */
  detectIconsAt: publicProcedure
    .input(z.object({ path: z.string().min(1) }))
    .query(async ({ input }) => {
      if (!isAbsolute(input.path) || !existsSync(input.path) || !statSync(input.path).isDirectory())
        return [];
      return detectProjectIcons(input.path);
    }),

  /** The chosen image icon as a data URL (null when the project uses a built-in icon) */
  iconImage: publicProcedure.input(z.object({ id: z.string() })).query(async ({ ctx, input }) => {
    const project = getProject(ctx.db, input.id);
    return project?.iconImage ? iconDataUrl(project.iconImage) : null;
  }),

  setAppearance: publicProcedure
    .input(appearanceSchema.extend({ id: z.string() }))
    .mutation(async ({ ctx, input: { id, ...appearance } }) => {
      const project = getProject(ctx.db, id);
      if (!project) throw new TRPCError({ code: "NOT_FOUND", message: "Project not found" });
      await applyAppearance(ctx.db, project, appearance);
      return getProject(ctx.db, id);
    }),

  /** T146: move a project into a group (or ungroup with groupId: null). */
  setGroup: publicProcedure
    .input(z.object({ id: z.string(), groupId: z.string().nullable() }))
    .mutation(({ ctx, input }) => {
      updateProjectGroup(ctx.db, input.id, input.groupId);
      return { success: true };
    }),

  delete: publicProcedure.input(z.object({ id: z.string() })).mutation(async ({ ctx, input }) => {
    const project = getProject(ctx.db, input.id);
    if (!project) {
      throw new TRPCError({ code: "NOT_FOUND", message: `Project ${input.id} not found` });
    }
    // The row cascade drops agents from the DB; their PTYs would keep running unowned
    await Promise.all(
      listLiveAgentIds(ctx.db, input.id).map((id) =>
        ctx.agentManager.stop(ctx.db, id).catch((err) => {
          logger.warn(`[Projects] Failed to stop ${id} before delete:`, err);
        }),
      ),
    );
    deleteProject(ctx.db, input.id);
    forgetProjectPermissions(input.id);
    return { success: true };
  }),

  openInIde: publicProcedure
    .input(
      z.object({
        projectId: z.string(),
        ide: z.string().optional(),
        customPath: z.string().optional(),
        /** open a specific file (absolute or project-relative) instead of the project root */
        file: z.string().optional(),
        line: z.number().int().positive().optional(),
        /** resolve relative `file` against this agent's worktree instead of the project root */
        agentId: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const project = getProject(ctx.db, input.projectId);
      if (!project) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `Project ${input.projectId} not found`,
        });
      }
      const preferred = resolveIde(ctx.db, project.id);
      let target = project.path;
      if (input.file) {
        // Worktree agents print paths relative to their worktree — resolving
        // against the project root would open the version without their edits.
        const base =
          (input.agentId ? getWorktreeByAgentId(ctx.db, input.agentId)?.path : undefined) ??
          project.path;
        const resolved = resolve(base, input.file);
        if (!existsSync(resolved)) {
          throw new TRPCError({ code: "NOT_FOUND", message: `File not found: ${input.file}` });
        }
        target = resolved;
      }
      const opened = await openInIde(
        target,
        input.ide ?? preferred.ide,
        input.customPath ?? preferred.customPath,
        input.file ? input.line : undefined,
      );
      return { success: true, ...opened };
    }),

  /** The project root or one of its folders in Finder, Explorer or the Linux file manager */
  openFolder: publicProcedure
    .input(z.object({ projectId: z.string(), path: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const project = getProject(ctx.db, input.projectId);
      if (!project) {
        throw new TRPCError({ code: "NOT_FOUND", message: `Project ${input.projectId} not found` });
      }
      const error = await shell.openPath(await resolveProjectFolder(project.path, input.path));
      if (error) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: error });
      return { success: true };
    }),

  open: publicProcedure.input(z.object({ id: z.string() })).mutation(({ ctx, input }) => {
    const project = getProject(ctx.db, input.id);
    if (!project) {
      throw new TRPCError({ code: "NOT_FOUND", message: `Project ${input.id} not found` });
    }
    updateProjectLastOpened(ctx.db, input.id);
    const updated = getProject(ctx.db, input.id);
    if (!updated) {
      throw new TRPCError({
        code: "NOT_FOUND",
        message: `Project ${input.id} not found after update`,
      });
    }
    return updated;
  }),

  listWorktrees: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .query(({ ctx, input }) => {
      return listWorktrees(ctx.db, input.projectId);
    }),

  /** T176: dirty worktrees are flagged because deleting them loses work, which
   *  is the only reason to hesitate. */
  listAllWorktrees: publicProcedure.query(({ ctx }) =>
    Promise.all(
      listAllWorktreeRows(ctx.db).map(async (r) => {
        const exists = existsSync(r.path);
        // git2 on the libuv pool, not a `git status` subprocess per row: this renders on
        // every dashboard mount, and 20 spawns each rewriting .git/index would
        // contend with the agents working in those very worktrees.
        let dirty = false;
        if (exists) {
          try {
            const rust = coreRust;
            dirty = rust ? await runNative(() => rust.worktreeHasChangesAsync(r.path)) : true;
          } catch (err) {
            // Treat an unreadable worktree as DIRTY, matching race-mode: guessing
            // "clean" is what authorises a destructive delete.
            logger.warn(`[Worktrees] dirty check failed for ${r.path}, treating as DIRTY:`, err);
            dirty = true;
          }
        }
        return { ...r, exists, dirty };
      }),
    ),
  ),

  deleteWorktree: publicProcedure
    .input(
      z.object({ worktreeId: z.string(), projectId: z.string(), force: z.boolean().optional() }),
    )
    .mutation(async ({ ctx, input }) => {
      const wt = ctx.db.prepare("SELECT * FROM worktrees WHERE id = ?").get(input.worktreeId) as
        | { id: string; path: string; repo_path: string | null; branch_name: string }
        | undefined;
      if (!wt) return { success: false, message: "Worktree not found" };

      const project = getProject(ctx.db, input.projectId);
      if (!project) return { success: false, message: "Project not found" };

      const repo = wt.repo_path ?? project.path;
      const busy = () => countLiveAgentsInWorktree(ctx.db, input.worktreeId) > 0;
      if (busy()) throw new Error("An agent is still working in this worktree");
      // Out of spawn's reach from the first await until it is gone
      removingWorktrees.add(wt.path);
      try {
        // Run archive hook before deletion (T60: exegol.yaml)
        try {
          await runArchiveHook(repo, wt.path, wt.branch_name);
        } catch {
          /* Non-fatal */
        }
        const present = existsSync(wt.path);
        if (!input.force && present) {
          if (await isLockedOrUnknown(repo, wt.path)) throw new Error("The worktree is locked");
          // Local commits stay on the branch; anything else in the folder would be lost
          const { reason } = await worktreeSafety(wt.path);
          if (reason !== "clean and pushed" && reason !== "unpushed commits") {
            throw new Error(`Not deleted: ${reason}`);
          }
        }
        if (busy()) throw new Error("An agent is still working in this worktree");
        // Deleted in the background: a big node_modules held the main thread
        if (present) await moveAsideAndDelete(repo, wt.path, Object.values(WORKTREE_ROOTS));
        else await pruneWorktrees(repo);
      } finally {
        removingWorktrees.delete(wt.path);
      }

      removeWorktree(ctx.db, wt.id);
      return { success: true, message: "Worktree deleted" };
    }),
});
