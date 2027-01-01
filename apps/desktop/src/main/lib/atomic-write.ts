import { randomBytes } from "node:crypto";
import {
  accessSync,
  chmodSync,
  constants,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { renameSyncWithRetry, renameWithRetry } from "./rename-retry";

/** Readers see the old file or the new one whole: an async write to the final path yields while
 *  the file is truncated or half written */
export async function writeFileAtomic(path: string, content: string): Promise<void> {
  const tmp = `${path}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    await writeFile(tmp, content, "utf-8");
    await renameWithRetry(tmp, path);
  } catch (err) {
    await rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

/** The same, synchronous, for a config file the person also owns: an existing one keeps its mode, a
 *  symlink (a dotfiles folder) stays a link, and a read-only file is refused, which a rename is not */
export function writeConfigAtomicSync(path: string, content: string): void {
  const current = statSync(path, { throwIfNoEntry: false });
  const target = current ? realpathSync(path) : path;
  if (current) accessSync(target, constants.W_OK);
  const tmp = `${target}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    writeFileSync(tmp, content, { encoding: "utf-8", mode: 0o600, flag: "wx" });
    if (current) chmodSync(tmp, current.mode & 0o777);
    renameSyncWithRetry(tmp, target);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
}
