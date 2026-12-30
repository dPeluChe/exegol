import { stripTerminalReports } from "@exegol/shared";

/** `last`: a generic "continue last" with no way to check for a session first. `id`: a stored id,
 *  whose conversation the CLI may have deleted since (Claude Code: after 30 days by default) */
export type BlindResume = "last" | "id";

/** Such a CLI exits with an error within a second when it finds none */
const blindResumes = new Map<string, { kind: BlindResume; at: number }>();

/** A missing session fails at startup, after the project's `beforeAgent` hook; a later exit is the
 *  session itself ending */
export const MISSED_RESUME_WINDOW_MS = 60_000;

/** What each CLI prints when there is nothing to continue (verified 2026-10-08 where marked) */
const NO_SESSION_MESSAGES: Record<string, RegExp> = {
  // VERIFIED: "No conversation found to continue", and "... with session ID: <id>" (2.1.358)
  "claude-code": /no conversation found (to continue|with session id)/i,
  // VERIFIED: "Error: No sessions to continue in this directory."
  devin: /no sessions to continue/i,
  // From the binary: "Error: No sessions found in current directory."
  "factory-droid": /no sessions found in current directory/i,
  // From the bundle: `--continue` exits 1 with "No previous chats found."
  cursor: /no previous chats found/i,
};
const GENERIC_NO_SESSION =
  /no (previous |saved )?(sessions?|conversations?|threads?) (found|to (continue|resume))/i;

/** Whether the CLI's last output says it had no session to continue (any other error stays) */
export function saidNoSession(cliType: string, tail: string): boolean {
  return (NO_SESSION_MESSAGES[cliType]?.test(tail) ?? false) || GENERIC_NO_SESSION.test(tail);
}

export function noteBlindResume(agentId: string, kind: BlindResume, now = Date.now()): void {
  blindResumes.set(agentId, { kind, at: now });
}

/** Anything but the terminal's own replies (cursor reports, device attributes) is the user:
 *  typing, a paste, an arrow key */
export function noteAgentInput(agentId: string, data: string): void {
  if (blindResumes.has(agentId) && stripTerminalReports(data) !== "") blindResumes.delete(agentId);
}

/** The blind resume this exit was, if it found nothing: consumed, so it answers once per spawn */
export function takeMissedResume(
  agentId: string,
  exit: { exitCode: number; stopRequested: boolean; cliType: string; tail: string },
  now = Date.now(),
): BlindResume | null {
  const blind = blindResumes.get(agentId);
  blindResumes.delete(agentId);
  const missed =
    blind !== undefined &&
    exit.exitCode !== 0 &&
    !exit.stopRequested &&
    now - blind.at <= MISSED_RESUME_WINDOW_MS &&
    saidNoSession(exit.cliType, exit.tail);
  return missed ? blind.kind : null;
}
