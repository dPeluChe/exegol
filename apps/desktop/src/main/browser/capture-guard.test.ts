import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExegolToolError } from "../mcp/exegol-protocol";
import {
  CAPTURE_FAILED,
  CAPTURE_STALLED,
  guardedCapture,
  VISIBLE_CAPTURE_BUDGET_MS,
} from "./capture-guard";

class UnknownVizError extends Error {}

describe("guardedCapture", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("gives an actionable error before the bridge's 30 s when no frame ever comes", async () => {
    const capture = vi.fn(() => new Promise<string>(() => {}));
    const result = guardedCapture(capture, false).catch((e) => e);
    await vi.advanceTimersByTimeAsync(VISIBLE_CAPTURE_BUDGET_MS + 1);
    const err = await result;
    expect(err).toBeInstanceOf(ExegolToolError);
    expect(err.message).toBe(CAPTURE_STALLED);
    expect(err.message).toContain("browser_snapshot");
    expect(capture).toHaveBeenCalledTimes(1);
    expect(VISIBLE_CAPTURE_BUDGET_MS).toBeLessThan(30_000);
  });

  it("also bounds a full page capture under 25 s", async () => {
    const result = guardedCapture(() => new Promise<string>(() => {}), true).catch((e) => e);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(await result).toBeInstanceOf(ExegolToolError);
  });

  it("counts the time the call already spent reading a slow page", async () => {
    const stuck = () => new Promise<string>(() => {});
    const result = guardedCapture(stuck, true, Date.now() - 20_000).catch((e) => e);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await result).toBeInstanceOf(ExegolToolError);
  });

  it("retries once after an UnknownVizError and returns the image", async () => {
    const capture = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new UnknownVizError("viz"))
      .mockResolvedValueOnce("jpeg");
    const result = guardedCapture(capture, false);
    await vi.advanceTimersByTimeAsync(500);
    expect(await result).toBe("jpeg");
    expect(capture).toHaveBeenCalledTimes(2);
  });

  it("says what to do when the retry fails too", async () => {
    const capture = vi.fn().mockRejectedValue(new UnknownVizError("viz"));
    const result = guardedCapture(capture, false).catch((e) => e);
    await vi.advanceTimersByTimeAsync(500);
    expect(await result).toMatchObject({ message: CAPTURE_FAILED, code: -32026 });
    expect(capture).toHaveBeenCalledTimes(2);
  });

  it("swallows a late rejection of an abandoned capture", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    let fail: (e: Error) => void = () => {};
    const result = guardedCapture(
      () => new Promise<string>((_, reject) => (fail = reject)),
      false,
    ).catch((e) => e);
    await vi.advanceTimersByTimeAsync(VISIBLE_CAPTURE_BUDGET_MS + 1);
    await result;
    fail(new UnknownVizError("late"));
    await vi.advanceTimersByTimeAsync(10);
    vi.useRealTimers();
    await new Promise((r) => setTimeout(r, 10));
    process.off("unhandledRejection", unhandled);
    expect(unhandled).not.toHaveBeenCalled();
  });
});
