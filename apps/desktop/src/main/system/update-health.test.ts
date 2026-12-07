import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { getVersion: () => "0.6.2" }, dialog: {}, shell: {} }));

const { startupVerdict } = await import("./update-health");

describe("update health", () => {
  const pending = { from: "0.6.1", to: "0.6.2", attempts: 0 };

  it("counts starts of the new version until two never finished", () => {
    expect(startupVerdict(pending, "0.6.2")).toEqual({
      action: "count",
      next: { ...pending, attempts: 1 },
    });
    expect(startupVerdict({ ...pending, attempts: 1 }, "0.6.2")).toMatchObject({ action: "count" });
    expect(startupVerdict({ ...pending, attempts: 2 }, "0.6.2")).toMatchObject({ action: "offer" });
  });

  it("forgets the note when another version runs or there is none", () => {
    expect(startupVerdict(pending, "0.6.1")).toEqual({ action: "clear" });
    expect(startupVerdict(null, "0.6.2")).toEqual({ action: "none" });
  });
});
