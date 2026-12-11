/** Shells and full-screen TUIs: their escape sequences and status-like text read as "failed"/"waiting_input" */
export const SKIP_PARSING: ReadonlySet<string> = new Set([
  "shell",
  "crush",
  "opencode",
  "kiro",
  "grok",
]);
