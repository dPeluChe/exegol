import { describe, expect, it } from "vitest";
import { fitMenuToViewport, pageRectToHost, placeDropPanel, placeIssueBubble } from "./fit-menu";

const viewport = { width: 1000, height: 800 };
const size = { width: 200, height: 300 };

describe("fitMenuToViewport", () => {
  it("opens at the cursor when it fits", () => {
    expect(fitMenuToViewport({ x: 100, y: 100 }, size, viewport)).toMatchObject({
      left: 100,
      top: 100,
    });
  });

  it("opens upward near the bottom edge and leftward near the right edge", () => {
    expect(fitMenuToViewport({ x: 900, y: 700 }, size, viewport)).toMatchObject({
      left: 700,
      top: 400,
    });
  });

  it("taller than the window: pinned to the top, capped so it scrolls", () => {
    const fit = fitMenuToViewport({ x: 10, y: 500 }, { width: 200, height: 2000 }, viewport);
    expect(fit).toEqual({ left: 10, top: 4, maxHeight: 792 });
  });
});

describe("placeIssueBubble", () => {
  const bubble = { width: 288, height: 250 };
  const box = { width: 1000, height: 600 };

  it("below a small element when there is room, arrow up", () => {
    expect(placeIssueBubble({ x: 100, y: 50, width: 100, height: 40 }, bubble, box)).toMatchObject({
      top: 100,
      arrow: "up",
    });
  });

  it("above an element near the bottom, arrow down", () => {
    expect(placeIssueBubble({ x: 100, y: 500, width: 100, height: 40 }, bubble, box)).toMatchObject(
      {
        top: 240,
        arrow: "down",
      },
    );
  });

  it("an element taller than the pane: over it, inside the pane", () => {
    const fit = placeIssueBubble({ x: 0, y: -400, width: 1031, height: 1067 }, bubble, box);
    expect(fit.top).toBe(10);
    expect(fit.top + bubble.height).toBeLessThanOrEqual(box.height - 8);
    expect(fit.left + bubble.width).toBeLessThanOrEqual(box.width - 8);
    expect(fit.arrow).toBeNull();
  });

  it("a dragged spot is kept inside the pane and drops the arrow", () => {
    const rect = { x: 100, y: 50, width: 100, height: 40 };
    expect(placeIssueBubble(rect, bubble, box, { left: 300, top: 200 })).toEqual({
      left: 300,
      top: 200,
      width: 288,
      maxHeight: 584,
      arrow: null,
    });
    expect(placeIssueBubble(rect, bubble, box, { left: 5000, top: -50 })).toMatchObject({
      left: 1000 - 288 - 8,
      top: 8,
    });
  });

  it("narrower than the bubble: the bubble shrinks to the pane", () => {
    const fit = placeIssueBubble({ x: 10, y: 10, width: 50, height: 20 }, bubble, {
      width: 200,
      height: 600,
    });
    expect(fit).toMatchObject({ left: 8, width: 184 });
  });
});

describe("pageRectToHost", () => {
  it("adds the webview's offset and scales by its zoom", () => {
    expect(
      pageRectToHost({ x: 10, y: 20, width: 100, height: 50 }, { x: 40, y: 0, zoom: 1.5 }),
    ).toEqual({
      x: 55,
      y: 30,
      width: 150,
      height: 75,
    });
  });
});

describe("placeDropPanel", () => {
  const viewport = { width: 1200, height: 800 };
  it("drops under the chip, moved left when it would pass the right edge", () => {
    expect(placeDropPanel({ left: 100, top: 20, bottom: 40 }, 720, viewport)).toEqual({
      left: 100,
      top: 44,
      width: 720,
      maxHeight: 752,
    });
    expect(placeDropPanel({ left: 900, top: 20, bottom: 40 }, 720, viewport).left).toBe(476);
  });

  it("opens over a chip near the bottom, sized to the room above", () => {
    expect(placeDropPanel({ left: 100, top: 700, bottom: 716 }, 720, viewport)).toEqual({
      left: 100,
      width: 720,
      bottom: 104,
      maxHeight: 692,
    });
  });

  it("narrows to a small window", () => {
    expect(
      placeDropPanel({ left: 50, top: 20, bottom: 40 }, 720, { width: 500, height: 800 }),
    ).toMatchObject({ left: 4, width: 492 });
  });
});
