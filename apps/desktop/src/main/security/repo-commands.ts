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

function readText(path: string): string | null {
  try {
    return readFileSync(path, "utf-8");
  } catch {
    return null;
  }
}

/** Read fresh on every call: an approval holds for the exact commands, so a cache could run stale ones */
export function readRepoCommands(folder: string): RepoCommand[] {
  const commands: RepoCommand[] = [];
  let lifecycleSeen = false;
  for (const file of REPO_COMMAND_FILES) {
    if (file === ".exegol/lifecycle.yml" && lifecycleSeen) continue;
    const content = readText(join(folder, file));
    if (content === null) continue;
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

export function repoCommandsReview(db: Database.Database, folder: string): RepoCommandsReview {
  const commands = readRepoCommands(folder);
  const digest = commandsDigest(commands);
  const approved = getJsonSetting<Record<string, string>>(db, REVIEWED_KEY, {})[folderKey(folder)];
  return { commands, digest, reviewed: commands.length === 0 || approved === digest };
}

/** Approves what the person saw: a file changed since then is refused, never approved unseen */
export function approveRepoCommands(
  db: Database.Database,
  folder: string,
  digest: string,
): boolean {
  if (commandsDigest(readRepoCommands(folder)) !== digest) return false;
  const all = getJsonSetting<Record<string, string>>(db, REVIEWED_KEY, {});
  all[folderKey(folder)] = digest;
  setJsonSetting(db, REVIEWED_KEY, all);
  return true;
}

const asked = new Set<string>();

/** Gate for the hooks a repo runs by itself. Unreviewed: skipped, and the person is asked once
 *  per set of commands per launch */
export function repoHooksAllowed(folder: string, label: string): boolean {
  let review: RepoCommandsReview;
  try {
    review = repoCommandsReview(getDb(), folder);
  } catch {
    return false;
  }
  if (review.reviewed) return true;
  logger.warn(`[RepoCommands] ${label} skipped: the repo's commands are not reviewed`);
  const once = `${folderKey(folder)}\u0000${review.digest}`;
  if (!asked.has(once)) {
    asked.add(once);
    broadcast("repo:commands-review", { folder });
  }
  return false;
}
