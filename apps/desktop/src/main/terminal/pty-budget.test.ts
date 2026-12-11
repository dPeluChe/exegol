import { describe, expect, it } from "vitest";
import { createPtyWatch, ptyWarnLevel } from "./pty-budget";

describe("ptyWarnLevel", () => {
  it("warns once per level crossed, the highest when several are", () => {
    expect(ptyWarnLevel(400, 511, 0)).toBeNull();
    expect(ptyWarnLevel(409, 511, 0)).toBe(0.8);
    expect(ptyWarnLevel(420, 511, 0.8)).toBeNull();
    expect(ptyWarnLevel(486, 511, 0.8)).toBe(0.95);
    expect(ptyWarnLevel(500, 511, 0)).toBe(0.95);
    expect(ptyWarnLevel(511, 511, 0.95)).toBeNull();
  });

  it("never warns without a limit", () => {
    expect(ptyWarnLevel(10, 0, 0)).toBeNull();
  });
});

describe("createPtyWatch", () => {
  it("skips the count when /dev cannot be read, and never throws", () => {
    const lines: string[] = [];
    let count: number | null = null;
    const watch = createPtyWatch((l) => lines.push(l), { max: () => 511, count: () => count });
    expect(() => watch.check("start")).not.toThrow();
    expect(lines).toEqual([]);
    count = 420;
    watch.check("spawn");
    expect(lines).toEqual(["WARN ptys in use: 420 of 511 (80%); new terminals fail at the limit"]);
  });
});
