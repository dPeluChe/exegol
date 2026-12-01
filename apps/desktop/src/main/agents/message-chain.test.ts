import { describe, expect, it, vi } from "vitest";
import { CHAIN_WINDOW_MS, chainHolds, hopsReached, MESSAGE_DEPTH_CAP } from "./message-chain";
import { chainHopsOf, noteChainHops, notePersonInput } from "./session-activity";

const hops = (n: number, at = 1_000) => Array.from({ length: n }, (_, i) => at + i);
const PAST = hops(MESSAGE_DEPTH_CAP + 1);

describe("chainHolds", () => {
  it.each([
    ["at the cap", { hops: hops(MESSAGE_DEPTH_CAP), queuedAt: 100 }, null, false],
    ["past it, the person silent", { hops: PAST, queuedAt: 100 }, null, true],
    ["past it, the person wrote before it came", { hops: PAST, queuedAt: 100 }, 950, true],
    ["past it, the person wrote since", { hops: PAST, queuedAt: 100 }, 800, false],
    ["no hops (a notice)", {}, null, false],
  ])("%s", (_, message, msSincePerson, holds) => {
    expect(chainHolds(message, msSincePerson, 1_000)).toBe(holds);
  });

  it("a message the person let through starts the chain over", () => {
    expect(hopsReached(hops(MESSAGE_DEPTH_CAP))).toHaveLength(MESSAGE_DEPTH_CAP);
    expect(hopsReached(PAST)).toEqual([]);
  });
});

describe("a session's chain", () => {
  it("counts only the hops of the last 15 minutes: a slow review never reaches the cap", () => {
    const start = 10_000_000;
    const gap = CHAIN_WINDOW_MS / 4;
    const slow = Array.from({ length: 20 }, (_, i) => start + i * gap);
    noteChainHops("slow", slow, slow.at(-1));
    expect(chainHopsOf("slow", slow.at(-1)).length).toBeLessThanOrEqual(4);

    noteChainHops("fast", hops(MESSAGE_DEPTH_CAP + 1, start), start + 60_000);
    expect(chainHopsOf("fast", start + 60_000)).toHaveLength(MESSAGE_DEPTH_CAP + 1);
    expect(chainHopsOf("fast", start + CHAIN_WINDOW_MS + 60_000)).toEqual([]);
  });

  it("a newer, shorter chain outlasts an older, longer one", () => {
    const t0 = 50_000_000;
    noteChainHops("s2", hops(6, t0), t0 + 10);
    const later = t0 + CHAIN_WINDOW_MS - 60_000;
    noteChainHops("s2", hops(5, later), later + 10);
    expect(chainHopsOf("s2", later + 10)).toHaveLength(6);
    expect(chainHopsOf("s2", t0 + CHAIN_WINDOW_MS + 10)).toHaveLength(5);
  });

  it("a pointer pulled after the person wrote brings no old hops back", () => {
    vi.useFakeTimers();
    vi.setSystemTime(80_000_000);
    const sent = hops(5, Date.now() - 1_000);
    notePersonInput("s3");
    noteChainHops("s3", sent);
    expect(chainHopsOf("s3")).toEqual([]);
    vi.useRealTimers();
  });

  it("keeps the longest chain that reached it and starts over when the person writes", () => {
    noteChainHops("s1", [1, 2, 3], 10);
    noteChainHops("s1", [4], 10);
    expect(chainHopsOf("s1", 10)).toEqual([1, 2, 3]);
    notePersonInput("s1");
    expect(chainHopsOf("s1", 10)).toEqual([]);
  });
});
