import type Database from "libsql";
import { displayName } from "../agents/idle-suspend-sweep";
import { listLiveSessionProcesses } from "../db/queries/agent-live";
import { getAppSettings } from "../db/queries/settings";
import { broadcast } from "../lib/event-bus";
import { execFileAsync } from "../lib/exec-file";
import { logger } from "../lib/logger";
import { trackTask } from "../lib/main-stalls";
import { untilQuit } from "../lib/until-quit";
import { getNotificationBus } from "../notifications/bus";
import {
  describeSession,
  formatGb,
  GB_KB,
  heaviestProgram,
  memoryAlerts,
  pressureDue,
  pressureLine,
} from "./memory-watch";
import { readProcessTable } from "./process-table";
import { indexProcesses } from "./process-tree";
import { sessionProcesses } from "./session-processes";

const CHECK_MS = 60_000;
/** The shell promotion poll reads the table every few seconds: take its read when recent */
const TABLE_MAX_AGE_MS = 30_000;
const alerted = new Map<string, number>();
let pressureWarnedAt = 0;
let timer: ReturnType<typeof setInterval> | null = null;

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

export async function checkSessionMemory(db: Database.Database, now = Date.now()): Promise<void> {
  const limitGb = getAppSettings(db).sessionMemoryAlertGb;
  if (limitGb <= 0) {
    alerted.clear();
    // Nothing could be logged this tick: skip the table read
    if (process.platform !== "darwin" || !pressureDue(pressureWarnedAt, now)) return;
  }
  const live = listLiveSessionProcesses(db);
  if (live.length === 0) {
    alerted.clear();
    return;
  }
  // Under heavy pressure `ps` itself times out: the pressure line is logged without the table
  const [table, level] = await Promise.all([
    readProcessTable({ maxAgeMs: TABLE_MAX_AGE_MS }).catch(() => null),
    pressureDue(pressureWarnedAt, now) ? pressureLevel() : 1,
  ]);
  const rows = table ?? [];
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
  if (!table || limitGb <= 0) return;

  const byId = new Map(live.map((l) => [l.id, l]));
  for (const alert of memoryAlerts(sessions, limitGb * GB_KB, alerted)) {
    const s = byId.get(alert.agentId);
    if (!s) continue;
    logger.warn(`[MemoryWatch] ${describeSession(alert)}`);
    const title = `${displayName(s)}: ${heaviestProgram(alert)} uses ${formatGb(alert.rssKb)}`;
    // An attention event: a project set to "needs me" still hears it, the machine is at stake
    getNotificationBus().emit({
      type: "agent:attention",
      title,
      body: `In ${s.projectName || "its project"}'s terminal. Stop it there before the system runs out of memory`,
      agentId: alert.agentId,
      projectId: s.projectId,
      at: now,
    });
    broadcast("agent:memory-alert", {
      agentId: alert.agentId,
      projectId: s.projectId,
      reason: title,
    });
  }
}

export function startMemoryWatch(db: Database.Database): void {
  if (timer) return;
  let busy = false;
  timer = setInterval(() => {
    // Under pressure `ps` and `sysctl` stall: never two checks at once
    if (busy) return;
    busy = true;
    trackTask("memory watch", () => checkSessionMemory(db))
      .catch((err) => logger.warn("[MemoryWatch] check failed:", err))
      .finally(() => {
        busy = false;
      });
  }, CHECK_MS);
  untilQuit(timer);
}
