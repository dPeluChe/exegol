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

const TabShownContext = createContext(true);

/** One workspace tab: the inactive ones stay mounted (live terminals) but stop polling */
export function TabShown({ shown, children }: { shown: boolean; children: React.ReactNode }) {
  return <TabShownContext.Provider value={shown}>{children}</TabShownContext.Provider>;
}

const AreaShownContext = createContext(true);

/** The Agents area: kept mounted under the Dashboard and the other sections, polling only in view */
export function AreaShown({ shown, children }: { shown: boolean; children: React.ReactNode }) {
  return <AreaShownContext.Provider value={shown}>{children}</AreaShownContext.Provider>;
}

/** Whether a pane's polls should run: the Agents area, its project and its tab are all shown */
export function usePanePolling(): boolean {
  const { shown } = usePaneProject();
  const tabShown = useContext(TabShownContext);
  const areaShown = useContext(AreaShownContext);
  return shown && tabShown && areaShown;
}

/** The project of the pane this renders in (its ProjectScope), else the active project */
export function usePaneProject(): ProjectScopeValue {
  const scope = useContext(ProjectScopeContext);
  const { projectId, project } = useProjectContext();
  return scope ?? { projectId, project, shown: true };
}
