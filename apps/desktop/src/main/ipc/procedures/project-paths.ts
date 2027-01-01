import { stat } from "node:fs/promises";
import { TRPCError } from "@trpc/server";
import { listProjects, listWorktrees } from "../../db/queries";
import { EXEGOL_HOME } from "../../lib/data-dir";
import { isPathAllowed, isPathInside, realpathSafe } from "../../security/path-guard";
import { resolveProjectPath } from "./diff-helpers";

export function allowedBases(ctx: { db: import("libsql").Database }): string[] {
  return [...listProjects(ctx.db).map((p) => p.path), EXEGOL_HOME];
}

/**
 * A path from the renderer must be inside a registered project (or ~/.exegol).
 * realpath + relative() in isPathAllowed stop symlink and /repo/app-evil prefix tricks.
 */
export async function assertPathInsideProject(
  filePath: string,
  ctx: { db: import("libsql").Database },
  bases = allowedBases(ctx),
): Promise<void> {
  if (!(await isPathAllowed(filePath, bases))) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Access denied: path is outside any registered project directory",
    });
  }
}

/** Where a git procedure runs: the project, or the folder the renderer named (a nested repo, one of
 *  the project's worktrees wherever it is) */
export async function gitFolder(
  ctx: { db: import("libsql").Database },
  input: { projectId: string; pathOverride?: string },
): Promise<string> {
  const root = resolveProjectPath(ctx.db, input.projectId);
  if (!input.pathOverride) return root;
  const worktrees = listWorktrees(ctx.db, input.projectId).map((w) => w.path);
  await assertPathInsideProject(input.pathOverride, ctx, [...allowedBases(ctx), ...worktrees]);
  return input.pathOverride;
}

/** The project root or a folder under it, realpath-resolved; anything else is refused */
export async function resolveProjectFolder(projectPath: string, dir: string): Promise<string> {
  const [base, target] = await Promise.all([realpathSafe(projectPath), realpathSafe(dir)]);
  if (!isPathInside(base, target)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "That folder is outside the project" });
  }
  const info = await stat(target).catch(() => null);
  if (!info?.isDirectory()) {
    throw new TRPCError({ code: "NOT_FOUND", message: `Folder not found: ${dir}` });
  }
  return target;
}
