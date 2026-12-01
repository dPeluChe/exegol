/** Agent messages that wake sessions one after another with no word from the person (qm's cap),
 *  counted only while they come fast: a review loop that works between messages never reaches it.
 *  A session's hops live with its other per-session state: session-activity.ts */
export const MESSAGE_DEPTH_CAP = 6;
export const CHAIN_WINDOW_MS = 15 * 60_000;
export const CHAIN_WINDOW_MINUTES = CHAIN_WINDOW_MS / 60_000;

/** When each message of the chain was sent, those still inside the window */
export const recentHops = (hops: readonly number[], now: number): number[] =>
  hops.filter((t) => now - t < CHAIN_WINDOW_MS);

/** Past the cap, a queued message waits until the person writes in the target after it was queued */
export function chainHolds(
  p: { hops?: readonly number[]; queuedAt?: number },
  msSincePerson: number | null,
  now: number,
): boolean {
  if (!p.hops || p.hops.length <= MESSAGE_DEPTH_CAP) return false;
  return msSincePerson === null || now - msSincePerson < (p.queuedAt ?? 0);
}

/** What a delivered message adds to the target's chain. Past the cap it only got there because the
 *  person let it through, which starts the chain over */
export const hopsReached = (hops: readonly number[]): readonly number[] =>
  hops.length > MESSAGE_DEPTH_CAP ? [] : hops;
