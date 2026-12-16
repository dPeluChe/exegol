import { BellDot, BellOff, MessageCircleQuestion } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { useGitHubOverview } from "../../hooks/use-trpc";
import { needsYou } from "../../lib/agent-groups";
import { sessionName } from "../../lib/agent-label";
import { isLiveSession } from "../../lib/sidebar-views";
import { useAgentStore } from "../../stores/agents";
import { useNotificationPrefsStore } from "../../stores/notification-prefs";
import { CountTip, shownCount } from "../common/CountTip";
import { GitHubCounts } from "../common/GitHubCounts";

const ICON = "flex h-4 shrink-0 items-center gap-0.5 text-[10px]";

export function ProjectSignals({ projectId }: { projectId: string }) {
  const waiting = useAgentStore(
    useShallow((s) =>
      Object.values(s.attentionItems).flatMap((item) => {
        if (item.projectId !== projectId) return [];
        const agent = s.agents[item.agentId];
        return agent && needsYou(agent, item) ? [sessionName(agent)] : [];
      }),
    ),
  );
  // Each project polled costs `gh` calls (main caps them per poll), so only those with a session
  const live = useAgentStore((s) =>
    Object.values(s.agents).some((a) => a.projectId === projectId && isLiveSession(a)),
  );
  const level = useNotificationPrefsStore((s) => s.levelOf(projectId));
  const { data: overview } = useGitHubOverview(live ? projectId : null);

  return (
    <>
      {level === "none" && (
        <CountTip label="Interruptions off" lines={[]} className={`${ICON} text-text-muted`}>
          <BellOff className="h-2.5 w-2.5" aria-hidden="true" />
        </CountTip>
      )}
      {level === "needs-me" && (
        <CountTip
          label="Interruptions: only what needs me"
          lines={[]}
          className={`${ICON} text-text-muted`}
        >
          <BellDot className="h-2.5 w-2.5" aria-hidden="true" />
        </CountTip>
      )}
      <GitHubCounts prs={overview?.prs ?? []} issues={overview?.issues ?? []} />
      {waiting.length > 0 && (
        <CountTip
          label={`${waiting.length} waiting on you`}
          lines={waiting}
          className={`${ICON} text-orange-400`}
        >
          <MessageCircleQuestion className="h-3 w-3" aria-hidden="true" />
          {shownCount(waiting.length)}
        </CountTip>
      )}
    </>
  );
}
