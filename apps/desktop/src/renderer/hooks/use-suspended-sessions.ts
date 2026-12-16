import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { trpcInvoke } from "../lib/trpc-client";

/** agents.listSuspended row (db/queries/agent-live.ts) */
export interface SuspendedSession {
  id: string;
  projectId: string;
  alias: string | null;
  cliType: string;
  taskDescription: string | null;
}

export const SUSPENDED_SESSIONS_KEY = ["agents", "listSuspended"] as const;

/** Suspended sessions by project. The store holds live sessions of every project, but stopped
 *  ones only for the project open, so the sidebar's pause count reads them here */
export function useSuspendedSessions(): Map<string, SuspendedSession[]> {
  const { data } = useQuery({
    queryKey: SUSPENDED_SESSIONS_KEY,
    queryFn: () => trpcInvoke<SuspendedSession[]>("agents.listSuspended"),
    // Fallback only: a stop and a resume invalidate it at once
    refetchInterval: 120_000,
  });
  return useMemo(() => {
    const byProject = new Map<string, SuspendedSession[]>();
    for (const s of data ?? []) {
      const list = byProject.get(s.projectId);
      if (list) list.push(s);
      else byProject.set(s.projectId, [s]);
    }
    return byProject;
  }, [data]);
}
