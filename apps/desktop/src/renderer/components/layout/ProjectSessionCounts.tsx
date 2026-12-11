import { Activity, PanelsTopLeft, Pause } from "lucide-react";
import { useBackgroundWork } from "../../hooks/use-trpc-resources";
import { sessionName } from "../../lib/agent-label";
import type { AgentState } from "../../stores/agents";
import { CountTip } from "../common/CountTip";

const COUNT = "flex h-4 shrink-0 items-center gap-0.5 text-[10px]";

/** A project's sessions at a glance: suspended, working (in a turn), working in the background
 *  (at its prompt with a server or job still running) and open */
export function ProjectSessionCounts({
  live,
  suspended = [],
}: {
  live: AgentState[];
  /** Suspended sessions are stopped, so they are not in `live` */
  suspended?: AgentState[];
}) {
  const { data: background } = useBackgroundWork();
  const paused = [...live.filter((a) => a.suspended), ...suspended];
  const open = live.filter((a) => !a.suspended);
  const agents = open.filter((a) => a.cliType !== "shell");
  const working = agents.filter((a) => a.activityLevel === "busy");
  // In a turn its processes are the turn's own: only a session at its prompt counts here
  const behind = agents.flatMap((a) => {
    const programs = a.activityLevel === "busy" ? undefined : background?.get(a.id);
    return programs?.length ? [{ a, programs }] : [];
  });

  return (
    <>
      {paused.length > 0 && (
        <span
          className="flex h-4 shrink-0 items-center gap-0.5 rounded-full bg-white/5 px-1 text-[10px] text-text-muted"
          title={`${paused.length} suspended session${paused.length === 1 ? "" : "s"}`}
        >
          <Pause className="h-2.5 w-2.5" />
          {paused.length > 1 && paused.length}
        </span>
      )}
      {working.length > 0 && (
        <CountTip
          label={`${working.length} working now`}
          lines={working.map((a) => sessionName(a))}
          className={`${COUNT} text-success`}
        >
          <Activity className="h-3 w-3" />
          {working.length}
        </CountTip>
      )}
      {behind.length > 0 && (
        <CountTip
          label={`${behind.length} with work in the background`}
          lines={behind.map(({ a, programs }) => `${sessionName(a)}: ${programs.join(", ")}`)}
          className={`${COUNT} text-success/50`}
        >
          <Activity className="h-3 w-3" />
          {behind.length}
        </CountTip>
      )}
      {open.length > 0 && (
        <CountTip
          label={`${open.length} open session${open.length === 1 ? "" : "s"}`}
          lines={open.map(
            (a) =>
              `${sessionName(a)}${a.activityLevel === "busy" ? " (working)" : background?.get(a.id)?.length ? " (background)" : ""}`,
          )}
          className={`${COUNT} text-text-muted`}
        >
          <PanelsTopLeft className="h-3 w-3" />
          {open.length}
        </CountTip>
      )}
    </>
  );
}
