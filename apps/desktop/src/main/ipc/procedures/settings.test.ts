import { DEFAULT_SETTINGS } from "@exegol/shared";
import Database from "libsql";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAppSettings, UNREADABLE_SETTINGS_KEY } from "../../db/queries/settings";

vi.mock("../../bootstrap/global-hotkey", () => ({ registerGlobalHotkey: () => true }));
vi.mock("../../dictation/service", () => ({ applyDictationSettings: vi.fn() }));
vi.mock("../../mcp/exegol-server", () => ({ setMcpVerboseLogging: vi.fn() }));
vi.mock("../../notifications/channels/desktop", () => ({
  invalidateDesktopChannelCache: vi.fn(),
}));

const { settingsRouter } = await import("./settings");

describe("settings.update", () => {
  let db: Database.Database;
  const rowOf = (key: string) =>
    (db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as { value: string })?.value;
  const store = (value: string) =>
    db.prepare("INSERT INTO settings VALUES ('app_settings', ?)").run(value);
  const update = () =>
    settingsRouter.createCaller({ db } as never).update({ notificationsEnabled: false });

  beforeEach(() => {
    db = new Database(":memory:");
    db.exec("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)");
  });

  it("writes nothing when the settings could not be read", async () => {
    const saved = JSON.stringify({ ...DEFAULT_SETTINGS, idleSuspendHours: 0 });
    store(saved);
    const prepare = vi.spyOn(db, "prepare").mockImplementationOnce(() => {
      throw new Error("SQLITE_BUSY");
    });
    await expect(update()).rejects.toThrow("SQLITE_BUSY");
    prepare.mockRestore();
    expect(rowOf("app_settings")).toBe(saved);
  });

  it.each([
    '{"defaultIde": "cur',
    "null",
    "[]",
  ])("keeps a copy of settings that do not parse (%s)", async (broken) => {
    store(broken);
    // What the person may have raised deletes nothing, before the change and once it is saved
    const keepAll = {
      idleSuspendHours: 0,
      keepBrowserCache: true,
      worktreeJanitor: false,
      dictation: { retentionDays: 365, retentionMax: 5000, recordingsRetentionDays: 30 },
    };
    expect(getAppSettings(db)).toMatchObject(keepAll);
    await update();
    expect(getAppSettings(db)).toMatchObject(keepAll);
    expect(rowOf(UNREADABLE_SETTINGS_KEY)).toBe(broken);
    expect(getAppSettings(db).notificationsEnabled).toBe(false);
  });

  it("changes only what was sent", async () => {
    store(JSON.stringify({ ...DEFAULT_SETTINGS, idleSuspendHours: 0 }));
    await update();
    expect(getAppSettings(db)).toEqual({
      ...DEFAULT_SETTINGS,
      idleSuspendHours: 0,
      notificationsEnabled: false,
    });
    expect(rowOf(UNREADABLE_SETTINGS_KEY)).toBeUndefined();
  });
});
