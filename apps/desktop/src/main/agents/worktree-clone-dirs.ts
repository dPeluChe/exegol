import { randomBytes } from "node:crypto";
import { lstat, realpath, rename, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { execFileAsync } from "../lib/exec-file";
import { BUILD_DIRS } from "../lib/worktree-safety";
import { isPathInside, realpathSafe } from "../security/path-guard";

/** All clones of one worktree share this: a 1.2 GB node_modules (30k files) took 4.5 s on APFS */
const CLONE_BUDGET_MS = 60_000;

type Run = (file: string, args: string[], options: { timeout: number }) => Promise<unknown>;
/** Whether copy-on-write works from one real folder to another */
type CanClone = (fromReal: string, toReal: string) => Promise<boolean>;

const GLOB = /[*?[\]\\]/;

/** Pure: `!` patterns that may leave something inside `dir` out, so the whole folder is not cloned.
 *  A pattern with no `/` but a trailing one matches by name at any depth (gitignore) */
function excludedInside(dir: string, negations: readonly string[]): boolean {
  return negations.some((n) => {
    const anchored = n.replace(/\/+$/, "").includes("/");
    const body = n.replace(/^\/+/, "").replace(/\/+$/, "");
    if (!anchored || GLOB.test(body)) return true;
    return body === dir || body.startsWith(`${dir}/`) || dir.startsWith(`${body}/`);
  });
}

/**
 * Pure: the worktree-copy lines that name a dependency or build folder to clone whole
 * (`node_modules/`, `apps/web/.venv/`: a plain path ending in `/` whose last folder is one
 * Exegol treats as recreatable) apart from the file patterns. A folder a `!` line could reach
 * into is not cloned
 */
export function splitCloneDirs(patterns: readonly string[]): { dirs: string[]; files: string[] } {
  const negations = patterns.filter((p) => p.startsWith("!")).map((p) => p.slice(1));
  const dirs: string[] = [];
  const files: string[] = [];
  for (const p of patterns) {
    const parts = p.endsWith("/") ? p.slice(0, -1).split("/") : [];
    const plain =
      parts.length > 0 &&
      !GLOB.test(p) &&
      !p.startsWith("!") &&
      parts.every((s) => s && s !== "." && s !== ".." && s !== ".git");
    const dir = parts.join("/");
    if (!plain || !BUILD_DIRS.has(parts[parts.length - 1] as string)) files.push(p);
    else if (!excludedInside(dir, negations)) dirs.push(dir);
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

/** Pure: the filesystem type of the mount holding `path`, from `/sbin/mount` output */
export function mountTypeOf(mountOutput: string, path: string): string | null {
  let best: { at: string; type: string } | null = null;
  for (const line of mountOutput.split("\n")) {
    const m = / on (.+) \(([^,)]+)/.exec(line);
    if (!m) continue;
    const at = m[1] as string;
    const inside = at === "/" || path === at || path.startsWith(`${at}/`);
    if (inside && (!best || at.length > best.at.length)) best = { at, type: m[2] as string };
  }
  return best?.type ?? null;
}

/** macOS: `cp -c` clones only within one APFS volume and copies byte by byte otherwise */
const apfsSameVolume: CanClone = async (fromReal, toReal) => {
  const [a, b] = await Promise.all([stat(fromReal), stat(toReal)]);
  if (a.dev !== b.dev) return false;
  const { stdout } = (await execFileAsync("/sbin/mount", [])) as { stdout: string };
  return mountTypeOf(stdout, toReal) === "apfs";
};

/**
 * Clones each folder from the checkout into the new worktree with copy-on-write: a real folder
 * (not a link) inside the checkout, built in a temporary folder only this call writes, then
 * renamed into place where nothing is yet. On macOS both must be on one APFS volume (`cp -c`
 * would otherwise copy byte by byte); Linux's `--reflink=always` fails instead of copying
 */
export async function cloneDirs(
  sourceDir: string,
  worktreeDir: string,
  dirs: readonly string[],
  platform: NodeJS.Platform = process.platform,
  run: Run = execFileAsync,
  canClone: CanClone = platform === "darwin" ? apfsSameVolume : async () => true,
): Promise<{ cloned: number; skipped: number }> {
  const result = { cloned: 0, skipped: 0 };
  if (dirs.length === 0) return result;
  const srcReal = await realpath(sourceDir);
  const destReal = await realpath(worktreeDir);
  const deadline = Date.now() + CLONE_BUDGET_MS;
  for (const rel of dirs) {
    const from = join(sourceDir, rel);
    const to = join(worktreeDir, rel);
    const tmp = `${to}.exegol-clone-${randomBytes(4).toString("hex")}`;
    const ok = await (async () => {
      const left = deadline - Date.now();
      const cmd = cloneCommand(platform, from, tmp);
      if (!cmd || left <= 0) return false;
      const info = await lstat(from).catch(() => null);
      if (!info?.isDirectory()) return false;
      if (!isPathInside(srcReal, await realpath(from))) return false;
      if (await lstat(to).catch(() => null)) return false;
      // A linked folder on the way would write outside the worktree
      const parentReal = await realpathSafe(dirname(to));
      if (!isPathInside(destReal, parentReal)) return false;
      // Per folder: a mount inside either tree can put this one on another volume
      if (!(await canClone(await realpath(from), parentReal))) return false;
      try {
        await run(cmd[0], cmd[1], { timeout: left });
        // Something put the folder there meanwhile (an install): it stays, the clone goes. A folder
        // still empty made between this check and the rename can be replaced (no exclusive rename)
        if (await lstat(to).catch(() => null)) return false;
        await rename(tmp, to);
        return true;
      } finally {
        await rm(tmp, { recursive: true, force: true }).catch(() => {});
      }
    })().catch(() => false);
    if (ok) result.cloned++;
    else result.skipped++;
  }
  return result;
}
