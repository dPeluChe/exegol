import { describe, expect, it, vi } from "vitest";

vi.mock("./logger", () => ({ logger: { warn: vi.fn(), info: vi.fn() } }));

import { blamed, stallLine, trackTask } from "./main-stalls";

describe("blamed", () => {
  const runs = [
    { label: "idle suspend", start: 0, end: 500 },
    { label: "trpc agents.list", start: 100, end: 120 },
    { label: "trpc agents.list", start: 130, end: 450 },
    { label: "usage import", start: 600 },
    { label: "question watch", start: 0, end: 50 },
  ];

  it("names the tasks whose run overlaps the block, repeated ones counted", () => {
    expect(blamed(runs, 110, 460)).toEqual(["trpc agents.list x2", "idle suspend"]);
  });

  it("counts a run still active up to the block's end", () => {
    expect(blamed(runs, 700, 800)).toEqual(["usage import"]);
  });

  it("names nothing when no tracked task ran", () => {
    expect(blamed(runs, 510, 590)).toEqual([]);
  });
});

describe("stallLine", () => {
  it("says how long, during what, and what the limit held back", () => {
    expect(stallLine(341.4, ["idle suspend"], { count: 0, worstMs: 0 })).toBe(
      "[Stall] main blocked 341ms during: idle suspend",
    );
    expect(stallLine(120, [], { count: 2, worstMs: 210.6 })).toBe(
      "[Stall] main blocked 120ms during: no tracked task (+2 more since the last line, worst 211ms)",
    );
  });
});

describe("trackTask", () => {
  it("returns what the task returns, sync or async, and passes errors through", async () => {
    expect(trackTask("a", () => 1)).toBe(1);
    await expect(trackTask("b", async () => 2)).resolves.toBe(2);
    expect(() =>
      trackTask("c", () => {
        throw new Error("boom");
      }),
    ).toThrow("boom");
  });
});
