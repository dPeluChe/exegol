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
import { formatGb, GB_KB, memoryAlerts, pressureLine } from "./memory-watch";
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
    return;
  }
  const live = listLiveSessionProcesses(db);
  if (live.length === 0) return;
  // Under heavy pressure `ps` itself times out: the pressure line is logged without the table
  const [table, level] = await Promise.all([
    readProcessTable({ maxAgeMs: TABLE_MAX_AGE_MS }).catch(() => null),
    pressureLevel(),
  ]);
  const rows = table ?? [];
  const index = indexProcesses(rows);
  // No MCP server names: the alert names the heaviest program, and reading each project's
  // Claude config every minute would cost more than the check
  const sessions = live
    .map((s) => sessionProcesses(s, rows, [], index))
    .filter((s) => s.count > 0)
    .sort((a, b) => b.rssKb - a.rssKb);

  const warn = pressureLine(level, sessions[0], pressureWarnedAt, now);
  if (warn) {
    pressureWarnedAt = now;
    logger.warn(table ? warn : `${warn} (process table unavailable)`);
  }
  if (!table) return;

  for (const alert of memoryAlerts(sessions, limitGb * GB_KB, alerted)) {
    const s = live.find((l) => l.id === alert.agentId);
    if (!s) continue;
    const size = formatGb(alert.rssKb);
    logger.warn(
      `[MemoryWatch] ${alert.agentId} ${s.cliType}: ${alert.program} ${size} (${alert.count} procs)`,
    );
    const title = `${displayName(s)}: ${alert.program} uses ${size}`;
    getNotificationBus().emit({
      type: "agent:notice",
      title,
      body: `In ${s.projectName || "its project"}'s terminal. Stop it there before macOS runs out of memory`,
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
  timer = setInterval(() => {
    trackTask("memory watch", () => checkSessionMemory(db)).catch((err) =>
      logger.warn("[MemoryWatch] check failed:", err),
    );
  }, CHECK_MS);
  untilQuit(timer);
}
