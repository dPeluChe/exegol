import { type Camera, zoomAt } from "./views-canvas";

export interface Size {
  width: number;
  height: number;
}

const MARGIN = 16;
const IMAGE_ZOOM_MAX = 16;

/** The whole image in view, centered, never enlarged past 100% */
export function fitImage(image: Size, frame: Size): Camera {
  const k = Math.min(
    1,
    Math.max(1, frame.width - MARGIN * 2) / image.width,
    Math.max(1, frame.height - MARGIN * 2) / image.height,
  );
  return {
    k,
    x: (frame.width - image.width * k) / 2,
    y: (frame.height - image.height * k) / 2,
  };
}

/** Centered on an axis where it fits; on the other, its edge never leaves the frame's margin */
function keepInView(offset: number, length: number, frame: number): number {
  if (length <= frame - MARGIN * 2) return (frame - length) / 2;
  return Math.min(MARGIN, Math.max(frame - MARGIN - length, offset));
}

/** The camera to draw: null (nothing moved, or zoomed all the way out) follows the frame's size */
export function imageCamera(camera: Camera | null, image: Size, frame: Size): Camera {
  const fit = fitImage(image, frame);
  if (!camera || camera.k <= fit.k) return fit;
  return {
    k: camera.k,
    x: keepInView(camera.x, image.width * camera.k, frame.width),
    y: keepInView(camera.y, image.height * camera.k, frame.height),
  };
}

export function zoomImage(
  camera: Camera | null,
  image: Size,
  frame: Size,
  factor: number,
  at: { x: number; y: number } = { x: frame.width / 2, y: frame.height / 2 },
): Camera | null {
  const fit = fitImage(image, frame);
  const from = imageCamera(camera, image, frame);
  const next = zoomAt(from, at.x, at.y, factor, { min: fit.k, max: IMAGE_ZOOM_MAX });
  return next.k <= fit.k ? null : imageCamera(next, image, frame);
}

export function panImage(
  camera: Camera | null,
  image: Size,
  frame: Size,
  dx: number,
  dy: number,
): Camera | null {
  if (!camera) return null;
  const from = imageCamera(camera, image, frame);
  return imageCamera({ ...from, x: from.x + dx, y: from.y + dy }, image, frame);
}
