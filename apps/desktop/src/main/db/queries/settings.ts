import {
  DEFAULT_DICTATION_SETTINGS,
  DEFAULT_SETTINGS,
  idleSuspendHoursOf,
  type Settings,
} from "@exegol/shared";
import type Database from "libsql";
import { logger } from "../../lib/logger";

/** Where a settings row that does not parse is kept when a save replaces it */
export const UNREADABLE_SETTINGS_KEY = "app_settings_unreadable";
let unreadableLogged = false;

/** For settings that cannot be read: the person may have raised what the defaults delete, close or
 *  restart, so none of that happens. Settings shows these values, and their next change saves them */
const KEEP_ALL_SETTINGS: Settings = {
  ...DEFAULT_SETTINGS,
  worktreeJanitor: false,
  keepBrowserCache: true,
  idleSuspendHours: 0,
  cliIdleRestartMinutes: 0,
  dictation: {
    ...DEFAULT_DICTATION_SETTINGS,
    retentionDays: 365,
    retentionMax: 5000,
    recordingsRetentionDays: 30,
  },
};

function settingsRow(db: Database.Database): string | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'app_settings'").get() as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

function parseSettings(value: string): Partial<Settings> | null {
  try {
    const saved: unknown = JSON.parse(value);
    return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : null;
  } catch {
    return null;
  }
}

/** Throws when the database cannot be read: defaults there would be saved over the person's
 *  settings by their next change, and would let a sweep suspend what they chose to keep */
export function getAppSettings(db: Database.Database): Settings {
  const value = settingsRow(db);
  if (value === null) return { ...DEFAULT_SETTINGS };
  const saved = parseSettings(value);
  if (!saved) {
    if (!unreadableLogged)
      logger.warn("[Settings] the saved settings do not parse: using defaults that delete nothing");
    unreadableLogged = true;
    return { ...KEEP_ALL_SETTINGS };
  }
  // Merge with defaults so fields added after the row was written are present
  return { ...DEFAULT_SETTINGS, ...saved, idleSuspendHours: idleSuspendHoursOf(saved) };
}

/** Startup only: a failed read must not stop the app from opening. Never save what this returns */
export function getAppSettingsOrDefaults(db: Database.Database): Settings {
  try {
    return getAppSettings(db);
  } catch (err) {
    logger.warn("[Settings] could not be read at startup: using defaults", err);
    return { ...KEEP_ALL_SETTINGS };
  }
}

export function saveAppSettings(db: Database.Database, settings: Settings): void {
  const replaced = settingsRow(db);
  if (replaced !== null && !parseSettings(replaced)) {
    setSettingText(db, UNREADABLE_SETTINGS_KEY, replaced);
    logger.warn(`[Settings] kept the unreadable settings as ${UNREADABLE_SETTINGS_KEY}`);
  }
  setSettingText(db, "app_settings", JSON.stringify(settings));
}

function setSettingText(db: Database.Database, key: string, value: string): void {
  db.prepare(
    "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(key, value);
}

/** A JSON value under its own settings key (per-project maps: ports, run pins) */
export function getJsonSetting<T>(db: Database.Database, key: string, fallback: T): T {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  if (!row) return fallback;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback;
  }
}

export function setJsonSetting(db: Database.Database, key: string, value: unknown): void {
  setSettingText(db, key, JSON.stringify(value));
}
