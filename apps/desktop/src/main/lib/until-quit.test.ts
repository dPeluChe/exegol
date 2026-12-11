import { afterEach, describe, expect, it, vi } from "vitest";
import { clearUntilQuit, untilQuit } from "./until-quit";

afterEach(() => vi.useRealTimers());

describe("untilQuit", () => {
  it("clears registered intervals and timeouts so no sweep runs after quit", () => {
    vi.useFakeTimers();
    const tick = vi.fn();
    untilQuit(setInterval(tick, 100));
    untilQuit(setTimeout(tick, 150));
    vi.advanceTimersByTime(100);
    expect(tick).toHaveBeenCalledTimes(1);
    clearUntilQuit();
    vi.advanceTimersByTime(1_000);
    expect(tick).toHaveBeenCalledTimes(1);
  });
});
