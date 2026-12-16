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
    refetchInterval: 30_000,
  });
  return useMemo(() => {
    const byProject = new Map<string, SuspendedSession[]>();
    for (const s of data ?? [])
      byProject.set(s.projectId, [...(byProject.get(s.projectId) ?? []), s]);
    return byProject;
  }, [data]);
}
