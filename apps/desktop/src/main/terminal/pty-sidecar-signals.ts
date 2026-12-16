// macOS's Force Quit panel sends one SIGTERM to the sidecar along with its app's other
// processes; Exegol's own stops use the shutdown RPC, then SIGINT
export const TERM_CONFIRM_MS = 10_000;

/** Whether a signal stops the sidecar: a lone SIGTERM with live sessions does not */
export function stopsOnSignal(
  signal: NodeJS.Signals,
  liveSessions: number,
  lastTermAt: number | null,
  now: number,
): boolean {
  if (signal !== "SIGTERM" || liveSessions === 0) return true;
  return lastTermAt !== null && now - lastTermAt <= TERM_CONFIRM_MS;
}
