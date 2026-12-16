import { describe, expect, it } from "vitest";
import { stopsOnSignal, TERM_CONFIRM_MS } from "./pty-sidecar-signals";

describe("stopsOnSignal", () => {
  it("keeps running on a lone SIGTERM while sessions live", () => {
    expect(stopsOnSignal("SIGTERM", 3, null, 1_000)).toBe(false);
  });

  it("stops on a second SIGTERM within the window, not after it", () => {
    expect(stopsOnSignal("SIGTERM", 3, 1_000, 1_000 + TERM_CONFIRM_MS)).toBe(true);
    expect(stopsOnSignal("SIGTERM", 3, 1_000, 1_001 + TERM_CONFIRM_MS)).toBe(false);
  });

  it("stops on SIGTERM with no live session, and on SIGINT or SIGHUP at once", () => {
    expect(stopsOnSignal("SIGTERM", 0, null, 1_000)).toBe(true);
    expect(stopsOnSignal("SIGINT", 3, null, 1_000)).toBe(true);
    expect(stopsOnSignal("SIGHUP", 3, null, 1_000)).toBe(true);
  });
});
