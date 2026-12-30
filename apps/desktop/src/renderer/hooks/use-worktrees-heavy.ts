import { formatBytes } from "../components/workspace/sections/resource-format";
import { useToastStore } from "../stores/toasts";
import { useMountEffect } from "./use-mount-effect";

/** The daily check found closed sessions' worktrees over the warning size: one toast to review */
export function useWorktreesHeavy(): void {
  useMountEffect(() =>
    window.api.onWorktreesHeavy(({ bytes, count }) => {
      useToastStore.getState().addToast({
        type: "warning",
        title: `Worktrees of closed sessions take ${formatBytes(bytes)}`,
        body: `${count} worktree(s). Settings > Storage > Worktrees lists the ones safe to remove.`,
        action: { label: "Review", run: () => void window.api.settings.open("storage") },
      });
    }),
  );
}
