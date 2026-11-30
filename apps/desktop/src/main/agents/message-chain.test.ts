import { describe, expect, it } from "vitest";
import { chainHolds, depthReached, MESSAGE_DEPTH_CAP } from "./message-chain";
import { chainDepthOf, noteChainDepth, notePersonInput } from "./session-activity";

const PAST = MESSAGE_DEPTH_CAP + 1;

describe("chainHolds", () => {
  it.each([
    ["at the cap", { depth: MESSAGE_DEPTH_CAP, queuedAt: 100 }, null, false],
    ["past it, the person silent", { depth: PAST, queuedAt: 100 }, null, true],
    ["past it, the person wrote before it came", { depth: PAST, queuedAt: 100 }, 950, true],
    ["past it, the person wrote since", { depth: PAST, queuedAt: 100 }, 800, false],
    ["no depth (a notice)", {}, null, false],
  ])("%s", (_, message, msSincePerson, holds) => {
    expect(chainHolds(message, msSincePerson, 1_000)).toBe(holds);
  });

  it("a message the person let through starts the chain over", () => {
    expect(depthReached(MESSAGE_DEPTH_CAP)).toBe(MESSAGE_DEPTH_CAP);
    expect(depthReached(PAST)).toBe(0);
  });
});

describe("a session's chain", () => {
  it("keeps its deepest message and starts over when the person writes", () => {
    noteChainDepth("s1", 4);
    noteChainDepth("s1", 2);
    expect(chainDepthOf("s1")).toBe(4);
    notePersonInput("s1");
    expect(chainDepthOf("s1")).toBe(0);
  });
});
