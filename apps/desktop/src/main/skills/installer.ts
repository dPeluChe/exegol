import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import type {
  SkillInstallRequest,
  SkillInstallResult,
  SkillLockEntry,
  SkillLockFile,
  SkillSource,
} from "@exegol/shared";
import { writeFileAtomicSync } from "../lib/atomic-write";
import { execFileAsync } from "../lib/exec-file";
import { logger } from "../lib/logger";
import { isPathInside } from "../security/path-guard";
import { getTrustLevel } from "./curated-registry";
import { getCanonicalSkillsDir, getProjectSkillsDir } from "./paths";

const LOCK_FILE_NAME = "skills-lock.json";
const NAME_RE = /^[a-z][a-z0-9-]{0,63}$/;
const MAX_SKILL_SIZE = 100 * 1024; // 100KB
// The largest skill of the public collections has 156 files and 6 MB (2027-01)
const MAX_FOLDER_FILES = 1000;
const MAX_FOLDER_BYTES = 25 * 1024 * 1024;

// ─── Public API ─────────────────────────────────────────────────────────────

export async function installFromGitHub(request: SkillInstallRequest): Promise<SkillInstallResult> {
  const result: SkillInstallResult = { installed: [], skipped: [], errors: [] };

  const parsed = parseRepoIdentifier(request.repo);
  if (!parsed) {
    result.errors.push(`Invalid repo identifier: ${request.repo}`);
    return result;
  }

  const targetDir =
    request.scope === "project" && request.projectPath
      ? getProjectSkillsDir(request.projectPath)
      : getCanonicalSkillsDir();

  mkdirSync(targetDir, { recursive: true });

  // Clone to temp
  const tmpDir = mkdtempSync(join(tmpdir(), "exegol-skill-"));
  try {
    const cloneUrl = `https://github.com/${parsed.owner}/${parsed.repo}.git`;
    try {
      await execFileAsync("git", ["clone", "--depth", "1", cloneUrl, `${tmpDir}/repo`], {
        timeout: 60_000,
      });
    } catch {
      result.errors.push(`Failed to clone ${cloneUrl}`);
      return result;
    }

    const repoDir = join(tmpDir, "repo");

    // Get commit SHA
    let commitSha: string | undefined;
    try {
      const { stdout } = await execFileAsync("git", ["rev-parse", "HEAD"], {
        cwd: repoDir,
        encoding: "utf-8",
      });
      commitSha = stdout.trim();
    } catch {
      // non-critical
    }

    // Discover SKILL.md files
    const skillDirs = discoverSkillDirs(repoDir);
    if (skillDirs.length === 0) {
      result.errors.push("No SKILL.md files found in repository");
      return result;
    }

    const trust = getTrustLevel(`${parsed.owner}/${parsed.repo}`);
    const lock = readLockFile(targetDir);

    for (const skillDir of skillDirs) {
      const skillFile = join(skillDir, "SKILL.md");
      const validation = validateSkillFile(skillFile);
      if (!validation.valid) {
        result.errors.push(`${basename(skillDir)}: ${validation.reason}`);
        continue;
      }

      const name = basename(skillDir);
      const source = realpathSync(skillDir);
      const refused = folderRefusal(source);
      if (refused) {
        result.errors.push(`${name}: ${refused}`);
        continue;
      }
      const destDir = join(targetDir, name);

      if (existsSync(destDir)) {
        result.skipped.push(name);
        continue;
      }

      cpSync(source, destDir, { recursive: true });

      // Update lock entry
      const checksum = hashFile(skillFile);
      const origin: SkillSource = {
        type: "github",
        repo: `${parsed.owner}/${parsed.repo}`,
        commitSha,
        installedAt: Date.now(),
        trust,
      };

      upsertLockEntry(lock, { name, source: origin, checksum });
      result.installed.push(name);
    }

    writeLockFile(targetDir, lock);
    logger.info(
      `[SkillInstaller] Installed ${result.installed.length} skills from ${parsed.owner}/${parsed.repo}`,
    );
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }

  return result;
}

export function uninstallSkill(
  skillName: string,
  scope: "global" | "project",
  projectPath?: string,
): boolean {
  const targetDir =
    scope === "project" && projectPath ? getProjectSkillsDir(projectPath) : getCanonicalSkillsDir();

  const skillDir = join(targetDir, skillName);
  if (!existsSync(skillDir)) return false;

  rmSync(skillDir, { recursive: true });

  const lock = readLockFile(targetDir);
  lock.skills = lock.skills.filter((e) => e.name !== skillName);
  writeLockFile(targetDir, lock);

  logger.info(`[SkillInstaller] Uninstalled skill: ${skillName}`);
  return true;
}

// ─── Repo parsing ───────────────────────────────────────────────────────────

function parseRepoIdentifier(input: string): { owner: string; repo: string } | null {
  // Accept "owner/repo" or "https://github.com/owner/repo"
  const cleaned = input
    .replace(/^https?:\/\/github\.com\//, "")
    .replace(/\.git$/, "")
    .replace(/\/$/, "");

  const parts = cleaned.split("/");
  if (parts.length !== 2) return null;

  const [owner, repo] = parts;
  if (!owner || !repo) return null;

  // Basic validation — alphanumeric + hyphens + underscores + dots
  const validPart = /^[a-zA-Z0-9._-]+$/;
  if (!validPart.test(owner) || !validPart.test(repo)) return null;

  return { owner, repo };
}

// ─── Skill discovery in cloned repo ─────────────────────────────────────────

/** A link to nothing or to itself is no folder, and must not hide the skills after it */
function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function discoverSkillDirs(rootDir: string): string[] {
  const dirs: string[] = [];

  // Search order: root subdirs, skills/, .agents/skills/, .claude/skills/
  const searchRoots = [
    rootDir,
    join(rootDir, "skills"),
    join(rootDir, ".agents", "skills"),
    join(rootDir, ".claude", "skills"),
  ];

  for (const searchRoot of searchRoots) {
    if (!existsSync(searchRoot)) continue;

    // Check if searchRoot itself has SKILL.md (single-skill repo)
    if (existsSync(join(searchRoot, "SKILL.md")) && searchRoot !== rootDir) {
      dirs.push(searchRoot);
      continue;
    }

    try {
      for (const entry of readdirSync(searchRoot)) {
        const entryPath = join(searchRoot, entry);
        if (!isFolder(entryPath)) continue;
        if (existsSync(join(entryPath, "SKILL.md"))) {
          dirs.push(entryPath);
        }
      }
    } catch {
      // skip unreadable
    }
  }

  // Only what is in the clone, links followed, and one per name
  const clone = realpathSync(rootDir);
  const seen = new Set<string>();
  return dirs.filter((d) => {
    if (!isPathInside(clone, realpathSync(d))) return false;
    const name = basename(d);
    if (seen.has(name)) return false;
    seen.add(name);
    return true;
  });
}

// ─── Validation ─────────────────────────────────────────────────────────────

function validateSkillFile(filePath: string): { valid: boolean; reason?: string } {
  if (!existsSync(filePath)) {
    return { valid: false, reason: "SKILL.md not found" };
  }

  const stat = lstatSync(filePath);
  if (!stat.isFile()) return { valid: false, reason: "SKILL.md is not a regular file" };
  if (stat.size > MAX_SKILL_SIZE) {
    return { valid: false, reason: `SKILL.md exceeds ${MAX_SKILL_SIZE / 1024}KB` };
  }

  const dirName = basename(join(filePath, ".."));
  if (!NAME_RE.test(dirName)) {
    return { valid: false, reason: `Invalid directory name: ${dirName}` };
  }

  // Check for path traversal patterns in content
  const content = readFileSync(filePath, "utf-8");
  if (/\.\.[\\/]/.test(content)) {
    return { valid: false, reason: "Content contains path traversal patterns" };
  }

  return { valid: true };
}

/** Why a skill's folder is not copied, or null. Its links are refused, not left out: the skill would
 *  be installed without the files it names */
function folderRefusal(root: string): string | null {
  let files = 0;
  let bytes = 0;
  const pending = [root];
  for (let dir = pending.pop(); dir !== undefined; dir = pending.pop()) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        pending.push(path);
        continue;
      }
      if (!entry.isFile()) return `${relative(root, path)} is a link, not a file`;
      files++;
      bytes += lstatSync(path).size;
      if (files > MAX_FOLDER_FILES) return `more than ${MAX_FOLDER_FILES} files`;
      if (bytes > MAX_FOLDER_BYTES) return `larger than ${MAX_FOLDER_BYTES / 1024 / 1024} MB`;
    }
  }
  return null;
}

// ─── Lock file ──────────────────────────────────────────────────────────────

export function readLockFile(skillsDir: string): SkillLockFile {
  const lockPath = join(skillsDir, LOCK_FILE_NAME);
  if (!existsSync(lockPath)) {
    return { version: 1, skills: [] };
  }
  try {
    const lock = JSON.parse(readFileSync(lockPath, "utf-8")) as SkillLockFile;
    if (Array.isArray(lock?.skills)) return lock;
  } catch {
    // Said below
  }
  logger.warn(
    "[SkillInstaller] skills-lock.json is not readable: where its skills came from is lost",
  );
  return { version: 1, skills: [] };
}

const lockCache = new Map<string, { lock: SkillLockFile; at: number }>();
const LOCK_TTL_MS = 10_000;

/** For discovery, which asks once per skill. Never for a caller that writes the lock back */
export function readLockFileCached(skillsDir: string): SkillLockFile {
  const cached = lockCache.get(skillsDir);
  if (cached && Date.now() - cached.at < LOCK_TTL_MS) return cached.lock;
  const lock = readLockFile(skillsDir);
  lockCache.set(skillsDir, { lock, at: Date.now() });
  return lock;
}

export function writeLockFile(skillsDir: string, lock: SkillLockFile): void {
  lockCache.delete(skillsDir);
  writeFileAtomicSync(join(skillsDir, LOCK_FILE_NAME), JSON.stringify(lock, null, 2));
}

function upsertLockEntry(lock: SkillLockFile, entry: SkillLockEntry): void {
  const idx = lock.skills.findIndex((e) => e.name === entry.name);
  if (idx >= 0) {
    lock.skills[idx] = entry;
  } else {
    lock.skills.push(entry);
  }
}

function hashFile(filePath: string): string {
  const content = readFileSync(filePath);
  return createHash("sha256").update(content).digest("hex");
}
