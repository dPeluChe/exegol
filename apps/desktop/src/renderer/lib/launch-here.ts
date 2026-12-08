import type { AgentProvider, ResumableSession } from "@exegol/shared";

/** A terminal pane's session, as "Launch agent here" reads it */
export interface HereSource {
  id: string;
  cliType: string;
  status: string;
  launchedInShell?: boolean;
  alias?: string | null;
  taskDescription?: string;
}

/** A CLI typed in a terminal runs without Exegol's MCP, hooks or identity: relaunching it from
 *  the launcher connects it. Only once it exited to the prompt: the button never stops a CLI */
export function relaunchState(a: HereSource): "none" | "ready" | "exit-first" {
  if (a.cliType === "shell" || !a.launchedInShell) return "none";
  return a.status === "idle" ? "ready" : "exit-first";
}

/** The form's start: the typed CLI again, continuing its conversation when it can resume;
 *  else the first agent on this machine */
export function launchHereStart(
  a: HereSource,
  providers: AgentProvider[],
): { provider: AgentProvider; session: ResumableSession | null } | null {
  const own = a.cliType !== "shell" ? providers.find((p) => p.id === a.cliType) : undefined;
  if (own) {
    const session: ResumableSession | null = own.capabilities.supportsResume
      ? {
          agentId: a.id,
          cliType: a.cliType,
          alias: a.alias ?? null,
          taskDescription: a.taskDescription ?? "",
          status: a.status,
          endedAt: null,
        }
      : null;
    return { provider: own, session };
  }
  const first = providers.find((p) => p.id !== "shell" && p.installed !== false);
  return first ? { provider: first, session: null } : null;
}
