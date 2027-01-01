import { type RefObject, useEffect } from "react";

/** Close on a mouse press or a right-click outside `ref`, or on Escape, while `active` */
export function useDismiss(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  onDismiss: () => void,
): void {
  useEffect(() => {
    if (!active) return;
    const onMouseDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onDismiss();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      // A focused terminal behind would send it: Esc interrupts an agent's turn
      e.stopPropagation();
      onDismiss();
    };
    window.addEventListener("mousedown", onMouseDown);
    // A terminal can keep a right press to itself: its menu must still close the one open before
    window.addEventListener("contextmenu", onMouseDown, true);
    // Capture: before the view or window behind, which leaves a prevented Esc alone
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("contextmenu", onMouseDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [ref, active, onDismiss]);
}
