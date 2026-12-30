import { describe, expect, it } from "vitest";
import { fitImage, imageCamera, panImage, zoomImage } from "./image-zoom";

const image = { width: 4000, height: 2000 };
const frame = { width: 1032, height: 832 };

describe("image zoom", () => {
  it("fits a large image centered and leaves a small one at 100%", () => {
    expect(fitImage(image, frame)).toEqual({ k: 0.25, x: 16, y: 166 });
    expect(fitImage({ width: 100, height: 100 }, frame).k).toBe(1);
    // Under the Views canvas' 10% floor
    expect(fitImage({ width: 20_000, height: 100 }, frame).k).toBe(0.05);
  });

  it("keeps the image point under the pointer while zooming in", () => {
    const at = { x: 516, y: 416 };
    const cam = zoomImage(null, image, frame, 4, at);
    expect(cam?.k).toBe(1);
    expect((at.x - (cam?.x ?? 0)) / 1).toBe(2000);
    expect((at.y - (cam?.y ?? 0)) / 1).toBe(1000);
  });

  it("goes back to following the frame when zoomed all the way out", () => {
    const cam = zoomImage(null, image, frame, 2);
    expect(zoomImage(cam, image, frame, 0.1)).toBeNull();
    expect(imageCamera(null, image, { width: 532, height: 832 }).k).toBe(0.125);
  });

  it("never loses the image out of the frame", () => {
    const cam = zoomImage(null, image, frame, 4);
    expect(panImage(cam, image, frame, 99_999, 99_999)).toEqual({ k: 1, x: 16, y: 16 });
    expect(panImage(cam, image, frame, -99_999, -99_999)).toEqual({ k: 1, x: -2984, y: -1184 });
    expect(panImage(null, image, frame, 50, 50)).toBeNull();
  });
});
