import { Activity, CirclePause, PanelsTopLeft } from "lucide-react";
import { useBackgroundWork } from "../../hooks/use-trpc-resources";
import { sessionName } from "../../lib/agent-label";
import { plural } from "../../lib/plural";
import type { AgentState } from "../../stores/agents";
import { COUNT_ICON, CountTip, shownCount } from "../common/CountTip";

type SessionNamed = Parameters<typeof sessionName>[0] & { id: string };

/** A project's sessions at a glance: suspended, working (in a turn or with work in the
 *  background: at its prompt with a server or job still running) and open */
export function ProjectSessionCounts({
  live,
  suspended = [],
}: {
  live: AgentState[];
  /** Suspended sessions are stopped, so they are not in `live` */
  suspended?: SessionNamed[];
}) {
  const { data: background } = useBackgroundWork();
  const liveIds = new Set(live.map((a) => a.id));
  const paused = [
    ...live.filter((a) => a.suspended),
    ...suspended.filter((s) => !liveIds.has(s.id)),
  ];
  const open = live.filter((a) => !a.suspended);
  const agents = open.filter((a) => a.cliType !== "shell");
  const working = agents.filter((a) => a.activityLevel === "busy");
  // In a turn its processes are the turn's own: only a session at its prompt counts here
  const behind = agents.flatMap((a) => {
    const programs = a.activityLevel === "busy" ? undefined : background?.get(a.id);
    return programs?.length ? [{ a, programs }] : [];
  });
  const active = working.length + behind.length;
  const activeLabel = [
    working.length > 0 && `${working.length} working now`,
    behind.length > 0 && `${behind.length} with work in the background`,
  ]
    .filter(Boolean)
    .join(", ");

  return (
    <>
      {paused.length > 0 && (
        <CountTip
          label={plural(paused.length, "suspended session")}
          lines={paused.map((a) => sessionName(a))}
          className={`${COUNT_ICON} text-yellow-600`}
        >
          {shownCount(paused.length)}
          <CirclePause className="h-3 w-3" aria-hidden="true" />
        </CountTip>
      )}
      {active > 0 && (
        <CountTip
          label={activeLabel}
          lines={[
            ...working.map((a) => `${sessionName(a)} (working)`),
            ...behind.map(({ a, programs }) => `${sessionName(a)}: ${programs.join(", ")}`),
          ]}
          className={`${COUNT_ICON} ${working.length > 0 ? "text-success" : "text-success/50"}`}
        >
          {shownCount(active)}
          <Activity className="h-3 w-3" aria-hidden="true" />
        </CountTip>
      )}
      {open.length > 0 && (
        <CountTip
          label={plural(open.length, "open session")}
          lines={open.map(
            (a) =>
              `${sessionName(a)}${a.activityLevel === "busy" ? " (working)" : background?.get(a.id)?.length ? " (background)" : ""}`,
          )}
          className={`${COUNT_ICON} text-text-muted`}
        >
          {shownCount(open.length)}
          <PanelsTopLeft className="h-3 w-3" aria-hidden="true" />
        </CountTip>
      )}
    </>
  );
}
