import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import type Database from "libsql";
import { getDb } from "../db/client";
import { getJsonSetting, setJsonSetting } from "../db/queries/settings";
import { broadcast } from "../lib/event-bus";
import { parseFlatConfig } from "../lib/flat-config";
import { logger } from "../lib/logger";

/** A command a repo's own files ask Exegol to run: hooks run by themselves, actions on a click */
export interface RepoCommand {
  file: string;
  key: string;
  command: string;
}

export const REPO_COMMAND_FILES = [
  ".exegol/lifecycle.yaml",
  ".exegol/lifecycle.yml",
  "exegol.yaml",
  ".exegol/actions.yaml",
] as const;

const REVIEWED_KEY = "repo_commands_reviewed";

/** Null when a file exists but cannot be read: the review then fails closed */
export function readRepoCommands(folder: string): RepoCommand[] | null {
  const commands: RepoCommand[] = [];
  let lifecycleSeen = false;
  for (const file of REPO_COMMAND_FILES) {
    if (file === ".exegol/lifecycle.yml" && lifecycleSeen) continue;
    let content: string;
    try {
      content = readFileSync(join(folder, file), "utf-8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") continue;
      return null;
    }
    if (file === ".exegol/lifecycle.yaml") lifecycleSeen = true;
    for (const [key, command] of parseFlatConfig(content)) commands.push({ file, key, command });
  }
  return commands;
}

export const commandsDigest = (commands: RepoCommand[]): string =>
  createHash("sha256").update(JSON.stringify(commands)).digest("hex");

function folderKey(folder: string): string {
  try {
    return realpathSync(folder);
  } catch {
    return resolve(folder);
  }
}

export interface RepoCommandsReview {
  commands: RepoCommand[];
  digest: string;
  reviewed: boolean;
}

function approvedDigest(db: Database.Database, folder: string): string | undefined {
  return getJsonSetting<Record<string, string>>(db, REVIEWED_KEY, {})[folderKey(folder)];
}

export function repoCommandsReview(db: Database.Database, folder: string): RepoCommandsReview {
  const commands = readRepoCommands(folder) ?? [];
  const digest = commandsDigest(commands);
  const reviewed = commands.length === 0 || approvedDigest(db, folder) === digest;
  return { commands, digest, reviewed };
}

/** Approves what the person saw: a file changed since then is refused, never approved unseen */
export function approveRepoCommands(
  db: Database.Database,
  folder: string,
  digest: string,
): boolean {
  const commands = readRepoCommands(folder);
  if (!commands || commandsDigest(commands) !== digest) return false;
  const all = getJsonSetting<Record<string, string>>(db, REVIEWED_KEY, {});
  all[folderKey(folder)] = digest;
  setJsonSetting(db, REVIEWED_KEY, all);
  return true;
}

const asked = new Set<string>();

/** The commands of `files` from ONE read of the folder, only when that whole read is what the
 *  person approved: what runs is what was checked. Null: unreviewed or unreadable, skip */
export function reviewedRepoCommands(
  folder: string,
  files: readonly string[],
  label: string,
): RepoCommand[] | null {
  const commands = readRepoCommands(folder);
  if (!commands) {
    logger.warn(`[RepoCommands] ${label} skipped: the repo's command files could not be read`);
    return null;
  }
  const wanted = commands.filter((c) => files.includes(c.file));
  if (wanted.length === 0) return [];
  const digest = commandsDigest(commands);
  let approved: string | undefined;
  try {
    approved = approvedDigest(getDb(), folder);
  } catch {
    return null;
  }
  if (approved === digest) return wanted;
  logger.warn(`[RepoCommands] ${label} skipped: the repo's commands are not reviewed`);
  const once = `${folderKey(folder)}\u0000${digest}`;
  if (!asked.has(once)) {
    asked.add(once);
    broadcast("repo:commands-review", { folder });
  }
  return null;
}
