import { pathBase } from "@exegol/shared";
import { useEnabledProviders } from "../../hooks/use-providers";
import { useProject } from "../../hooks/use-trpc";
import { handOver } from "../../lib/ended-session-actions";
import { type HereSource, launchHereStart } from "../../lib/launch-here";
import { launcherRelFor } from "../../lib/launcher";
import { useWorkspaceStore } from "../../stores/workspace";
import { PaneLaunchForm } from "../workspace/PaneLaunchForm";

/** The launcher's form over a live terminal: the agent starts in this pane, in the folder the
 *  terminal is in (the project root when it is outside), and the terminal closes */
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
    <div className="absolute inset-0 z-30 flex justify-center overflow-y-auto bg-bg-primary/90 p-3 backdrop-blur-sm">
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
          onBack={onClose}
          onSpawned={(id) => handOver(source.id, id)}
          note="Starts in this pane, connected to Exegol (MCP, hooks, its own name). This terminal closes, and anything still running in it stops."
        />
      ) : (
        <p className="my-auto text-[11px] text-text-muted">No agent CLI is installed.</p>
      )}
    </div>
  );
}
