import { logger } from "../lib/logger";
import { delay, withTimeout } from "../lib/timeout";
import { ExegolToolError } from "../mcp/exegol-protocol";

/** The MCP bridge gives up at 30 s: answer before, so the agent gets a status it can act on.
 *  Reading the page first can take 20 s of it (a slow load, then its script) */
export const ANSWER_WITHIN_MS = 25_000;
export const VISIBLE_CAPTURE_BUDGET_MS = 12_000;
export const FULL_PAGE_CAPTURE_BUDGET_MS = 22_000;
export const CAPTURE_RETRY_DELAY_MS = 300;

const WHAT_NEXT =
  "the pane may be hidden (another tab or a project kept in the background) or not drawing. Use " +
  "browser_snapshot to read the page, or ask the person to show the pane and try again";
export const CAPTURE_STALLED = `The screenshot got no frame in time: ${WHAT_NEXT}`;
export const CAPTURE_FAILED = `The screenshot failed twice: ${WHAT_NEXT}`;

const stalled = () => new ExegolToolError(CAPTURE_STALLED, -32027);

/**
 * Runs `capture` within a time budget (`startedAt`: when the tool call began), and once more after a
 * pause if it fails (Chromium's `UnknownVizError`, no frame yet after a navigation). One that never
 * answers is abandoned, its late result or failure swallowed.
 */
export async function guardedCapture<T>(
  capture: () => Promise<T>,
  fullPage: boolean,
  startedAt = Date.now(),
): Promise<T> {
  const budget = fullPage ? FULL_PAGE_CAPTURE_BUDGET_MS : VISIBLE_CAPTURE_BUDGET_MS;
  const deadline = Math.min(Date.now() + budget, startedAt + ANSWER_WITHIN_MS);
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
    return attempt().catch((err) => {
      if (err instanceof ExegolToolError) throw err;
      logger.warn("[AgentBrowser] screenshot failed twice:", err);
      throw new ExegolToolError(CAPTURE_FAILED, -32026);
    });
  }
}
