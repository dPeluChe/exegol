import { readdirSync } from "node:fs";
import { join } from "node:path";
import { browserPartitionFor } from "@exegol/shared";
import { app, session } from "electron";
import type Database from "libsql";
import { listProjects } from "../db/queries/projects";
import { getAppSettings } from "../db/queries/settings";
import { logger } from "../lib/logger";

/** Projects whose partition has a folder: only those hold a cache, and asking for a session
 *  that has none would create it. Chromium lowercases the folder names */
function projectsWithPartition(db: Database.Database, dir: string): string[] {
  let names: Set<string>;
  try {
    names = new Set(readdirSync(dir).map((n) => n.toLowerCase()));
  } catch {
    return [];
  }
  return listProjects(db)
    .map((p) => p.id)
    .filter((id) => names.has(`project-${id}`.toLowerCase()));
}

/** T211: Chromium caps no partition's HTTP and code caches; unless kept, each launch empties them
 *  (a pane loading meanwhile may refill some: the point is no growth across launches). Cookies and
 *  site storage stay, so logins survive */
export async function clearBrowserCachesAtStart(
  db: Database.Database,
  dir = join(app.getPath("userData"), "Partitions"),
): Promise<void> {
  try {
    if (getAppSettings(db).keepBrowserCache) return;
    let cleared = 0;
    for (const id of projectsWithPartition(db, dir)) {
      try {
        const ses = session.fromPartition(browserPartitionFor(id));
        await ses.clearCache();
        await ses.clearCodeCaches({});
        cleared++;
      } catch (err) {
        logger.warn(`[Browser] cache clear failed for ${id}:`, err);
      }
    }
    logger.info(`[Browser] cleared the HTTP and code caches of ${cleared} project partition(s)`);
  } catch (err) {
    logger.warn("[Browser] cache clear at start skipped:", err);
  }
}
