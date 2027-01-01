import type { Agent, AgentCliType, AgentProvider } from "@exegol/shared";
import { cn } from "@exegol/ui";
import { memo, useCallback, useState } from "react";
import { useProjectContext } from "../../contexts/ProjectContext";
import { useLaunchableProviders } from "../../hooks/use-providers";
import { focusNewPane } from "../../lib/pane-focus";
import { openInNewTab, showInPane } from "../../lib/spawn-shell";
import { trpcMutate } from "../../lib/trpc-client";
import { findAgentPane, useAgentStore } from "../../stores/agents";
import { getFocusedOrFirstPaneId, getProjectState } from "../../stores/workspace";
import { AgentIcon } from "../common/AgentIcon";

export const QuickLaunchBar = memo(function QuickLaunchBar() {
  const { projectId } = useProjectContext();
  const [launching, setLaunching] = useState<string | null>(null);
  const cliAgents = useLaunchableProviders();

  const handleLaunch = useCallback(
    async (cli: AgentProvider) => {
      if (!projectId || launching) return;
      setLaunching(cli.id);
      try {
        const agent = await trpcMutate<Agent>("agents.spawn", {
          projectId,
          cliType: cli.id as AgentCliType,
          taskDescription: cli.name,
        });

        // Read fresh state to avoid stale closure
        const freshPw = getProjectState();
        const activeTab = freshPw.tabs.find((t) => t.id === freshPw.activeTabId);
        // T95: Prefer focused pane over first pane when targeting
        const targetPaneId = activeTab ? getFocusedOrFirstPaneId(activeTab) : null;
        const targetPane = targetPaneId ? freshPw.panes[targetPaneId] : null;

        // Only replace empty panes or terminals with stopped/no agent
        // NEVER replace a pane with a running agent — that orphans the session
        const agentState = targetPane?.agentId
          ? useAgentStore.getState().agents[targetPane.agentId]
          : null;
        const isRunningAgent =
          agentState &&
          ["running", "spawning", "waiting_input", "paused"].includes(agentState.status);
        const canReplace =
          targetPane?.type === "empty" || (targetPane?.type === "terminal" && !isRunningAgent);

        if (canReplace && targetPaneId) showInPane(agent, targetPaneId);
        else openInNewTab(agent);
        const placed = findAgentPane(agent.id, projectId);
        if (placed) focusNewPane(placed.paneId);
      } catch (err) {
        console.error("[QuickLaunchBar] Spawn failed:", err);
      } finally {
        setLaunching(null);
      }
    },
    [projectId, launching],
  );

  return (
    <div className="flex h-full max-w-[35%] shrink-0 items-center gap-1 overflow-x-auto border-l border-border/40 px-1.5">
      {cliAgents.map((cli) => (
        <button
          type="button"
          key={cli.id}
          disabled={launching === cli.id}
          onClick={() => handleLaunch(cli)}
          className={cn(
            "group/cli relative flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full px-1 text-[9px] font-bold transition-all",
            "bg-zinc-700 text-zinc-400 hover:text-white",
            launching === cli.id && "opacity-40",
          )}
          style={{ "--cli-color": cli.color } as React.CSSProperties}
          title={cli.name}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLElement).style.background = cli.color;
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLElement).style.background = "";
          }}
        >
          <AgentIcon
            provider={cli.id}
            size={14}
            fallback={cli.icon}
            fallbackColor={cli.color}
            className="rounded-full"
          />
        </button>
      ))}
    </div>
  );
});
