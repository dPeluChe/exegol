import type { GitHubIssue, GitHubOverview } from "@exegol/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notRefreshedText } from "../lib/github-repos";
import { trpcInvoke, trpcMutate } from "../lib/trpc-client";
import { useAppStore } from "../stores/app";
import { toastError } from "../stores/toasts";

const overviewKey = (projectId: string | null) => ["github-overview", projectId];

/** The project on screen; main caches an answer a little under this */
const ACTIVE_POLL_MS = 120_000;
const ACTIVE_STALE_MS = 110_000;
/** The other projects, and any with nothing to ask (`unavailable` rarely changes) */
const BACKGROUND_POLL_MS = 600_000;

const notRefreshed = toastError("PRs and issues not refreshed");

// Polls stop while Exegol has no focus, so coming back asks for whatever went stale
export function useGitHubOverview(projectId: string | null) {
  const active = useAppStore((s) => projectId !== null && s.activeProjectId === projectId);
  return useQuery({
    queryKey: overviewKey(projectId),
    queryFn: () => trpcInvoke<GitHubOverview>("github.overview", { projectId }),
    enabled: !!projectId,
    refetchInterval: (query) =>
      active && !query.state.data?.unavailable ? ACTIVE_POLL_MS : BACKGROUND_POLL_MS,
    staleTime: active ? ACTIVE_STALE_MS : BACKGROUND_POLL_MS,
    refetchOnWindowFocus: true,
  });
}

/** Every repo of the project, once per menu open; the answer feeds the sidebar and the bar */
export function useFullGitHubOverview(projectId: string | null, enabled: boolean) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ["github-overview-full", projectId],
    queryFn: async () => {
      const full = await trpcInvoke<GitHubOverview>("github.overview", { projectId, full: true });
      queryClient.setQueryData(overviewKey(projectId), full);
      return full;
    },
    enabled: enabled && !!projectId,
  });
}

/** The person asks for this project now. A repo that does not answer keeps what it said, and a
 *  toast says why */
export function useRefreshGitHubOverview(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => trpcInvoke<GitHubOverview>("github.overview", { projectId, fresh: true }),
    onSuccess: (now) => {
      queryClient.setQueryData(overviewKey(projectId), now);
      const problem = notRefreshedText(now);
      if (problem) notRefreshed(new Error(problem));
    },
    onError: notRefreshed,
  });
}

// ─── GitHub Issues ──────────────────────────────────────────────────────────

export function useGitHubIssues(projectId: string | null) {
  return useQuery({
    queryKey: ["github-issues", projectId],
    queryFn: () => trpcInvoke<GitHubIssue[]>("github.listIssues", { projectId }),
    enabled: !!projectId,
    refetchInterval: 60_000,
  });
}

export function useUpdateIssueState() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: { projectId: string; issueNumber: number; state: "open" | "closed" }) =>
      trpcMutate<{ success: boolean }>("github.updateIssueState", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["github-issues"] });
    },
  });
}

export function useUpdateIssueLabels() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: {
      projectId: string;
      issueNumber: number;
      addLabels?: string[];
      removeLabels?: string[];
    }) => trpcMutate<{ success: boolean }>("github.updateIssueLabels", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["github-issues"] });
    },
  });
}
