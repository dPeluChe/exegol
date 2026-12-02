type Workspaces = Record<string, { panes: Record<string, { type: string }> }>;

/** Projects that have a Views pane */
export function projectsWithViews(workspaces: Workspaces): Set<string> {
  const out = new Set<string>();
  for (const [pid, pw] of Object.entries(workspaces)) {
    if (Object.values(pw.panes).some((p) => p.type === "views")) out.add(pid);
  }
  return out;
}

/** Projects whose last Views pane just closed: their pass stops. A pane moved to another tab or a
 *  project switched away keeps its pane in the store, so neither counts */
export function closedViews(before: ReadonlySet<string>, after: ReadonlySet<string>): string[] {
  return [...before].filter((pid) => !after.has(pid));
}
