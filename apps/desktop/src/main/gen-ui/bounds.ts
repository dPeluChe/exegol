import type { Rectangle } from "electron";

export const GEN_UI_HEIGHT = { min: 220, max: 720 } as const;

/** The window at its content's height. Never placed by the person: centered on the display Exegol
 *  is on. Placed: its top-left stays, pulled back inside that display if it would leave it */
export function genUiBounds(
  current: Rectangle,
  contentHeight: number,
  workArea: Rectangle,
  placed: boolean,
): Rectangle {
  const height = Math.round(
    Math.min(Math.max(contentHeight, GEN_UI_HEIGHT.min), GEN_UI_HEIGHT.max, workArea.height),
  );
  const width = Math.min(current.width, workArea.width);
  if (!placed) {
    return {
      x: Math.round(workArea.x + (workArea.width - width) / 2),
      y: Math.round(workArea.y + (workArea.height - height) / 2),
      width,
      height,
    };
  }
  const maxX = workArea.x + workArea.width - width;
  const maxY = workArea.y + workArea.height - height;
  return {
    x: Math.min(Math.max(current.x, workArea.x), maxX),
    y: Math.min(Math.max(current.y, workArea.y), maxY),
    width,
    height,
  };
}
