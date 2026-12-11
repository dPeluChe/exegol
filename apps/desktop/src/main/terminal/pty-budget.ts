import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";

// Shares of kern.tty.ptmx_max that get one warning each per sidecar
export const PTY_WARN_LEVELS = [0.8, 0.95] as const;

/** The highest warn level `inUse` reached above `warned` (the last one logged), else null */
export function ptyWarnLevel(inUse: number, max: number, warned: number): number | null {
  if (max <= 0) return null;
  const reached = PTY_WARN_LEVELS.filter((l) => inUse >= max * l && l > warned);
  return reached.at(-1) ?? null;
}

/** macOS only: kern.tty.ptmx_max, read once per sidecar; null elsewhere or unread */
export function readPtyMax(): number | null {
  if (process.platform !== "darwin") return null;
  try {
    const max = Number(execFileSync("/usr/sbin/sysctl", ["-n", "kern.tty.ptmx_max"]).toString());
    return Number.isFinite(max) && max > 0 ? max : null;
  } catch {
    return null;
  }
}

/** System-wide ptys in use: macOS has one /dev/ttysNNN per allocated pty; null when unread (EMFILE) */
export function countPtys(): number | null {
  try {
    return readdirSync("/dev").filter((n) => /^ttys\d+$/.test(n)).length;
  } catch {
    return null;
  }
}

/** Logs the count once, then a warning per level crossed; call after each spawn */
export function createPtyWatch(
  log: (line: string, important?: boolean) => void,
  read = { max: readPtyMax, count: countPtys },
) {
  const max = read.max();
  let warned = 0;
  return {
    check(when: "start" | "spawn"): void {
      if (max === null) return;
      const inUse = read.count();
      if (inUse === null) return;
      if (when === "start") log(`ptys in use: ${inUse} of ${max}`, true);
      const level = ptyWarnLevel(inUse, max, warned);
      if (level === null) return;
      warned = level;
      log(
        `WARN ptys in use: ${inUse} of ${max} (${Math.round(level * 100)}%); new terminals fail at the limit`,
        true,
      );
    },
  };
}
