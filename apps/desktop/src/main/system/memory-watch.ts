import type { SessionProcesses } from "@exegol/shared";

export const GB_KB = 1024 * 1024;
/** Under this share of the limit a session counts as back to normal: the next crossing alerts */
const REARM_SHARE = 0.75;
/** Already alerted: only growing this much more alerts again */
const GROWTH = 2;
export const PRESSURE_WARN_EVERY_MS = 10 * 60_000;

export interface MemoryAlert {
  agentId: string;
  /** The heaviest program in the session's terminal: a name only, never a command line */
  program: string;
  rssKb: number;
  count: number;
}

/** Sessions whose processes passed `limitKb`, once per crossing and again only after doubling.
 *  `alerted` holds the size each one was last alerted at; ended sessions leave it */
export function memoryAlerts(
  sessions: SessionProcesses[],
  limitKb: number,
  alerted: Map<string, number>,
): MemoryAlert[] {
  const live = new Set(sessions.map((s) => s.agentId));
  for (const id of alerted.keys()) if (!live.has(id)) alerted.delete(id);
  const alerts: MemoryAlert[] = [];
  for (const s of sessions) {
    const last = alerted.get(s.agentId);
    if (s.rssKb < limitKb) {
      if (last !== undefined && s.rssKb < limitKb * REARM_SHARE) alerted.delete(s.agentId);
      continue;
    }
    if (last !== undefined && s.rssKb < last * GROWTH) continue;
    alerted.set(s.agentId, s.rssKb);
    alerts.push({
      agentId: s.agentId,
      program: s.groups[0]?.name ?? s.cliType,
      rssKb: s.rssKb,
      count: s.count,
    });
  }
  return alerts;
}

export const formatGb = (kb: number) => `${(kb / GB_KB).toFixed(1)} GB`;

/** `kern.memorystatus_vm_pressure_level`: 1 normal, 2 warn, 4 critical */
export function pressureName(level: number): "warn" | "critical" | null {
  if (level >= 4) return "critical";
  if (level >= 2) return "warn";
  return null;
}

/** The WARN line under memory pressure, at most once per PRESSURE_WARN_EVERY_MS. `heaviest`:
 *  the session using the most, by its processes' resident memory */
export function pressureLine(
  level: number,
  heaviest: SessionProcesses | undefined,
  lastAt: number,
  now: number,
): string | null {
  const name = pressureName(level);
  if (!name || now - lastAt < PRESSURE_WARN_EVERY_MS) return null;
  const top = heaviest
    ? `heaviest session ${heaviest.agentId} ${heaviest.cliType}: ${heaviest.groups[0]?.name ?? heaviest.cliType} ${formatGb(heaviest.rssKb)} (${heaviest.count} procs)`
    : "no session processes";
  return `[MemoryWatch] system memory pressure ${name}, ${top}`;
}
