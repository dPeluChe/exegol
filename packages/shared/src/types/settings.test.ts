import { describe, expect, it } from "vitest";
import { idleSuspendHoursOf } from "./settings";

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
