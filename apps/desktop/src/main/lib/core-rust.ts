import { logger } from "./logger";

// The Rust native module (git2, processing, process memory).
// Resolution order:
// 1. Normal require (dev mode + any classic node_modules install).
// 2. `process.resourcesPath/core-rust` — packaged app via electron-builder's
//    extraResources. This is where we land in production because
//    @exegol/core-rust is a bun workspace symlink that lives at the repo
//    root's node_modules and electron-builder doesn't resolve it through
//    the usual apps/desktop node_modules collection.

type CoreRust = typeof import("@exegol/core-rust");

let loaded: { mod: CoreRust | null } | null = null;

/** Loaded on first use, not at import: modules that only may need it never run this at load */
export function loadCoreRust(): CoreRust | null {
  loaded ??= { mod: requireCoreRust() };
  return loaded.mod;
}

function requireCoreRust(): CoreRust | null {
  try {
    return require("@exegol/core-rust");
  } catch {
    try {
      const electron = require("electron") as { app?: { isPackaged?: boolean } } | undefined;
      if (electron?.app?.isPackaged && process.resourcesPath) {
        const path = require("node:path") as typeof import("node:path");
        const mod = require(path.join(process.resourcesPath, "core-rust")) as CoreRust;
        logger.info("[AgentManager] Loaded @exegol/core-rust from resourcesPath fallback");
        return mod;
      }
      throw new Error("not packaged, no fallback");
    } catch (err) {
      logger.warn(
        `[AgentManager] @exegol/core-rust native module not available — worktrees + Rust git/diff disabled: ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }
}
