import { lstat, realpath, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { execFileAsync } from "../lib/exec-file";
import { BUILD_DIRS } from "../lib/worktree-safety";
import { isPathInside, realpathSafe } from "../security/path-guard";

/** A 1.2 GB node_modules (30k files) took 4.5 s on APFS; a cap for much larger trees */
const CLONE_TIMEOUT_MS = 120_000;

type Run = (file: string, args: string[], options: { timeout: number }) => Promise<unknown>;

/**
 * Pure: the worktree-copy lines that name a dependency or build folder to clone whole
 * (`node_modules/`, `apps/web/.venv/`: a plain path ending in `/` whose last folder is one
 * Exegol treats as recreatable) apart from the file patterns
 */
export function splitCloneDirs(patterns: readonly string[]): { dirs: string[]; files: string[] } {
  const dirs: string[] = [];
  const files: string[] = [];
  for (const p of patterns) {
    const parts = p.endsWith("/") ? p.slice(0, -1).split("/") : [];
    const plain =
      parts.length > 0 &&
      !/[*?[\]!\\]/.test(p) &&
      parts.every((s) => s && s !== "." && s !== ".." && s !== ".git");
    if (plain && BUILD_DIRS.has(parts[parts.length - 1] as string)) dirs.push(parts.join("/"));
    else files.push(p);
  }
  return { dirs, files };
}

/** Pure: the copy-on-write clone command per platform; null where Exegol does not clone */
export function cloneCommand(
  platform: NodeJS.Platform,
  from: string,
  to: string,
): [string, string[]] | null {
  // No plain-copy fallback: without copy-on-write a dependency tree costs its full size again
  if (platform === "darwin") return ["/bin/cp", ["-c", "-R", from, to]];
  if (platform === "linux") return ["cp", ["-R", "--reflink=always", from, to]];
  return null;
}

/**
 * Clones each folder from the checkout into the new worktree with copy-on-write: a real folder
 * (not a link) inside the checkout, to a place inside the worktree that does not exist yet.
 * Skipped where the platform or the disk cannot clone
 */
export async function cloneDirs(
  sourceDir: string,
  worktreeDir: string,
  dirs: readonly string[],
  platform: NodeJS.Platform = process.platform,
  run: Run = execFileAsync,
): Promise<{ cloned: number; skipped: number }> {
  const result = { cloned: 0, skipped: 0 };
  if (dirs.length === 0) return result;
  const srcReal = await realpath(sourceDir);
  const destReal = await realpath(worktreeDir);
  for (const rel of dirs) {
    const from = join(sourceDir, rel);
    const to = join(worktreeDir, rel);
    const ok = await (async () => {
      const info = await lstat(from).catch(() => null);
      if (!info?.isDirectory()) return false;
      if (!isPathInside(srcReal, await realpath(from))) return false;
      if (await lstat(to).catch(() => null)) return false;
      // A linked folder on the way would write outside the worktree
      if (!isPathInside(destReal, await realpathSafe(dirname(to)))) return false;
      const cmd = cloneCommand(platform, from, to);
      if (!cmd) return false;
      try {
        await run(cmd[0], cmd[1], { timeout: CLONE_TIMEOUT_MS });
      } catch (err) {
        // A disk that cannot clone fails part way: a half tree is worse than none
        await rm(to, { recursive: true, force: true }).catch(() => {});
        throw err;
      }
      return true;
    })().catch(() => false);
    if (ok) result.cloned++;
    else result.skipped++;
  }
  return result;
}
