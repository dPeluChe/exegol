import { trpcMutate } from "../lib/trpc-client";
import { closedViews, projectsWithViews } from "../lib/views-close";
import { useWorkspaceStore } from "../stores/workspace";
import { useMountEffect } from "./use-mount-effect";

/** Closing a project's last Views pane stops its pass: hidden capture windows would keep loading
 *  pages nobody looks at. What it captured stays until a new pass, Clear or quit */
export function useStopClosedViews(): void {
  useMountEffect(() => {
    let seen = useWorkspaceStore.getState().projectWorkspaces;
    let had = projectsWithViews(seen);
    return useWorkspaceStore.subscribe((s) => {
      if (s.projectWorkspaces === seen) return;
      seen = s.projectWorkspaces;
      const has = projectsWithViews(seen);
      for (const projectId of closedViews(had, has)) {
        void trpcMutate("views.stop", { projectId }).catch(() => undefined);
      }
      had = has;
    });
  });
}
