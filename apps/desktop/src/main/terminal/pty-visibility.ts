/**
 * T178 — don't ship bytes to a renderer that has nobody to show them to.
 *
 * The renderer already avoided PARSING output for hidden panes (T115 dormant
 * ring), but the expensive half still ran: every chunk from every hidden agent
 * was structured-cloned across IPC and dispatched before being dropped. With
 * ten agent panes open and one visible, nine paid full IPC cost forever.
 *
 * Output goes only to the windows with a view on screen. Main still feeds its own
 * emulator, the Rust output processor, scrollback and the messaging quiescence
 * clock — everything that decides behaviour keeps seeing every byte. Hiding a
 * pane changes what is DRAWN, never what is understood.
 *
 * Viewers are tracked by IDENTITY, not by a counter. A counter can only be
 * decremented by someone who remembers to, so an unmount without a matching
 * "hidden", or a renderer reload, leaves a phantom viewer and the gate silently
 * stops engaging — a failure you cannot see in a bug report. Keyed by
 * webContents id, a reload simply drops every id that window held.
 */

/** agentId → window (webContents id) → its views showing the agent. Absent agent = never
 *  reported; a window with an empty set had views, none shown now. Per view, not per window: a
 *  pane and its Overview mirror share a window, and the pane unmounting must not silence the
 *  mirror (T194). */
const viewers = new Map<string, Map<number, Set<string>>>();

/** agentId → windows on screen; kept with `viewers` so the per-chunk read allocates nothing */
const shownWindows = new Map<string, number[]>();

/** agentId → windows whose views missed output since their last repaint */
const missedOutput = new Map<string, Set<number>>();

const NONE: readonly number[] = Object.freeze([]);

function refresh(agentId: string): void {
  const windows = viewers.get(agentId);
  if (!windows) return;
  const shown: number[] = [];
  for (const [windowId, views] of windows) if (views.size > 0) shown.push(windowId);
  shownWindows.set(agentId, shown);
}

export function setTerminalViewerVisible(
  agentId: string,
  windowId: number,
  visible: boolean,
  viewId: string,
): void {
  let windows = viewers.get(agentId);
  if (!windows) {
    windows = new Map();
    viewers.set(agentId, windows);
  }
  let views = windows.get(windowId);
  if (!views) {
    views = new Set();
    windows.set(windowId, views);
  }
  if (visible) views.add(viewId);
  else views.delete(viewId);
  refresh(agentId);
}

/** A window went away — it can no longer be showing anything. */
export function forgetViewer(windowId: number): void {
  for (const [agentId, windows] of viewers) {
    if (windows.delete(windowId)) refresh(agentId);
    missedOutput.get(agentId)?.delete(windowId);
  }
}

/** Every view of this agent is gone for good (session ended). */
export function forgetTerminalViewers(agentId: string): void {
  viewers.delete(agentId);
  shownWindows.delete(agentId);
  missedOutput.delete(agentId);
}

/** The windows to send a chunk to; null when no view ever reported (every window gets it). A
 *  window whose views are all hidden is marked, so its next reveal repaints from a snapshot. */
export function outputTargets(agentId: string): readonly number[] | null {
  const windows = viewers.get(agentId);
  if (!windows) return null;
  const shown = shownWindows.get(agentId) ?? NONE;
  if (shown.length === windows.size) return shown;
  for (const [windowId, views] of windows) {
    if (views.size > 0) continue;
    let missed = missedOutput.get(agentId);
    if (!missed) {
      missed = new Set();
      missedOutput.set(agentId, missed);
    }
    missed.add(windowId);
  }
  return shown;
}

/** False only when a view has explicitly reported that none of them are shown. */
export function hasVisibleViewer(agentId: string): boolean {
  return !viewers.has(agentId) || (shownWindows.get(agentId)?.length ?? 0) > 0;
}

/** A view reported it is on screen now (a session never mounted counts as not shown) */
export function isShownNow(agentId: string): boolean {
  return (shownWindows.get(agentId)?.length ?? 0) > 0;
}

/** True once per gap, when this window has output it never received — its view must repaint from
 *  a snapshot rather than resume mid-stream. */
export function consumeMissedOutput(agentId: string, windowId: number): boolean {
  return missedOutput.get(agentId)?.delete(windowId) ?? false;
}

/** A view's report that needs a repaint: shown, not a fresh mount (it fetched its own snapshot),
 *  and its window missed output. A fresh mount leaves the mark to the view that missed it. */
export function revealNeedsRepaint(
  agentId: string,
  windowId: number,
  visible: boolean,
  fresh: boolean | undefined,
): boolean {
  return visible && !fresh && consumeMissedOutput(agentId, windowId);
}
