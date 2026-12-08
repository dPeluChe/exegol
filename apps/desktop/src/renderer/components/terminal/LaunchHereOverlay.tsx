import { pathBase } from "@exegol/shared";
import { useEnabledProviders } from "../../hooks/use-providers";
import { useProject } from "../../hooks/use-trpc";
import { type HereSource, launchHereStart } from "../../lib/launch-here";
import { handOverWhenUp } from "../../lib/launch-here-handover";
import { launcherRelFor } from "../../lib/launcher";
import { useWorkspaceStore } from "../../stores/workspace";
import { PaneLaunchForm } from "../workspace/PaneLaunchForm";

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
  const start = launchHereStart(source, providers);
  const rel = launcherRelFor(cwd, project?.path);
  const folder = rel ? cwd : undefined;
  const folderName = rel ? pathBase(rel) : (project?.name ?? "the project");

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
          resumeFolder={folder}
          onBack={onClose}
          onSpawned={(id) => handOverWhenUp(source.id, id, projectId, paneId)}
          note="Starts in this pane, connected to Exegol (MCP, hooks, its own name). Once it is up this terminal closes, and anything still running in it stops."
        />
      ) : (
        <div className="my-auto flex flex-col items-center gap-2 text-[11px] text-text-muted">
          <p>No agent CLI is installed, or the list is still loading.</p>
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
