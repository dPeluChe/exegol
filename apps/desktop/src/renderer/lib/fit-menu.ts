/** Room kept between a menu and the window's edge */
const MARGIN = 4;

/**
 * Where a menu opened at `point` fits: below and to the right of the cursor when there is room,
 * otherwise above it or to its left. Taller than the window: pinned to the top, capped to scroll.
 */
export function fitMenuToViewport(
  point: { x: number; y: number },
  size: { width: number; height: number },
  viewport: { width: number; height: number },
): { left: number; top: number; maxHeight: number } {
  const maxHeight = viewport.height - MARGIN * 2;
  const height = Math.min(size.height, maxHeight);
  let left = point.x;
  if (left + size.width + MARGIN > viewport.width) left = Math.max(MARGIN, point.x - size.width);
  let top = point.y;
  if (top + height + MARGIN > viewport.height) top = Math.max(MARGIN, point.y - height);
  return { left, top, maxHeight };
}

const DROP_MIN = 200;

/** A wide panel dropped from a chip: under it, or over it when the room below is short and above
 *  is larger; as wide as fits up to `maxWidth`, never past the window's edges */
export function placeDropPanel(
  chip: { left: number; top: number; bottom: number },
  maxWidth: number,
  viewport: { width: number; height: number },
): { left: number; width: number; maxHeight: number; top?: number; bottom?: number } {
  const width = Math.max(0, Math.min(maxWidth, viewport.width - MARGIN * 2));
  const left = Math.max(MARGIN, Math.min(chip.left, viewport.width - width - MARGIN));
  const below = viewport.height - chip.bottom - 4 - MARGIN;
  const above = chip.top - 4 - MARGIN;
  if (below >= DROP_MIN || below >= above) {
    return { left, width, top: chip.bottom + 4, maxHeight: Math.max(0, below) };
  }
  return { left, width, bottom: viewport.height - chip.top + 4, maxHeight: Math.max(0, above) };
}

type Box = { width: number; height: number };
const GAP = 10;
const EDGE = 8;

/**
 * Where the design issue bubble sits in its pane: below the element, else above it, else over
 * it (an element as tall as the page), always inside the pane; `at` is where a drag left it.
 */
export function placeIssueBubble(
  rect: { x: number; y: number; width: number; height: number },
  bubble: Box,
  box: Box,
  at?: { left: number; top: number },
): { left: number; top: number; width: number; maxHeight: number; arrow: "up" | "down" | null } {
  const maxHeight = Math.max(0, box.height - EDGE * 2);
  const width = Math.min(bubble.width, Math.max(0, box.width - EDGE * 2));
  const height = Math.min(bubble.height, maxHeight);
  const clamp = (v: number, max: number) => Math.min(Math.max(v, EDGE), Math.max(EDGE, max));
  const below = rect.y + rect.height + GAP;
  const above = rect.y - GAP - height;
  let top: number;
  let arrow: "up" | "down" | null = null;
  if (below + height <= box.height - EDGE) {
    top = below;
    arrow = "up";
  } else if (above >= EDGE) {
    top = above;
    arrow = "down";
  } else {
    top = Math.max(rect.y, 0) + GAP;
  }
  const left = rect.x + rect.width / 2 - width / 2;
  return {
    left: clamp(at?.left ?? left, box.width - width - EDGE),
    top: clamp(at?.top ?? top, box.height - height - EDGE),
    width,
    maxHeight,
    arrow: at ? null : arrow,
  };
}

/** A rect the page measured, in its host's pixels: the webview's offset there and its zoom */
export function pageRectToHost(
  rect: { x: number; y: number; width: number; height: number },
  page: { x: number; y: number; zoom: number },
): { x: number; y: number; width: number; height: number } {
  const z = page.zoom;
  return {
    x: page.x + rect.x * z,
    y: page.y + rect.y * z,
    width: rect.width * z,
    height: rect.height * z,
  };
}
