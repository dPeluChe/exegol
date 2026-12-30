import type { PrWatchStatus } from "@exegol/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { QuietAgent } from "../components/common/QuietControls";
import { setAgentPrWatch } from "../lib/session-quiet";
import { trpcInvoke } from "../lib/trpc-client";
import { useMountEffect } from "./use-mount-effect";

export const prWatchStatusKey = (agentId: string) => ["agents", "prWatchStatus", agentId];

function describe(status: PrWatchStatus | undefined): { label: string; title: string } {
  const pr = status?.pr;
  if (!pr) {
    return {
      label: "PR watch",
      title: status?.lastPolledAt
        ? "Watching, but this branch has no open PR. Click to stop"
        : "Watching: checking the branch's PR now. Click to stop",
    };
  }
  const problems = [
    pr.failingChecks > 0 && `${pr.failingChecks} failing check${pr.failingChecks === 1 ? "" : "s"}`,
    pr.conflicting && "merge conflicts",
  ].filter(Boolean);
  return {
    label: `PR #${pr.number}`,
    title:
      `Watching ${pr.url}${problems.length ? `: ${problems.join(", ")}` : ""}. ` +
      "Checks, reviews and conflicts reach the agent at its next turn. Click to stop",
  };
}

/** Opt-in: tell the agent about its PR's failing checks, new reviews and conflicts */
export function usePrWatch(agent: QuietAgent | null) {
  const on = !!agent?.prWatch;
  const id = agent?.id ?? "";
  const queryClient = useQueryClient();
  const { data: status } = useQuery({
    queryKey: prWatchStatusKey(id),
    queryFn: () => trpcInvoke<PrWatchStatus>("agents.prWatchStatus", { id }),
    enabled: on && !!agent,
  });
  useMountEffect(() =>
    window.api.onPrWatch(({ agentId }) =>
      queryClient.invalidateQueries({ queryKey: prWatchStatusKey(agentId) }),
    ),
  );
  const toggle = () => {
    if (!agent) return;
    setAgentPrWatch(agent.id, !on)
      .then(() => queryClient.invalidateQueries({ queryKey: prWatchStatusKey(agent.id) }))
      .catch((err) => console.error("[PrWatch] toggle failed:", err));
  };
  const { label, title } = on
    ? describe(status)
    : {
        label: "Watch PR",
        title:
          "Watch this branch's PR: failing checks, review comments and merge conflicts are sent to the agent at its next turn",
      };
  const alert = on && !!status?.pr && (status.pr.failingChecks > 0 || status.pr.conflicting);
  return { on, status, toggle, label, title, alert };
}
