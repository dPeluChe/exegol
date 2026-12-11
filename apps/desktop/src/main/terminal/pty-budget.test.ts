import { describe, expect, it } from "vitest";
import { ptyWarnLevel } from "./pty-budget";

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
