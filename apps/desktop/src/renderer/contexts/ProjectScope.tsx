import type { Project } from "@exegol/shared";
import { createContext, useContext, useMemo } from "react";
import { useProject } from "../hooks/use-trpc";
import { useProjectContext } from "./ProjectContext";

interface ProjectScopeValue {
  projectId: string | null;
  project: Project | null;
  /** The layer is the active project's: hidden kept layers stop polling */
  shown: boolean;
}

const ProjectScopeContext = createContext<ProjectScopeValue | null>(null);

/** One project's Agents layer: its panes read this project, not the active one */
export function ProjectScope({
  projectId,
  shown,
  children,
}: {
  projectId: string;
  shown: boolean;
  children: React.ReactNode;
}) {
  const { data: project } = useProject(projectId);
  const value = useMemo(
    () => ({ projectId, project: project ?? null, shown }),
    [projectId, project, shown],
  );
  return <ProjectScopeContext.Provider value={value}>{children}</ProjectScopeContext.Provider>;
}

const ShownContext = createContext(true);

/** A layer kept mounted while out of view (an inactive tab, the Agents area under the Dashboard or
 *  another section): shown only when every enclosing layer is, so polls stop in any hidden one */
export function Shown({ shown, children }: { shown: boolean; children: React.ReactNode }) {
  const parent = useContext(ShownContext);
  return <ShownContext.Provider value={parent && shown}>{children}</ShownContext.Provider>;
}

/** Whether a pane's polls should run: its project and every layer around it are shown */
export function usePanePolling(): boolean {
  const { shown } = usePaneProject();
  const layersShown = useContext(ShownContext);
  return shown && layersShown;
}

/** The project of the pane this renders in (its ProjectScope), else the active project */
export function usePaneProject(): ProjectScopeValue {
  const scope = useContext(ProjectScopeContext);
  const { projectId, project } = useProjectContext();
  return scope ?? { projectId, project, shown: true };
}
