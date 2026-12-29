import { delay, withTimeout } from "../lib/timeout";
import { ExegolToolError } from "../mcp/exegol-protocol";

/** The MCP bridge gives up at 30 s: answer well before, so the agent gets a status it can act on */
export const VISIBLE_CAPTURE_BUDGET_MS = 12_000;
export const FULL_PAGE_CAPTURE_BUDGET_MS = 22_000;
export const CAPTURE_RETRY_DELAY_MS = 300;

export const CAPTURE_STALLED =
  "The screenshot got no frame in time: the pane may be hidden (another tab or a project kept in " +
  "the background) or not drawing. Use browser_snapshot to read the page, or ask the person to " +
  "show the pane and try again";

const stalled = () => new ExegolToolError(CAPTURE_STALLED, -32026);

/**
 * Runs `capture` within a time budget, and once more after a short pause if it fails with an error
 * (Chromium's `UnknownVizError`, or no frame yet right after a navigation). A capture that never
 * answers is abandoned with an actionable error; its late result or failure is swallowed.
 */
export async function guardedCapture<T>(capture: () => Promise<T>, fullPage: boolean): Promise<T> {
  const deadline =
    Date.now() + (fullPage ? FULL_PAGE_CAPTURE_BUDGET_MS : VISIBLE_CAPTURE_BUDGET_MS);
  const attempt = () => {
    const left = deadline - Date.now();
    if (left <= 0) return Promise.reject(stalled());
    const run = capture();
    run.catch(() => {}); // abandoned by the timeout: a late rejection must not go unhandled
    return withTimeout(run, left, stalled);
  };
  try {
    return await attempt();
  } catch (first) {
    if (first instanceof ExegolToolError) throw first;
    await delay(CAPTURE_RETRY_DELAY_MS);
    return attempt();
  }
}
