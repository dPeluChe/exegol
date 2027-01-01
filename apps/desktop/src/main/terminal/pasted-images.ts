import { lstat, mkdtemp, readdir, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { logger } from "../lib/logger";

const PREFIX = "exegol-paste-";
const FILE = "image.png";
/** What `savePastedImage` makes, and the loose files of builds before 0.6.2 */
const OURS = /^exegol-paste-(?:[A-Za-z0-9]{6}|\d+\.png)$/;
/** A session can read the path again days later */
const KEEP_MS = 7 * 24 * 3_600_000;

/** A pasted image in a folder of its own, readable by this user only: the temp folder is shared on
 *  Linux. Returns its path, which is typed into the terminal */
export async function savePastedImage(png: Buffer, root = tmpdir()): Promise<string> {
  const path = join(await mkdtemp(join(root, PREFIX)), FILE);
  await writeFile(path, png, { mode: 0o600, flag: "wx" });
  return path;
}

/** Fails, with everything still there, for a folder that holds anything but the image */
async function removePasteFolder(path: string): Promise<void> {
  const inside = await readdir(path);
  if (inside.length === 1 && inside[0] === FILE) await unlink(join(path, FILE));
  await rmdir(path);
}

/** Removes this user's pasted images older than a week */
export async function sweepPastedImages(root = tmpdir(), now = Date.now()): Promise<number> {
  const uid = process.getuid?.();
  let removed = 0;
  for (const name of await readdir(root).catch(() => [])) {
    if (!OURS.test(name)) continue;
    const path = join(root, name);
    const info = await lstat(path).catch(() => null);
    if (!info || now - info.mtimeMs < KEEP_MS || (uid !== undefined && info.uid !== uid)) continue;
    try {
      if (info.isDirectory()) await removePasteFolder(path);
      else if (info.isFile() && name.endsWith(".png")) await unlink(path);
      else continue;
      removed++;
    } catch {
      // Another program's folder, or a file in use: the next sweep tries again
    }
  }
  if (removed > 0) logger.info(`[Housekeeping] removed ${removed} pasted image(s)`);
  return removed;
}
