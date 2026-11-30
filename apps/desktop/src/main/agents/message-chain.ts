/** Agent messages that may wake sessions one after another with no word from the person (qm's cap).
 *  A session's depth lives with its other per-session state: session-activity.ts */
export const MESSAGE_DEPTH_CAP = 8;

/** Past the cap, a queued message waits until the person writes in the target after it was queued */
export function chainHolds(
  p: { depth?: number; queuedAt?: number },
  msSincePerson: number | null,
  now: number,
): boolean {
  if (!p.depth || p.depth <= MESSAGE_DEPTH_CAP) return false;
  return msSincePerson === null || now - msSincePerson < (p.queuedAt ?? 0);
}

/** What a delivered message adds to the target's chain. Past the cap it only got there because the
 *  person let it through, which starts the chain over */
export const depthReached = (depth: number): number => (depth > MESSAGE_DEPTH_CAP ? 0 : depth);
