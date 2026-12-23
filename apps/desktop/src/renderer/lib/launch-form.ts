/** The model dropdown's Default: which model it is when the CLI's settings say so */
export function defaultModelLabel(cliDefault: { model: string; source: string } | null): string {
  return cliDefault
    ? `Default · ${cliDefault.model} (from ${cliDefault.source})`
    : "Default (the CLI's own setting)";
}

interface PastSession {
  agentId: string;
  alias: string | null;
  cliType: string;
  taskDescription: string;
}

export interface NamedLocalSession {
  sessionId: string;
  /** The /rename name in Claude Code */
  name?: string | null;
  /** Its name in Exegol, when it ran here */
  alias?: string | null;
  title: string | null;
}

/** Its name in Exegol, then the one it has in its CLI */
function bothNames(alias: string | null | undefined, cliName: string | null | undefined): string {
  return [...new Set([alias, cliName].filter(Boolean))].join(" · ");
}

export function localSessionLabel(s: NamedLocalSession): string {
  return bothNames(s.alias, s.name ?? s.title) || s.sessionId.slice(0, 8);
}

/** What a past session is about when its CLI has no name for it; a blank task is stored as the
 *  CLI's own name, which says nothing */
export function sessionAbout(s: PastSession, cliName: string | undefined): string | null {
  if (cliName) return cliName;
  const task = s.taskDescription.trim();
  return task.toLowerCase().replace(/\s+/g, "-") === s.cliType ? null : task || null;
}

export function pastSessionLabel(s: PastSession, cliName: string | undefined): string {
  return bothNames(s.alias, sessionAbout(s, cliName)) || s.cliType;
}

/**
 * The Name row under Session: an input for a new session; a resumed one already has a name, so
 * it shows that (its name in Exegol and the CLI's own). Continue last shows the newest session
 * this CLI recorded in the folder when Exegol can read it
 */
export function sessionNameDisplay(opts: {
  session: PastSession | "last" | null;
  localSessionId: string | null;
  cliNames: Record<string, string>;
  localSessions: NamedLocalSession[];
  lastSession: NamedLocalSession | null;
}): { input: true } | { input: false; name: string } {
  const { session, localSessionId, cliNames, localSessions, lastSession } = opts;
  if (localSessionId) {
    const picked = localSessions.find((l) => l.sessionId === localSessionId);
    return { input: false, name: picked ? localSessionLabel(picked) : "Claude session" };
  }
  if (session === "last") {
    return {
      input: false,
      name: lastSession ? localSessionLabel(lastSession) : "the last session here",
    };
  }
  if (session) {
    return { input: false, name: pastSessionLabel(session, cliNames[session.agentId]) };
  }
  return { input: true };
}
