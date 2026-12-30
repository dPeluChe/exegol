/**
 * Lifecycle Scripts per Repo (T91)
 *
 * Reads .exegol/lifecycle.yaml from a project root and returns
 * deterministic setup/teardown/hook commands. Uses a simple
 * line-based parser since the format is flat key:value.
 */

import { exec } from "node:child_process";
import { hookShell } from "../agents/shell-path";
import { parseFlatConfig } from "../lib/flat-config";
import { logger } from "../lib/logger";
import { inspectCommand } from "../security/command-guard";
import { reviewedRepoCommands } from "../security/repo-commands";

const LIFECYCLE_FILES = [".exegol/lifecycle.yaml", ".exegol/lifecycle.yml"] as const;

// ─── Types ─────────────────────────────────────────────────────────────────

export interface LifecycleConfig {
  setup?: string;
  beforeAgent?: string;
  afterCommit?: string;
  teardown?: string;
}

// camelCase in YAML is fine, but also support snake_case variants
const KEY_ALIASES: Record<string, keyof LifecycleConfig> = {
  setup: "setup",
  beforeagent: "beforeAgent",
  before_agent: "beforeAgent",
  aftercommit: "afterCommit",
  after_commit: "afterCommit",
  teardown: "teardown",
};

const HOOK_TIMEOUT_MS = 120_000; // 2 minutes

// ─── Track which projects have had setup run this session ──────────────────

const setupRanThisSession = new Set<string>();

function hasRunSetup(projectPath: string): boolean {
  return setupRanThisSession.has(projectPath);
}

function markSetupRan(projectPath: string): void {
  setupRanThisSession.add(projectPath);
}

// ─── Loader ────────────────────────────────────────────────────────────────

/** .exegol/lifecycle.yaml (or .yml), only as the person reviewed it. Null when missing, without
 *  keys, unreviewed or unreadable */
export function loadLifecycleConfig(projectPath: string, label: string): LifecycleConfig | null {
  const commands = reviewedRepoCommands(projectPath, LIFECYCLE_FILES, label);
  if (!commands?.length) return null;
  return lifecycleFromEntries(commands.map((c) => [c.key, c.command]));
}

/**
 * Simple line-based parser for flat key:value YAML.
 * Supports comments (#), quoted values, and trailing comment stripping.
 */
export const parseLifecycleYaml = (content: string): LifecycleConfig | null =>
  lifecycleFromEntries(parseFlatConfig(content));

function lifecycleFromEntries(entries: Array<[string, string]>): LifecycleConfig | null {
  const config: LifecycleConfig = {};
  let hasKeys = false;
  for (const [rawKey, value] of entries) {
    const canonicalKey = KEY_ALIASES[rawKey.toLowerCase()];
    if (!canonicalKey) continue;
    config[canonicalKey] = value;
    hasKeys = true;
  }
  return hasKeys ? config : null;
}

// ─── Runner ────────────────────────────────────────────────────────────────

/**
 * Execute a lifecycle script in a given working directory.
 * Returns a promise with success/output. Non-fatal by design.
 */
export function runLifecycleScript(
  script: string,
  cwd: string,
  label: string,
): Promise<{ success: boolean; output: string }> {
  return new Promise((resolve) => {
    const verdict = inspectCommand(script);
    if (!verdict.ok) {
      logger.error(`[Lifecycle] ${label} refused by safety guard (${verdict.reason})`);
      resolve({ success: false, output: `Refused by safety guard: ${verdict.reason}` });
      return;
    }

    logger.info(`[Lifecycle] Running ${label}`);

    exec(
      script,
      { cwd, timeout: HOOK_TIMEOUT_MS, maxBuffer: 1024 * 1024, ...hookShell() },
      (err, stdout, stderr) => {
        if (err) {
          logger.warn(`[Lifecycle] ${label} failed (exit ${err.code ?? "?"})`);
          resolve({ success: false, output: stderr || err.message });
        } else {
          logger.info(`[Lifecycle] ${label} completed`);
          resolve({ success: true, output: stdout });
        }
      },
    );
  });
}

/**
 * Run the setup script for a project if it hasn't been run this session.
 * Non-blocking — caller should fire-and-forget or await as needed.
 */
export async function runSetupIfNeeded(projectPath: string): Promise<void> {
  if (hasRunSetup(projectPath)) return;

  const config = loadLifecycleConfig(projectPath, "setup");
  if (!config?.setup) return;

  markSetupRan(projectPath);
  await runLifecycleScript(config.setup, projectPath, "setup");
}
