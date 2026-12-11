import { lstatSync } from "node:fs";
import type Database from "libsql";
import { WORKTREE_ROOTS } from "../agents/worktrees";
import { removeWorktree as dbRemoveWorktree } from "../db/queries";
import { countLiveAgentsInWorktree } from "../db/queries/agent-live";
import { getAppSettings } from "../db/queries/settings";
import { ghPace, runGh } from "../integrations/github/gh-gateway";
import { logger } from "../lib/logger";
import { trackTask } from "../lib/main-stalls";
import { untilQuit } from "../lib/until-quit";
import { type GitRunner, pathKey, runGit } from "../lib/worktree-safety";
import { inUse, projectRepoKeys, removeIfSafe } from "./worktree-housekeeping";

const EVERY_MS = 30 * 60 * 1000;
const START_DELAY_MS = 5 * 60 * 1000;
/** A PR not merged yet is asked again after this */
const ASK_AGAIN_MS = 6 * 60 * 60 * 1000;
const PER_RUN = 8;

export interface MergedPr {
  merged: boolean;
  head: string | null;
}
export type PrReader = (branch: string, cwd: string) => Promise<MergedPr | null>;

/** `gh pr view --json state,headRefOid`: null when it cannot say */
export function parseMergedPr(stdout: string): MergedPr | null {
  try {
    const pr = JSON.parse(stdout) as { state?: unknown; headRefOid?: unknown };
    if (typeof pr.state !== "string") return null;
    return {
      merged: pr.state === "MERGED",
      head: typeof pr.headRefOid === "string" ? pr.headRefOid : null,
    };
  } catch {
    return null;
  }
}

const readPr: PrReader = (branch, cwd) =>
  runGh(["pr", "view", branch, "--json", "state,headRefOid"], { cwd, timeout: 10_000, use: "poll" })
    .then(parseMergedPr)
    // No PR for the branch is an answer (asked again in 6 h); any other failure is none
    .catch((err: { stderr?: unknown }) =>
      String(err?.stderr ?? "").includes("no pull requests found")
        ? { merged: false, head: null }
        : null,
    );

export interface ClosedWorktree {
  id: string;
  path: string;
  branch_name: string;
  alias: string | null;
  project_name: string;
}

/** Worktrees whose sessions were all closed (archived) and no race awaits: a stopped or crashed
 *  session can still resume into its tree */
export function closedWorktrees(db: Database.Database, onlyId?: string): ClosedWorktree[] {
  const busy = inUse(db);
  const racing = [...busy.agents];
  const rows = db
    .prepare(
      `SELECT w.id, w.path, w.branch_name, MAX(a.alias) AS alias, MAX(p.name) AS project_name
       FROM worktrees w
       JOIN projects p ON p.id = w.project_id
       JOIN agents a ON a.worktree_id = w.id OR a.id = w.agent_id
       WHERE ? IS NULL OR w.id = ?
       GROUP BY w.id
       HAVING COUNT(a.id) > 0 AND COUNT(a.archived_at) = COUNT(a.id)
         AND SUM(CASE WHEN a.id IN (${racing.map(() => "?").join(",") || "NULL"}) THEN 1 ELSE 0 END) = 0
       ORDER BY MAX(a.archived_at) DESC`,
    )
    .all(onlyId ?? null, onlyId ?? null, ...racing) as ClosedWorktree[];
  return rows.filter(
    (r) =>
      !busy.paths.has(pathKey(r.path)) &&
      lstatSync(r.path, { throwIfNoEntry: false })?.isDirectory() === true,
  );
}

/** Paths whose PR was not merged, until when not to ask again */
const notMerged = new Map<string, number>();

/**
 * A closed session's worktree whose PR merged goes now instead of a day later, under the same
 * rule as the daily sweep (`removeIfSafe`), with the PR's head standing in for a pushed branch
 */
export async function sweepMergedWorktrees(
  db: Database.Database,
  now = Date.now(),
  read: PrReader = readPr,
  git: GitRunner = runGit,
  saveWork = getAppSettings(db).saveWorktreeWork,
  roots: readonly string[] = Object.values(WORKTREE_ROOTS),
): Promise<number> {
  const pace = ghPace(now);
  if (pace === "paused") return 0;
  const limit = pace === "slow" ? 2 : PER_RUN;
  const repos = projectRepoKeys(db);
  let asked = 0;
  let removed = 0;
  for (const row of closedWorktrees(db)) {
    if ((notMerged.get(row.path) ?? 0) > now) continue;
    if (asked >= limit) break;
    asked++;
    const pr = await read(row.branch_name, row.path);
    // No answer (offline, a gh error): the next run asks again
    if (pr === null) continue;
    if (!pr.merged || !pr.head) {
      notMerged.set(row.path, now + ASK_AGAIN_MS);
      continue;
    }
    // Still closed and out of any race when it goes
    const free = () =>
      countLiveAgentsInWorktree(db, row.id) === 0 && closedWorktrees(db, row.id).length > 0;
    const save = saveWork
      ? { expectedBranch: row.branch_name, alias: row.alias || row.branch_name }
      : null;
    if (await removeIfSafe(row.path, roots, repos, free, git, save, pr.head)) {
      dbRemoveWorktree(db, row.id);
      notMerged.delete(row.path);
      removed++;
    } else {
      notMerged.set(row.path, now + ASK_AGAIN_MS);
    }
  }
  return removed;
}

export function scheduleMergedWorktreeSweep(db: Database.Database): void {
  const run = () =>
    void trackTask("merged worktrees", () => sweepMergedWorktrees(db))
      .then((n) => {
        if (n > 0) logger.info(`[Worktrees] removed ${n} worktree(s) whose PR merged`);
      })
      .catch((err) => logger.warn("[Worktrees] merged sweep failed:", err));
  untilQuit(setTimeout(run, START_DELAY_MS));
  untilQuit(setInterval(run, EVERY_MS));
}
