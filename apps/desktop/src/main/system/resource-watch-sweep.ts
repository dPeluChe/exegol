import { cpus } from "node:os";
import type { SessionProcesses } from "@exegol/shared";
import { powerMonitor } from "electron";
import type Database from "libsql";
import { displayName } from "../agents/idle-suspend-sweep";
import { type LiveSessionProcess, listLiveSessionProcesses } from "../db/queries/agent-live";
import { getAppSettings } from "../db/queries/settings";
import { broadcast } from "../lib/event-bus";
import { execFileAsync } from "../lib/exec-file";
import { logger } from "../lib/logger";
import { trackTask } from "../lib/main-stalls";
import { untilQuit } from "../lib/until-quit";
import { getNotificationBus } from "../notifications/bus";
import {
  busiestProgram,
  type CpuEpisodes,
  type CpuSample,
  cpuAlerts,
  cpuLoads,
  cpuSample,
  dropUnalerted,
  formatCores,
  measureCpu,
  sessionsOf,
  toReport,
} from "./cpu-watch";
import {
  describeSession,
  formatGb,
  GB_KB,
  heaviestProgram,
  memoryAlerts,
  pressureDue,
  pressureLine,
} from "./memory-watch";
import { type ProcRow, readProcessTable, readProcessTablePatiently } from "./process-table";
import { indexProcesses, type ProcIndex } from "./process-tree";
import { sessionProcesses } from "./session-processes";

const CHECK_MS = 60_000;
/** The shell promotion poll reads the table every few seconds: take its read when recent */
const TABLE_MAX_AGE_MS = 30_000;
const memoryAlerted = new Map<string, number>();
const cpuEpisodes: CpuEpisodes = new Map();
let lastCpu: CpuSample | null = null;
let pressureWarnedAt = 0;
let timer: ReturnType<typeof setInterval> | null = null;

function forgetCpu(): void {
  cpuEpisodes.clear();
  lastCpu = null;
}

async function pressureLevel(): Promise<number> {
  if (process.platform !== "darwin") return 1;
  try {
    const { stdout } = await execFileAsync(
      "sysctl",
      ["-n", "kern.memorystatus_vm_pressure_level"],
      {
        timeout: 2_000,
      },
    );
    return Number(stdout.trim()) || 1;
  } catch {
    return 1;
  }
}

async function readTable(): Promise<{ rows: ProcRow[]; at: number } | null> {
  for (const read of [readProcessTable, readProcessTablePatiently]) {
    const rows = await read({ maxAgeMs: TABLE_MAX_AGE_MS }).catch(() => null);
    if (rows) return { rows, at: read.measuredAt() };
  }
  return null;
}

function raiseAlert(session: LiveSessionProcess, title: string, body: string, at: number): void {
  // An attention event: a project set to "needs me" still hears it, the machine is at stake
  getNotificationBus().emit({
    type: "agent:attention",
    title,
    body,
    agentId: session.id,
    projectId: session.projectId,
    at,
  });
  broadcast("agent:resource-alert", {
    agentId: session.id,
    projectId: session.projectId,
    reason: title,
  });
}

function checkMemory(
  sessions: SessionProcesses[],
  byId: Map<string, LiveSessionProcess>,
  limitGb: number,
  now: number,
): void {
  for (const alert of memoryAlerts(sessions, limitGb * GB_KB, memoryAlerted)) {
    const s = byId.get(alert.agentId);
    if (!s) continue;
    logger.warn(`[MemoryWatch] ${describeSession(alert)}`);
    raiseAlert(
      s,
      `${displayName(s)}: ${heaviestProgram(alert)} uses ${formatGb(alert.rssKb)}`,
      `In ${s.projectName || "its project"}'s terminal. Stop it there before the system runs out of memory`,
      now,
    );
  }
}

function checkCpu(
  sessions: SessionProcesses[],
  byId: Map<string, LiveSessionProcess>,
  percent: number,
  table: { rows: ProcRow[]; index: ProcIndex; from: number; at: number },
): void {
  const cores = cpus().length;
  const { started, ended } = cpuAlerts(
    cpuLoads(sessions),
    percent * cores,
    cpuEpisodes,
    table.from,
    table.at,
  );
  for (const e of ended) {
    logger.info(
      `[CpuWatch] ${e.key} back under the limit after ${Math.round(e.ms / 60_000)} min, peak ${formatCores(e.cpu)} of ${cores} cores`,
    );
  }
  for (const load of toReport(started, sessions, cpuEpisodes)) {
    const busy = sessionsOf(load.key, sessions);
    const s = busy[0] && byId.get(busy[0].agentId);
    if (!s) continue;
    const program = busiestProgram(s, table.rows, table.index);
    const use = `${formatCores(load.cpu)} of ${cores} cores`;
    logger.warn(`[CpuWatch] ${load.key} ${s.cliType}: ${program} ${use}`);
    const project = s.projectName || "its project";
    if (load.key === s.id) {
      raiseAlert(
        s,
        `${displayName(s)}: ${program} uses ${use}`,
        `For over 5 minutes, in ${project}'s terminal. Check that it is meant to run that long`,
        table.at,
      );
    } else {
      raiseAlert(
        s,
        `${project}: ${busy.length} sessions use ${use}`,
        `For over 5 minutes. ${displayName(s)} uses the most, with ${program}`,
        table.at,
      );
    }
  }
}

export async function checkSessionResources(
  db: Database.Database,
  now = Date.now(),
): Promise<void> {
  const { sessionMemoryAlertGb: limitGb, sessionCpuAlertPercent: cpuPercent } = getAppSettings(db);
  if (limitGb <= 0) memoryAlerted.clear();
  if (cpuPercent <= 0) forgetCpu();
  // Nothing could be reported this tick: skip the table read
  if (limitGb <= 0 && cpuPercent <= 0) {
    if (process.platform !== "darwin" || !pressureDue(pressureWarnedAt, now)) return;
  }
  const live = listLiveSessionProcesses(db);
  if (live.length === 0) {
    memoryAlerted.clear();
    forgetCpu();
    return;
  }
  // Under heavy pressure even the patient read can fail: the pressure line is logged without the
  // table, and the next CPU reading covers the gap
  const [table, level] = await Promise.all([
    readTable(),
    pressureDue(pressureWarnedAt, now) ? pressureLevel() : 1,
  ]);
  const at = table?.at ?? 0;
  const prev = lastCpu;
  const measured = table && prev && at > prev.at ? measureCpu(table.rows, at, prev) : null;
  const rows = measured ?? table?.rows ?? [];
  const index = indexProcesses(rows);
  // No MCP server names: the alert names the heaviest program, and reading each project's
  // Claude config every minute would cost more than the check
  const sessions = live.map((s) => sessionProcesses(s, rows, [], index)).filter((s) => s.count > 0);
  const heaviest = sessions.reduce<(typeof sessions)[number] | undefined>(
    (top, s) => (!top || s.rssKb > top.rssKb ? s : top),
    undefined,
  );

  const warn = pressureLine(level, heaviest, pressureWarnedAt, now);
  if (warn) {
    pressureWarnedAt = now;
    logger.warn(table ? warn : `${warn} (process table unavailable)`);
  }
  if (!table) return;

  const byId = new Map(live.map((l) => [l.id, l]));
  if (limitGb > 0) checkMemory(sessions, byId, limitGb, now);
  if (cpuPercent <= 0) return;
  if (!prev || at > prev.at) lastCpu = cpuSample(table.rows, at);
  if (measured && prev) checkCpu(sessions, byId, cpuPercent, { rows, index, from: prev.at, at });
}

export function startResourceWatch(db: Database.Database): void {
  if (timer) return;
  let busy = false;
  timer = setInterval(() => {
    // Under pressure `ps` and `sysctl` stall: never two checks at once
    if (busy) return;
    busy = true;
    trackTask("resource watch", () => checkSessionResources(db))
      .catch((err) => logger.warn("[ResourceWatch] check failed:", err))
      .finally(() => {
        busy = false;
      });
  }, CHECK_MS);
  untilQuit(timer);
  powerMonitor.on("resume", () => {
    lastCpu = null;
    dropUnalerted(cpuEpisodes);
  });
}
