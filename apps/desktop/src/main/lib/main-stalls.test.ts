import { describe, expect, it, vi } from "vitest";

vi.mock("./logger", () => ({ logger: { warn: vi.fn(), info: vi.fn() } }));

vi.mock("electron", () => ({ powerMonitor: { on: vi.fn(), off: vi.fn() } }));

import { powerMonitor } from "electron";
import {
  blame,
  spansSuspend,
  stallLine,
  startStallWatch,
  stopStallWatch,
  trackTask,
} from "./main-stalls";

describe("blame", () => {
  const sync = [
    { label: "trpc agents.list", start: 100, syncEnd: 120 },
    { label: "trpc agents.list", start: 130, syncEnd: 450 },
    { label: "question watch", start: 0, syncEnd: 50 },
    { label: "idle suspend", start: 0, syncEnd: 5 },
  ];
  const pending = [
    { label: "idle suspend", start: 0, syncEnd: 5 },
    { label: "usage import", start: 140, syncEnd: 450 },
  ];

  it("names the code that ran during the block apart from the tasks only waiting", () => {
    expect(blame(sync, pending, 110, 460)).toEqual({
      ran: [{ label: "trpc agents.list", ms: 340 }],
      waiting: ["idle suspend"],
    });
  });

  it("names nothing when no tracked code ran", () => {
    expect(blame(sync, [], 500, 600)).toEqual({ ran: [], waiting: [] });
  });
});

describe("stallLine", () => {
  it("says how long, what ran, what waited and what the limit held back", () => {
    expect(
      stallLine(
        341.4,
        { ran: [{ label: "idle suspend", ms: 330.2 }], waiting: ["usage import"] },
        { count: 0, worstMs: 0 },
      ),
    ).toBe("[Stall] main blocked 341ms | ran: idle suspend 330ms | waiting: usage import");
    expect(stallLine(120, { ran: [], waiting: [] }, { count: 2, worstMs: 210.6 })).toBe(
      "[Stall] main blocked 120ms (+2 more since the last line, worst 211ms) | ran: no tracked code",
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

describe("spansSuspend", () => {
  const prev = { wall: 1_000_000, mono: 5_000 };

  it("is false for a plain stall: both clocks moved together", () => {
    expect(spansSuspend(prev, { wall: 1_000_400, mono: 5_400 }, [])).toBe(false);
  });

  it("is true when the wall clock gained on the monotonic one (sleep on macOS and Linux)", () => {
    expect(spansSuspend(prev, { wall: 1_008_000, mono: 5_300 }, [])).toBe(true);
  });

  it("is true when a power event fell inside the stretch (Windows, clocks agree)", () => {
    expect(spansSuspend(prev, { wall: 1_004_000, mono: 9_000 }, [7_000])).toBe(true);
    expect(spansSuspend(prev, { wall: 1_004_000, mono: 9_000 }, [4_000, 9_500])).toBe(false);
  });
});

describe("startStallWatch / stopStallWatch", () => {
  it("listens to suspend and resume once and releases them on stop", () => {
    const on = vi.mocked(powerMonitor.on);
    const off = vi.mocked(powerMonitor.off);
    on.mockClear();
    off.mockClear();
    startStallWatch();
    startStallWatch();
    expect(on.mock.calls.map((c) => c[0])).toEqual(["suspend", "resume"]);
    stopStallWatch();
    expect(off.mock.calls.map((c) => c[0])).toEqual(["suspend", "resume"]);
  });
});
