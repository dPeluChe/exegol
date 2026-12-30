import type Database from "libsql";
import { getJsonSetting, setJsonSetting } from "../db/queries/settings";
import { importScannedTokenUsage } from "../db/queries/token-usage";
import { broadcast } from "../lib/event-bus";
import { logger } from "../lib/logger";
import { trackTask } from "../lib/main-stalls";
import { untilQuit } from "../lib/until-quit";
import { isInside } from "../system/ports";
import { checkAllBudgets } from "./budget-check";
import { resetScanProgress, scanAllLogs } from "./log-parser";
import { checkUsageLimits } from "./usage-limits";

export const USAGE_IMPORT_KEY = "token_usage_import";
const WINDOW_SEC = 30 * 86400;
/** mtime granularity and a write landing while the previous scan listed files */
const OVERLAP_SEC = 300;
const START_DELAY_MS = 90 * 1000;
const INTERVAL_MS = 30 * 60 * 1000;
const REFRESH_AFTER_SEC = 60;

export interface UsageImportState {
  /** Unix seconds the last import started */
  at: number;
  imported: number;
  skipped: number;
}

/** Records from the last 30 days, read only from files written since the last import */
export function importWindow(
  last: UsageImportState | null,
  now: number,
): { since: number; modifiedSince: number } {
  const since = now - WINDOW_SEC;
  return { since, modifiedSince: last ? Math.max(since, last.at - OVERLAP_SEC) : 0 };
}

export interface ProjectRoot {
  projectId: string;
  path: string;
}

/** The deepest root wins, so a nested project or a worktree takes its own sessions */
export function projectForCwd(roots: ProjectRoot[], cwd: string | undefined): string | null {
  let best: ProjectRoot | null = null;
  for (const root of roots) {
    if (isInside(cwd, root.path) && (!best || root.path.length > best.path.length)) best = root;
  }
  return best?.projectId ?? null;
}

function projectRoots(db: Database.Database): ProjectRoot[] {
  return db
    .prepare(
      `SELECT id AS projectId, path FROM projects
       UNION ALL SELECT project_id AS projectId, path FROM worktrees`,
    )
    .all() as ProjectRoot[];
}

let running: Promise<UsageImportState> | null = null;
let lastProjects = "";

/** Sessions outside every project (and aider's, which carry no folder) are skipped */
export function runUsageImport(db: Database.Database): Promise<UsageImportState> {
  running ??= (async () => {
    const started = Date.now();
    const at = Math.floor(started / 1000);
    const { since, modifiedSince } = importWindow(
      getJsonSetting<UsageImportState | null>(db, USAGE_IMPORT_KEY, null),
      at,
    );
    const roots = projectRoots(db);
    // Records read before a project existed were skipped: a new one reads modified files whole.
    // Worktrees are left out: their sessions start after their row
    const projectsKey = JSON.stringify(
      db.prepare("SELECT id, path FROM projects ORDER BY id").all(),
    );
    if (projectsKey !== lastProjects) resetScanProgress();
    lastProjects = projectsKey;
    const scan = await scanAllLogs(since, undefined, undefined, modifiedSince);
    const { entries } = scan;
    const result = await importScannedTokenUsage(db, entries, (e) => projectForCwd(roots, e.cwd));
    scan.commit();
    const state = { at, ...result };
    setJsonSetting(db, USAGE_IMPORT_KEY, state);
    if (entries.length > 0) {
      logger.info(
        `[TokenUsage] imported ${result.imported} (skipped ${result.skipped}) in ${Date.now() - started}ms`,
      );
    }
    return state;
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Only an import writes `token_usage`: warn with nobody looking, and refresh an open page */
export function onUsageChanged(db: Database.Database): void {
  checkAllBudgets(db);
  checkUsageLimits(db);
  broadcast("tokenUsage:updated");
}

function importUsage(db: Database.Database): Promise<void> {
  return trackTask("usage import", () => runUsageImport(db))
    .then(async ({ imported }) => {
      if (imported === 0) return;
      await new Promise((resolve) => setImmediate(resolve));
      onUsageChanged(db);
    })
    .catch((err) => logger.warn("[TokenUsage] import failed:", err));
}

let refreshedAt = 0;

/** For a view read right after a session ends, which the next import can be 30 min away from. Not
 *  before the first one: that reads a month of logs */
export async function refreshUsage(db: Database.Database): Promise<void> {
  const last = getJsonSetting<UsageImportState | null>(db, USAGE_IMPORT_KEY, null);
  const now = Date.now() / 1000;
  if (!last || now - Math.max(last.at, refreshedAt) < REFRESH_AFTER_SEC) return;
  refreshedAt = now;
  await importUsage(db);
}

export function scheduleUsageImport(db: Database.Database): void {
  const run = () => importUsage(db);
  untilQuit(setTimeout(run, START_DELAY_MS));
  untilQuit(setInterval(run, INTERVAL_MS));
}
