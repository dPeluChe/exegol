import type Database from "libsql";
import { getJsonSetting, setJsonSetting } from "../db/queries/settings";
import { logger } from "../lib/logger";
import { whenRecovered } from "../terminal/reattach-gate";
import type { LostSession } from "./auto-resume";

/**
 * Sessions a restart took with it: the sidecar came back empty (reboot, kill, version bump), so
 * every live agent was marked crashed at once. Each stays here until it is resumed, kept
 * suspended or reported, so a renderer reload mid-stagger picks up the rest. Kept in a setting
 * too: an app quit mid-stagger hands the rest to the next launch.
 */
const KEY = "lost_sessions";

let lost: LostSession[] = [];
let store: Database.Database | null = null;

function save(): void {
  if (!store) return;
  try {
    setJsonSetting(store, KEY, lost);
  } catch (err) {
    logger.warn("[AutoResume] lost sessions not saved:", err);
  }
}

export function bindLostStore(db: Database.Database): void {
  store = db;
}

/** Startup, after the crash sweep: adds the ones an earlier launch left unsettled. Only rows
 *  still crashed and not archived stay (one resumed by hand was archived) */
export function restoreLost(db: Database.Database): void {
  store = db;
  const saved = getJsonSetting<unknown>(db, KEY, []);
  const known = new Set(lost.map((s) => s.id));
  const left = (Array.isArray(saved) ? (saved as LostSession[]) : []).filter(
    (s) => !known.has(s.id),
  );
  const all = [...lost, ...left];
  if (all.length === 0) {
    if (Array.isArray(saved) && saved.length === 0) return;
    save();
    return;
  }
  const crashed = new Set(
    (
      db
        .prepare(
          "SELECT id FROM agents WHERE status = 'crashed' AND archived_at IS NULL AND id IN (SELECT value FROM json_each(?))",
        )
        .all(JSON.stringify(all.map((s) => s.id))) as Array<{ id: string }>
    ).map((r) => r.id),
  );
  lost = all.filter((s) => crashed.has(s.id));
  const back = left.filter((s) => crashed.has(s.id)).length;
  if (back > 0)
    logger.info(`[AutoResume] ${back} session(s) left by the last launch: offered again`);
  save();
}

export function addLost(sessions: LostSession[]): void {
  const known = new Set(lost.map((s) => s.id));
  lost = [...lost, ...sessions.filter((s) => !known.has(s.id))];
  save();
}

/** The ones not settled yet */
export async function takeLostOnRestart(): Promise<LostSession[]> {
  await whenRecovered();
  return [...lost];
}

export function settleLost(ids: Iterable<string>): void {
  const done = new Set(ids);
  const before = lost.length;
  lost = lost.filter((s) => !done.has(s.id));
  if (lost.length !== before) save();
}

/** Tests only: a new launch starts with nothing in memory */
export function forgetLostInMemory(): void {
  lost = [];
}
