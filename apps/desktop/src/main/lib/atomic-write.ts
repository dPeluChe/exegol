import { randomBytes } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { renameWithRetry } from "./rename-retry";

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
