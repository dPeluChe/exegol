import { describe, expect, it } from "vitest";
import { genUiBounds } from "./bounds";

const display = { x: 1440, y: 25, width: 1920, height: 1055 };
const win = { x: 0, y: 0, width: 440, height: 520 };

describe("genUiBounds", () => {
  it("centers an unplaced window on Exegol's display at its content's height", () => {
    expect(genUiBounds(win, 300, display, false)).toEqual({
      x: 1440 + 740,
      y: 25 + 378,
      width: 440,
      height: 300,
    });
  });

  it("keeps the height between its bounds and inside the display", () => {
    expect(genUiBounds(win, 40, display, false).height).toBe(220);
    expect(genUiBounds(win, 5000, display, false).height).toBe(720);
    expect(genUiBounds(win, 5000, { ...display, height: 500 }, false).height).toBe(500);
  });

  it("keeps where the person put it, pulled back inside when it grows past the bottom", () => {
    const placed = { ...win, x: 1600, y: 700 };
    expect(genUiBounds(placed, 300, display, true)).toMatchObject({ x: 1600, y: 700 });
    expect(genUiBounds(placed, 600, display, true)).toMatchObject({ x: 1600, y: 25 + 1055 - 600 });
  });
});
