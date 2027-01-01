import { randomBytes } from "node:crypto";
import {
  accessSync,
  chmodSync,
  constants,
  lstatSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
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

/** `writeFileAtomic` for a caller that must not yield between its read and its write. A link at `path`
 *  is replaced, never followed */
export function writeFileAtomicSync(path: string, content: string, mode = 0o644): void {
  const tmp = `${path}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    writeFileSync(tmp, content, { encoding: "utf-8", mode: 0o600, flag: "wx" });
    chmodSync(tmp, mode);
    renameSyncWithRetry(tmp, path);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
}

const STALE_TEMP_MS = 24 * 3_600_000;

/** What a write that died left beside the file: a copy of it, keys included. Nothing else cleans
 *  the person's own folders */
export function removeStaleTemps(path: string): void {
  try {
    const target = linkTarget(path);
    const name = basename(target);
    for (const entry of readdirSync(dirname(target))) {
      if (!entry.startsWith(`${name}.`)) continue;
      if (!/^[0-9a-f]{12}\.tmp$/.test(entry.slice(name.length + 1))) continue;
      const temp = join(dirname(target), entry);
      if (Date.now() - lstatSync(temp).mtimeMs > STALE_TEMP_MS) rmSync(temp, { force: true });
    }
  } catch {
    // The write itself reports a folder it cannot use
  }
}

/** A link whose target does not exist yet is still a link: what it names is written */
function linkTarget(path: string): string {
  if (!lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) return path;
  // The system's answer: `alias/../file` in a link goes through the folder alias names
  if (statSync(path, { throwIfNoEntry: false })) return realpathSync.native(path);
  let target = path;
  for (let hops = 0; hops < 40; hops++) {
    if (!lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) return target;
    // Relative to where the link really is: its folder can be a link too
    target = resolve(realpathSync(dirname(target)), readlinkSync(target));
  }
  throw new Error("Too many links");
}

/** The same, synchronous, for a config file the person also owns: an existing one keeps its mode, a
 *  symlink (a dotfiles folder) stays a link, and a read-only file is refused, which a rename is not */
export function writeConfigAtomicSync(path: string, content: string): void {
  const current = statSync(path, { throwIfNoEntry: false });
  const target = linkTarget(path);
  removeStaleTemps(target);
  if (current) accessSync(target, constants.W_OK);
  writeFileAtomicSync(target, content, current ? current.mode & 0o777 : 0o600);
}
