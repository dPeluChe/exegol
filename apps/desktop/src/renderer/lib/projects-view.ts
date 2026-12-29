import type { Project } from "@exegol/shared";
import { type ProjectFacts, type ProjectsFilter, passesFilter } from "./project-filter";

/** "default" keeps the order the projects come in (the sidebar's manual order) */
export type ProjectsSort = "default" | "recent" | "name";

export const PROJECTS_SORTS: { id: ProjectsSort; label: string }[] = [
  { id: "default", label: "Sidebar order" },
  { id: "recent", label: "Last active" },
  { id: "name", label: "Name" },
];

/** Group selector values besides a group id */
export const ANY_GROUP = "any";
export const NO_GROUP = "none";

export interface ProjectsViewQuery {
  /** Already trimmed and lower-cased */
  query: string;
  filter: ProjectsFilter;
  group: string;
  sort: ProjectsSort;
}

export const matchesQuery = (p: Project, q: string) =>
  p.name.toLowerCase().includes(q) || p.path.toLowerCase().includes(q);

const passesGroup = (p: Project, group: string) =>
  group === ANY_GROUP || (group === NO_GROUP ? !p.groupId : p.groupId === group);

/** Search, filter and group narrow the list together; the sort never drops a project */
export function viewProjects(
  projects: readonly Project[],
  { query, filter, group, sort }: ProjectsViewQuery,
  facts: ProjectFacts,
): Project[] {
  const kept = projects.filter(
    (p) =>
      (!query || matchesQuery(p, query)) &&
      passesGroup(p, group) &&
      passesFilter(p.id, filter, facts),
  );
  if (sort === "recent") return kept.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
  if (sort === "name")
    return kept.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  return kept;
}
