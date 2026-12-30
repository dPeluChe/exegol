import { LIVE_STATUSES } from "@exegol/shared";
import { useMemo } from "react";
import { needsYou } from "../lib/agent-groups";
import type { ProjectFacts } from "../lib/project-filter";
import { useAgentStore } from "../stores/agents";
import { useSuspendedSessions } from "./use-suspended-sessions";

/** Which projects hold live, suspended or waiting agent sessions (plain terminals never count) */
export function useProjectFacts(): ProjectFacts {
  const agents = useAgentStore((s) => s.agents);
  const attentionItems = useAgentStore((s) => s.attentionItems);
  const suspendedByProject = useSuspendedSessions();
  return useMemo(() => {
    const live = new Set<string>();
    const suspended = new Set(suspendedByProject.keys());
    for (const a of Object.values(agents)) {
      if (a.cliType === "shell" || !LIVE_STATUSES.has(a.status)) continue;
      if (a.suspended) suspended.add(a.projectId);
      else live.add(a.projectId);
    }
    const attention = new Set<string>();
    for (const item of Object.values(attentionItems)) {
      const agent = agents[item.agentId];
      if (agent && needsYou(agent, item)) attention.add(item.projectId);
    }
    return { live, suspended, attention };
  }, [agents, attentionItems, suspendedByProject]);
}
