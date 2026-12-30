import type { Project } from "@exegol/shared";
import { useMemo } from "react";
import { useProjectShortcuts } from "../lib/live-tabs";
import { autoOrderProjects } from "../lib/project-order";
import { type AgentState, isLiveAgent, useAgentStore } from "../stores/agents";
import { useAppStore } from "../stores/app";
import { useWatchStore } from "../stores/watch";
import { useProjects } from "./use-trpc";

/** Projects with something live: a running (non-shell) session or one pinned on the Dashboard */
function useActiveProjects(agents: Record<string, AgentState>): Set<string> {
  const watched = useWatchStore((s) => s.watched);
  return useMemo(() => {
    const active = new Set<string>();
    for (const a of Object.values(agents)) {
      if (isLiveAgent(a)) active.add(a.projectId);
    }
    for (const id of watched) {
      const a = agents[id];
      if (a) active.add(a.projectId);
    }
    return active;
  }, [agents, watched]);
}

/** Every project in the order the sidebar shows them: by hand, or its auto order */
export function useSidebarProjects(): Project[] | undefined {
  const { data: stored } = useProjects();
  const agents = useAgentStore((s) => s.agents);
  const shortcuts = useProjectShortcuts();
  const active = useActiveProjects(agents);
  const auto = useAppStore((s) => s.projectsOrder === "auto");
  return useMemo(
    () => (stored && auto ? autoOrderProjects(stored, shortcuts, active) : stored),
    [stored, auto, shortcuts, active],
  );
}
