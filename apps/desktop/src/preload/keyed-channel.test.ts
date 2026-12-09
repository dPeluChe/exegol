import { describe, expect, it, vi } from "vitest";
import { keyedChannel } from "./keyed-channel";

describe("keyedChannel", () => {
  it("attaches one listener, routes by key and detaches with the last subscriber", () => {
    const held: { listener?: (event: unknown, ...args: unknown[]) => void } = {};
    const on = vi.fn((l) => {
      held.listener = l;
    });
    const off = vi.fn(() => {
      held.listener = undefined;
    });
    const subscribe = keyedChannel(on, off);
    const a = vi.fn();
    const b = vi.fn();
    const stopA = subscribe("a", a);
    const stopB = subscribe("b", b);
    expect(on).toHaveBeenCalledTimes(1);

    held.listener?.({}, "a", "data", 3);
    expect(a).toHaveBeenCalledWith("data", 3);
    expect(b).not.toHaveBeenCalled();

    stopA();
    stopA();
    expect(off).not.toHaveBeenCalled();
    stopB();
    expect(off).toHaveBeenCalledTimes(1);
    subscribe("a", a);
    expect(on).toHaveBeenCalledTimes(2);
  });
});
