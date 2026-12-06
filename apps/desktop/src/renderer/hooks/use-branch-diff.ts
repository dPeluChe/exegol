import { useQuery } from "@tanstack/react-query";
import { trpcInvoke } from "../lib/trpc-client";

export interface BranchDiff {
  base: string | null;
  files: number;
  diff: string;
  problem?: string;
}

interface Target {
  projectId: string | null;
  agentId: string | undefined;
  /** The PR's base branch when the branch has one */
  prBase: string | undefined;
}

const ask = (t: Target, patch: boolean) =>
  trpcInvoke<BranchDiff>("diff.branchDiff", {
    projectId: t.projectId,
    agentId: t.agentId,
    prBase: t.prBase,
    patch,
  });

/** The file count over the base, a name-only diff, while the branch menu is open */
export function useBranchDiffCount(t: Target, open: boolean) {
  return useQuery({
    queryKey: ["git", "branchDiff", "count", t.projectId, t.agentId ?? null, t.prBase ?? null],
    queryFn: () => ask(t, false),
    enabled: open && t.projectId !== null,
    staleTime: 10_000,
  });
}

/** The patch, read fresh each time its panel opens */
export function useBranchDiffPatch(t: Target, open: boolean) {
  return useQuery({
    queryKey: ["git", "branchDiff", "patch", t.projectId, t.agentId ?? null, t.prBase ?? null],
    queryFn: () => ask(t, true),
    enabled: open && t.projectId !== null,
    staleTime: 0,
  });
}
