import { isUnderPath } from "@exegol/shared";
import { TRPCError } from "@trpc/server";
import type Database from "libsql";
import { getAgentCwd } from "../../db/queries/agents";
import { listWorktrees } from "../../db/queries/worktrees";
import { resolveProjectPath } from "./diff-helpers";

export { branchDiff } from "./branch-diff";

/** The session's folder when the session is this project's and the folder is the project's or one
 *  of its worktrees; the project root with no session. Anything else is refused, never swapped */
export function sessionFolder(
  db: Database.Database,
  projectId: string,
  agentId: string | undefined,
): string {
  const root = resolveProjectPath(db, projectId);
  if (!agentId) return root;
  const owner = db.prepare("SELECT project_id FROM agents WHERE id = ?").get(agentId) as
    | { project_id: string }
    | undefined;
  if (owner?.project_id !== projectId) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "That session is not in this project" });
  }
  const cwd = getAgentCwd(db, agentId) ?? root;
  const allowed = [root, ...listWorktrees(db, projectId).map((w) => w.path)];
  if (!allowed.some((dir) => isUnderPath(cwd, dir))) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "The session's folder is outside the project",
    });
  }
  return cwd;
}
