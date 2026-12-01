import { browserPartitionFor } from "@exegol/shared";
import { session } from "electron";
import type Database from "libsql";
import { listProjects } from "../db/queries/projects";
import { getAppSettings } from "../db/queries/settings";
import { logger } from "../lib/logger";

/** T211: Chromium caps no partition's HTTP and code caches; unless kept, each launch starts them
 *  empty. Cookies and site storage stay, so logins survive */
export async function clearBrowserCachesAtStart(db: Database.Database): Promise<void> {
  if (getAppSettings(db).keepBrowserCache) return;
  let cleared = 0;
  for (const project of listProjects(db)) {
    try {
      const ses = session.fromPartition(browserPartitionFor(project.id));
      await ses.clearCache();
      await ses.clearCodeCaches({});
      cleared++;
    } catch (err) {
      logger.warn(`[Browser] cache clear failed for ${project.id}:`, err);
    }
  }
  logger.info(`[Browser] cleared the HTTP and code caches of ${cleared} project partition(s)`);
}
