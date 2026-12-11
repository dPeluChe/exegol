/** Where the pointer was when the keys took the selection; "pending" until its next move tells */
export type PointerAnchor = { x: number; y: number } | "pending" | null;

// A scrolled list sends moves with a still pointer (Chromium's hover update, trackpad jitter)
const TAKEOVER_PX = 4;

/** After a key moved the selection, the pointer selects again only once it really moved */
export function pointerTakeover(
  anchor: PointerAnchor,
  at: { x: number; y: number },
): { selects: boolean; anchor: PointerAnchor } {
  if (anchor === null) return { selects: true, anchor: null };
  if (anchor === "pending") return { selects: false, anchor: at };
  const moved = Math.hypot(at.x - anchor.x, at.y - anchor.y) > TAKEOVER_PX;
  return moved ? { selects: true, anchor: null } : { selects: false, anchor };
}
