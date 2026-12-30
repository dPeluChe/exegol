import { describe, expect, it } from "vitest";
import { compactDuration } from "../lib/duration";
import { settingsSchema, settingsUpdateSchema } from "../schemas/settings";
import { idleSuspendHoursOf } from "./settings";

describe("compactDuration", () => {
  it("shows minutes, hours with minutes and days with hours", () => {
    expect(compactDuration(45 * 60_000)).toBe("45m");
    expect(compactDuration(120 * 60_000)).toBe("2h");
    expect(compactDuration(135.9 * 60_000)).toBe("2h 15m");
    expect(compactDuration(26 * 3_600_000)).toBe("1d 2h");
  });
});

describe("stuckTurnAlertMinutes", () => {
  const parse = (m: number) => settingsUpdateSchema.safeParse({ stuckTurnAlertMinutes: m }).success;

  it("is off by default", () => {
    expect(settingsSchema.parse({}).stuckTurnAlertMinutes).toBe(0);
  });

  it("takes 0 or 5 minutes to 7 days, whole minutes only", () => {
    expect([0, 5, 90, 10_080].map(parse)).toEqual([true, true, true, true]);
    expect([-1, 3, 10_081, 30.5].map(parse)).toEqual([false, false, false, false]);
  });
});

describe("settingsUpdateSchema", () => {
  it("returns only the keys an edit sends, never the other defaults", () => {
    expect(settingsUpdateSchema.parse({})).toEqual({});
    for (const [key, value] of Object.entries(settingsSchema.parse({}))) {
      expect(settingsUpdateSchema.parse({ [key]: value })).toEqual({ [key]: value });
    }
  });
});

describe("idleSuspendHoursOf", () => {
  it("keeps a saved hours value", () => {
    expect(idleSuspendHoursOf({ idleSuspendHours: 6, idleSuspendDays: 14 })).toBe(6);
    expect(idleSuspendHoursOf({ idleSuspendHours: 0 })).toBe(0);
  });

  it("carries a chosen days value from before hours", () => {
    expect(idleSuspendHoursOf({ idleSuspendDays: 0 })).toBe(0);
    expect(idleSuspendHoursOf({ idleSuspendDays: 3 })).toBe(72);
    expect(idleSuspendHoursOf({ idleSuspendDays: 14 })).toBe(336);
  });

  it("takes the 12 hour default for the old default, a missing or an unknown value", () => {
    expect(idleSuspendHoursOf({ idleSuspendDays: 7 })).toBe(12);
    expect(idleSuspendHoursOf({})).toBe(12);
    expect(idleSuspendHoursOf({ idleSuspendHours: 5, idleSuspendDays: 2 })).toBe(12);
  });
});
