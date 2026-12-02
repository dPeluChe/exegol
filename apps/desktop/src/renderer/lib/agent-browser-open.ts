import { MOUNTED_PROJECTS_MAX } from "../stores/workspace/helpers";
import type { Pane } from "../stores/workspace/types";

const originOf = (url: string | undefined): string | null => {
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
};

/** A browser pane of a project that is not mounted, already on the site an agent asks for: it
 *  wakes (with its login) instead of a new pane or window. Floating panes live elsewhere */
export function sleepingPaneOn(
  panes: Record<string, Pane>,
  url: string,
  floating: Record<string, unknown>,
): string | null {
  const origin = originOf(url);
  if (!origin) return null;
  const pane = Object.values(panes).find(
    (p) => p.type === "browser" && !floating[p.id] && originOf(p.url) === origin,
  );
  return pane?.id ?? null;
}

/** Mount one more project behind the shown one, which stays first */
export function mountBehind(
  list: string[],
  projectId: string,
  max = MOUNTED_PROJECTS_MAX,
): string[] {
  if (list.includes(projectId) || list.length === 0) return list;
  return [list[0] as string, projectId, ...list.slice(1)].slice(0, max);
}
