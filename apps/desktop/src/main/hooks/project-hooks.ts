// Project hook scripts (T60) — exegol.yaml parsing + execution.
// Inspired by Orca's hook system: setup/archive scripts per project.

import { exec } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hookShell } from "../agents/shell-path";
import { parseFlatConfig } from "../lib/flat-config";
import { logger } from "../lib/logger";
import { inspectCommand } from "../security/command-guard";
import { repoHooksAllowed } from "../security/repo-commands";

const HOOK_TIMEOUT_MS = 120_000; // 2 minutes

interface ProjectHooks {
  setup?: string; // Runs after worktree creation
  archive?: string; // Runs before worktree deletion
}

/** exegol.yaml's `setup` and `archive`, read fresh and only once the person reviewed them */
function parseProjectHooks(projectPath: string, label: string): ProjectHooks | null {
  let content: string;
  try {
    content = readFileSync(join(projectPath, "exegol.yaml"), "utf-8");
  } catch {
    return null;
  }
  const hooks: ProjectHooks = {};
  for (const [key, value] of parseFlatConfig(content)) {
    if (key === "setup" || key === "archive") hooks[key] = value;
  }
  if (!hooks.setup && !hooks.archive) return null;
  return repoHooksAllowed(projectPath, label) ? hooks : null;
}

/**
 * Execute a hook script in the context of a worktree.
 * Non-blocking, returns a promise. Logs output/errors.
 */
function runHook(
  script: string,
  opts: {
    cwd: string;
    projectPath: string;
    worktreePath: string;
    branchName: string;
  },
): Promise<{ success: boolean; output: string }> {
  return new Promise((resolve) => {
    const env = {
      ...process.env,
      EXEGOL_ROOT_PATH: opts.projectPath,
      EXEGOL_WORKTREE_PATH: opts.worktreePath,
      EXEGOL_BRANCH: opts.branchName,
    };

    const verdict = inspectCommand(script);
    if (!verdict.ok) {
      logger.error(`[Hooks] Refused by safety guard (${verdict.reason})`);
      resolve({ success: false, output: `Refused by safety guard: ${verdict.reason}` });
      return;
    }

    logger.info("[Hooks] Running");

    exec(
      script,
      { cwd: opts.cwd, env, timeout: HOOK_TIMEOUT_MS, maxBuffer: 1024 * 1024, ...hookShell() },
      (err, stdout, stderr) => {
        if (err) {
          logger.warn(`[Hooks] Failed (exit ${err.code ?? "?"})`);
          resolve({ success: false, output: stderr || err.message });
        } else {
          logger.info("[Hooks] Completed");
          resolve({ success: true, output: stdout });
        }
      },
    );
  });
}

/**
 * Run the setup hook for a project after worktree creation.
 * Non-blocking — fires and forgets (logs result).
 */
export async function runSetupHook(
  projectPath: string,
  worktreePath: string,
  branchName: string,
): Promise<void> {
  const hooks = parseProjectHooks(projectPath, "exegol.yaml setup");
  if (!hooks?.setup) return;

  await runHook(hooks.setup, {
    cwd: worktreePath,
    projectPath,
    worktreePath,
    branchName,
  });
}

/**
 * Run the archive hook for a project before worktree deletion.
 * Blocking — waits for completion before proceeding with deletion.
 */
export async function runArchiveHook(
  projectPath: string,
  worktreePath: string,
  branchName: string,
): Promise<void> {
  const hooks = parseProjectHooks(projectPath, "exegol.yaml archive");
  if (!hooks?.archive) return;

  await runHook(hooks.archive, {
    cwd: worktreePath,
    projectPath,
    worktreePath,
    branchName,
  });
}
