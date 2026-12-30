import type { SessionProcesses } from "@exegol/shared";

export const GB_KB = 1024 * 1024;
/** Under this share of the limit a session counts as back to normal: the next crossing alerts */
const REARM_SHARE = 0.75;
/** Already alerted: only growing this much more alerts again */
const GROWTH = 2;
export const PRESSURE_WARN_EVERY_MS = 10 * 60_000;

/** Sessions whose processes passed `limitKb`, once per crossing and again only after doubling.
 *  `alerted` holds the size each one was last alerted at; ended sessions leave it */
export function memoryAlerts(
  sessions: SessionProcesses[],
  limitKb: number,
  alerted: Map<string, number>,
): SessionProcesses[] {
  const live = new Set(sessions.map((s) => s.agentId));
  for (const id of alerted.keys()) if (!live.has(id)) alerted.delete(id);
  const alerts: SessionProcesses[] = [];
  for (const s of sessions) {
    const last = alerted.get(s.agentId);
    if (s.rssKb < limitKb) {
      if (last !== undefined && s.rssKb < limitKb * REARM_SHARE) alerted.delete(s.agentId);
      continue;
    }
    if (last !== undefined && s.rssKb < last * GROWTH) continue;
    alerted.set(s.agentId, s.rssKb);
    alerts.push(s);
  }
  return alerts;
}

export const formatGb = (kb: number) => `${(kb / GB_KB).toFixed(1)} GB`;

/** Logged: anything that could be a flag or a value is left out */
export const safeProgramName = (name: string, fallback: string) =>
  /^[\w .@/()-]+$/.test(name) && !name.startsWith("-") ? name : fallback;

/** The heaviest program in the session's terminal: a name only, never a command line */
export const heaviestProgram = (s: SessionProcesses) =>
  safeProgramName(s.groups[0]?.name ?? "", s.cliType);

export const describeSession = (s: SessionProcesses) =>
  `${s.agentId} ${s.cliType}: ${heaviestProgram(s)} ${formatGb(s.rssKb)} (${s.count} procs)`;

/** A pressure WARN could be logged now (cooldown passed): skip reading the level otherwise */
export const pressureDue = (lastAt: number, now: number) => now - lastAt >= PRESSURE_WARN_EVERY_MS;

/** The WARN line under memory pressure, at most once per PRESSURE_WARN_EVERY_MS. `heaviest`:
 *  the session using the most, by its processes' resident memory */
export function pressureLine(
  level: number,
  heaviest: SessionProcesses | undefined,
  lastAt: number,
  now: number,
): string | null {
  // `kern.memorystatus_vm_pressure_level`: 1 normal, 2 warn, 4 critical
  const name = level >= 4 ? "critical" : level >= 2 ? "warn" : null;
  if (!name || !pressureDue(lastAt, now)) return null;
  const top = heaviest ? `heaviest session ${describeSession(heaviest)}` : "no session processes";
  return `[MemoryWatch] system memory pressure ${name}, ${top}`;
}
