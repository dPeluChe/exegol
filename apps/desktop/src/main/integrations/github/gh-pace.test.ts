import { describe, expect, it } from "vitest";
import { paceOf } from "./gh-pace";

const NOW = 1_000_000_000;
const reset = NOW / 1000 + 600;
const limits = (core: number, graphql: number) => ({
  core: { used: core, limit: 5000, reset },
  graphql: { used: graphql, limit: 5000, reset },
});

describe("paceOf", () => {
  it.each([
    ["no reading yet", null, "normal"],
    ["little used", limits(140, 126), "normal"],
    ["one limit past 80%", limits(100, 4100), "slow"],
    ["one past 95%", limits(4800, 10), "paused"],
  ] as const)("%s", (_, read, pace) => {
    expect(paceOf(read, NOW)).toBe(pace);
  });

  it("forgets a limit once its reset time passed", () => {
    expect(paceOf(limits(5000, 5000), NOW + 601_000)).toBe("normal");
  });
});
