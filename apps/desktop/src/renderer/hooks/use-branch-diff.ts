import { useQuery } from "@tanstack/react-query";
import { trpcInvoke } from "../lib/trpc-client";

export interface BranchDiff {
  base: string | null;
  diff: string;
}

/** The session's branch over its base; asked only while the branch menu is open */
export function useBranchDiff(
  projectId: string | null,
  agentId: string | undefined,
  open: boolean,
) {
  return useQuery({
    queryKey: ["git", "branchDiff", projectId, agentId ?? null],
    queryFn: () => trpcInvoke<BranchDiff>("diff.branchDiff", { projectId, agentId }),
    enabled: open && projectId !== null,
    staleTime: 10_000,
  });
}

/** Files in a unified diff, counted from its headers without parsing hunks */
export function countDiffFiles(diff: string): number {
  return diff.match(/^diff --git /gm)?.length ?? 0;
}
