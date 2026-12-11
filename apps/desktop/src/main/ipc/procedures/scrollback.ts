import { existsSync, mkdirSync } from "node:fs";
import { access, mkdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { app } from "electron";
import { z } from "zod";
import { writeFileAtomic } from "../../lib/atomic-write";
import { isPathInside } from "../../security/path-guard";
import { getPtyHost } from "../../terminal/pty-host";
import { publicProcedure, router } from "../trpc";

// Only allow safe characters in agentId (nanoid alphabet + underscore/hyphen)
const safeAgentIdPattern = /^[a-zA-Z0-9_-]+$/;

function getScrollbackDir(): string {
  const dir = join(app.getPath("userData"), "scrollback");
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function scrollbackFile(agentId: string, ext: "log" | "serialized"): string {
  if (!safeAgentIdPattern.test(agentId)) {
    throw new Error(`Invalid agentId: ${agentId}`);
  }
  const dir = getScrollbackDir();
  const filePath = resolve(dir, `${agentId}.${ext}`);
  // The id regex is the guard; this is the backstop, boundary-aware unlike a prefix check
  if (!isPathInside(dir, filePath)) {
    throw new Error(`Path traversal detected for agentId: ${agentId}`);
  }
  return filePath;
}

const fileExists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

const getScrollbackPath = (agentId: string) => scrollbackFile(agentId, "log");
const getSerializedPath = (agentId: string) => scrollbackFile(agentId, "serialized");

export const scrollbackRouter = router({
  /** Get scrollback content. Prefers: live snapshot > serialized file > raw log. */
  get: publicProcedure.input(z.object({ agentId: z.string() })).query(async ({ input }) => {
    // T36: Try live headless emulator snapshot first (most up-to-date)
    const ptyHost = getPtyHost();
    if (ptyHost.isAlive(input.agentId)) {
      const snapshot = ptyHost.getSnapshot(input.agentId);
      if (snapshot) return snapshot;
    }

    // Try serialized state file (renderer-persisted, highest fidelity)
    const serialized = await readFile(getSerializedPath(input.agentId), "utf-8").catch(() => null);
    if (serialized !== null) return serialized;

    // Fall back to raw scrollback log (headless emulator periodic snapshots)
    const filePath = getScrollbackPath(input.agentId);
    if (!(await fileExists(filePath))) return null;
    return readFile(filePath, "utf-8");
  }),

  exists: publicProcedure.input(z.object({ agentId: z.string() })).query(async ({ input }) => {
    return (
      (await fileExists(getSerializedPath(input.agentId))) ||
      (await fileExists(getScrollbackPath(input.agentId)))
    );
  }),

  /** Save serialized terminal state (called from renderer when agent stops). */
  saveSerialized: publicProcedure
    .input(z.object({ agentId: z.string(), content: z.string() }))
    .mutation(async ({ input }) => {
      const filePath = getSerializedPath(input.agentId);
      await mkdir(getScrollbackDir(), { recursive: true });
      await writeFileAtomic(filePath, input.content);
      return { success: true };
    }),
});

export { getScrollbackPath };
