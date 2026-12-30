export type ProjectsFilter = "all" | "live" | "suspended" | "attention" | "quiet";

export const PROJECTS_FILTERS: { id: ProjectsFilter; label: string }[] = [
  { id: "all", label: "All projects" },
  { id: "live", label: "With live agents" },
  { id: "suspended", label: "With suspended sessions" },
  { id: "attention", label: "Waiting on you" },
  { id: "quiet", label: "No agents" },
];

/** Project ids holding each kind of agent session (plain terminals never count) */
export interface ProjectFacts {
  live: ReadonlySet<string>;
  suspended: ReadonlySet<string>;
  attention: ReadonlySet<string>;
}

export function passesFilter(id: string, filter: ProjectsFilter, facts: ProjectFacts): boolean {
  switch (filter) {
    case "all":
      return true;
    case "live":
      return facts.live.has(id);
    case "suspended":
      return facts.suspended.has(id);
    case "attention":
      return facts.attention.has(id);
    case "quiet":
      return !facts.live.has(id) && !facts.suspended.has(id);
    default:
      return true;
  }
}
