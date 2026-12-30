import { type Agent, pathBase } from "@exegol/shared";
import { useQuery } from "@tanstack/react-query";
import { useEnabledProviders } from "../../hooks/use-providers";
import { useProject } from "../../hooks/use-trpc";
import { type HereSource, launchHereStart } from "../../lib/launch-here";
import { handOverWhenUp, hereState } from "../../lib/launch-here-handover";
import { launcherRelFor } from "../../lib/launcher";
import { trpcInvoke } from "../../lib/trpc-client";
import { useWorkspaceStore } from "../../stores/workspace";
import type { SpawnForm } from "../agents/use-spawn-form";
import { PaneLaunchForm } from "../workspace/PaneLaunchForm";

/** Continue last, or a new session left unnamed: it takes the terminal's name. A session picked
 *  by name keeps its own, and a typed name wins */
const takesName = (f: SpawnForm) =>
  f.session === "last" || (!f.session && !f.localSessionId && !f.name.trim());

/** The launcher's form over a live terminal: the agent starts in this pane, in the folder the
 *  terminal is in (the project root when it is outside), and the terminal closes once it is up */
export function LaunchHereOverlay({
  projectId,
  paneId,
  source,
  onClose,
}: {
  projectId: string;
  paneId: string;
  source: HereSource;
  onClose: () => void;
}) {
  const providers = useEnabledProviders();
  const { data: project } = useProject(projectId);
  const cwd = useWorkspaceStore((s) => s.paneCwd[paneId]);
  // The row as main holds it now: a promotion cleared the handles an earlier run left
  const { data: row, isPending } = useQuery({
    queryKey: ["launchHereSource", source.id],
    queryFn: () => trpcInvoke<Agent | null>("agents.get", { id: source.id }),
    staleTime: 0,
    gcTime: 0,
  });
  const start = isPending
    ? null
    : launchHereStart(
        {
          ...source,
          resumeCommand: row?.resumeCommand ?? null,
          claudeSessionId: row?.claudeSessionId ?? null,
        },
        providers,
      );
  const rel = launcherRelFor(cwd, project?.path);
  const folder = rel ? cwd : undefined;
  const folderName = rel ? pathBase(rel) : (project?.name ?? "the project");
  const sourceState = hereState(source);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc closes the overlay when no form is shown
    <div
      className="absolute inset-0 z-30 flex justify-center overflow-y-auto bg-bg-primary/90 p-3 backdrop-blur-sm"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !start) onClose();
      }}
    >
      {start ? (
        <PaneLaunchForm
          key={start.provider.id}
          projectId={projectId}
          paneId={paneId}
          provider={start.provider}
          session={start.session}
          accessMode="write"
          folder={folder}
          folderName={folderName}
          // Outside the project a resume starts at the root it says, not where the row last ran
          resumeFolder={folder ?? project?.path}
          replacing={source.id}
          onBack={onClose}
          onSpawned={(id, form) =>
            handOverWhenUp(source.id, sourceState, id, projectId, paneId, takesName(form))
          }
          note="Starts in this pane, connected to Exegol (MCP, hooks, its own name). Once it is at its prompt this terminal closes, and anything still running in it stops."
        />
      ) : (
        <div className="my-auto flex flex-col items-center gap-2 text-[11px] text-text-muted">
          <p>{isPending ? "Loading..." : "No agent CLI is installed."}</p>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3 py-1.5 font-medium text-text-secondary hover:bg-white/5"
          >
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
