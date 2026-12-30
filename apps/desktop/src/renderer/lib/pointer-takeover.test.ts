import { describe, expect, it } from "vitest";
import { pointerTakeover } from "./pointer-takeover";

describe("pointerTakeover", () => {
  it("lets the pointer select until a key takes over", () => {
    expect(pointerTakeover(null, { x: 5, y: 5 })).toEqual({ selects: true, anchor: null });
  });

  it("ignores moves of a still pointer after a key, then gives it back once it moves", () => {
    const first = pointerTakeover("pending", { x: 100, y: 200 });
    expect(first).toEqual({ selects: false, anchor: { x: 100, y: 200 } });
    expect(pointerTakeover(first.anchor, { x: 102, y: 201 }).selects).toBe(false);
    expect(pointerTakeover(first.anchor, { x: 100, y: 210 })).toEqual({
      selects: true,
      anchor: null,
    });
  });
});
