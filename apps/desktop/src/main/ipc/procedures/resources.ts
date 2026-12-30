import os from "node:os";
import { type LauncherFolder, PREFERRED_PORTS_KEY, type ProjectDetect } from "@exegol/shared";
import type Database from "libsql";
import { z } from "zod";
import { getProject } from "../../db/queries";
import { getAppSettings, getJsonSetting, setJsonSetting } from "../../db/queries/settings";
import { inspectCommand } from "../../security/command-guard";
import { repoCommandsReview } from "../../security/repo-commands";
import { readBackgroundWork } from "../../system/background-work";
import { killDevServer, listDevServers } from "../../system/dev-servers";
import { getProjectPorts } from "../../system/ports";
import { detectProject } from "../../system/project-detect";
import {
  getMetricsHistory,
  getProjectMetrics,
  getSidecarMemoryMetrics,
  getSystemMetrics,
} from "../../system/resources";
import { readSessionProcesses } from "../../system/session-processes-read";
import { publicProcedure, router } from "../trpc";

// ─── Preferred Ports (per-project, stored in settings table) ──────────────

const RUN_PINS_KEY = "project_run_pins";

const EMPTY_DETECT: ProjectDetect = { folders: [], editor: null, fileManager: "" };

async function launcherDetect(db: Database.Database, projectId: string, fresh: boolean) {
  const project = getProject(db, projectId);
  if (!project) return EMPTY_DETECT;
  const settings = getAppSettings(db);
  const detect = await detectProject(
    {
      projectPath: project.path,
      ide: project.ide ?? settings.defaultIde,
      customIdePath: settings.customIdePath,
    },
    fresh,
  );
  return { ...detect, folders: detect.folders.map((f) => withReview(db, f)) };
}

const ACTIONS_FILE = ".exegol/actions.yaml";

/** Actions come from the same reviewed read, never the 60 s script cache: a set changed and
 *  approved since that cache would otherwise offer commands nobody saw */
function withReview(db: Database.Database, folder: LauncherFolder): LauncherFolder {
  const review = repoCommandsReview(db, folder.path);
  const scripts = folder.scripts.filter((s) => s.source !== ACTIONS_FILE);
  if (!review.reviewed) return { ...folder, scripts, unreviewed: review.commands.length };
  const actions = review.commands
    .filter((c) => c.file === ACTIONS_FILE && inspectCommand(c.command).ok)
    .map((c) => ({ name: c.key, command: c.command, source: ACTIONS_FILE }));
  return { ...folder, scripts: [...scripts, ...actions] };
}

export const resourcesRouter = router({
  system: publicProcedure.query(() => {
    // Returns cached metrics — no async, no blocking. Collector runs in background.
    return getSystemMetrics();
  }),

  /** Last 30 metrics snapshots for sparkline charts */
  history: publicProcedure.query(() => {
    return getMetricsHistory();
  }),

  project: publicProcedure
    .input(
      z.object({
        projectId: z.string(),
        projectPath: z.string(),
        projectName: z.string(),
      }),
    )
    .query(({ input }) => getProjectMetrics(input.projectPath, input.projectId, input.projectName)),

  ports: publicProcedure.input(z.object({ projectPath: z.string() })).query(async ({ input }) => {
    return getProjectPorts(input.projectPath);
  }),

  /** Every port the user's processes listen on, with project and Exegol terminal */
  devServers: publicProcedure.query(({ ctx }) => listDevServers(ctx.db)),

  killDevServer: publicProcedure
    .input(z.object({ pid: z.number().int().positive() }))
    .mutation(({ ctx, input }) => killDevServer(ctx.db, input.pid)),

  /** Preferred port per project */
  preferredPort: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .query(({ ctx, input }) => {
      const ports = getJsonSetting<Record<string, number>>(ctx.db, PREFERRED_PORTS_KEY, {});
      return ports[input.projectId] ?? null;
    }),

  setPreferredPort: publicProcedure
    .input(z.object({ projectId: z.string(), port: z.number() }))
    .mutation(({ ctx, input }) => {
      const current = getJsonSetting<Record<string, number>>(ctx.db, PREFERRED_PORTS_KEY, {});
      current[input.projectId] = input.port;
      setJsonSetting(ctx.db, PREFERRED_PORTS_KEY, current);
      return input.port;
    }),

  /** T204: the launcher's folders (root + subfolders, kind, commands), editor and file manager */
  projectDetect: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .query(({ ctx, input }) => launcherDetect(ctx.db, input.projectId, false)),

  /** The launcher's refresh: folders, scripts and IDEs detected again, caches bypassed */
  refreshProjectDetect: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .mutation(({ ctx, input }) => launcherDetect(ctx.db, input.projectId, true)),

  /** Pinned run commands per project, as "rel\u0000command" keys */
  runPins: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .query(
      ({ ctx, input }) =>
        getJsonSetting<Record<string, string[]>>(ctx.db, RUN_PINS_KEY, {})[input.projectId] ?? [],
    ),

  toggleRunPin: publicProcedure
    .input(z.object({ projectId: z.string(), key: z.string().max(2000) }))
    .mutation(({ ctx, input }) => {
      const all = getJsonSetting<Record<string, string[]>>(ctx.db, RUN_PINS_KEY, {});
      const pins = all[input.projectId] ?? [];
      all[input.projectId] = pins.includes(input.key)
        ? pins.filter((k) => k !== input.key)
        : [...pins, input.key];
      setJsonSetting(ctx.db, RUN_PINS_KEY, all);
      return all[input.projectId];
    }),

  sessionProcesses: publicProcedure.query(({ ctx }) => readSessionProcesses(ctx.db)),

  /** Sessions whose terminal still runs something of theirs at the prompt (a server, a job) */
  backgroundWork: publicProcedure.query(({ ctx }) => readBackgroundWork(ctx.db)),

  /** One-minute load and core count: auto-resume holds while the machine is this busy (0 on Windows) */
  machineLoad: publicProcedure.query(() => ({
    load: os.loadavg()[0] ?? 0,
    cores: os.cpus().length,
  })),

  /** T143: per-session PTY ring buffer memory usage + PTY count */
  sidecarMemory: publicProcedure.query(async () => getSidecarMemoryMetrics()),
});
