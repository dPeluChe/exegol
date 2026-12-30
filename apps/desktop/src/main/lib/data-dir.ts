// T241: EXEGOL_DATA_DIR moves what this install keeps (userData and the ~/.exegol files) so a
// test build runs beside the installed app without sharing its DB, sidecar or sockets.
// Bundled by the sidecar and the MCP bins: no imports beyond node.
import { homedir } from "node:os";
import { join, resolve } from "node:path";

export function dataDirOverride(env: NodeJS.ProcessEnv = process.env): string | null {
  const value = env.EXEGOL_DATA_DIR?.trim();
  if (!value) return null;
  return resolve(value === "~" || value.startsWith("~/") ? join(homedir(), value.slice(1)) : value);
}

export const DATA_DIR_OVERRIDE = dataDirOverride();

export const EXEGOL_HOME = DATA_DIR_OVERRIDE ?? join(homedir(), ".exegol");

/** False with an override: global CLI configs, the exegol:// scheme and the app's location
 *  belong to the installed app, so a side instance leaves them alone */
export const OWNS_USER_CONFIG = DATA_DIR_OVERRIDE === null;
