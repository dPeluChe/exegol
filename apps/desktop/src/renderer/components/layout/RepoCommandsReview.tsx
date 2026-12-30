import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMountEffect } from "../../hooks/use-mount-effect";
import { trpcInvoke } from "../../lib/trpc-client";
import { useRepoReviewStore } from "../../stores/repo-review";
import { toastError, useToastStore } from "../../stores/toasts";
import { ConfirmDialog } from "../common/ConfirmDialog";

interface Review {
  projectName: string;
  commands: { file: string; key: string; command: string }[];
  digest: string;
  reviewed: boolean;
}

/** T200.1: a repo's hooks and actions run only once the person approved these exact commands */
export function RepoCommandsReview() {
  const folder = useRepoReviewStore((s) => s.folder);
  useMountEffect(() =>
    window.api.onRepoCommandsReview(({ folder: skipped }) => {
      useToastStore.getState().addToast({
        type: "warning",
        title: "A repo's hooks did not run",
        body: "Its Exegol files define commands you have not reviewed",
        action: { label: "Review", run: () => useRepoReviewStore.getState().openReview(skipped) },
        durationMs: 15_000,
      });
    }),
  );
  if (!folder) return null;
  return <ReviewDialog key={folder} folder={folder} />;
}

function ReviewDialog({ folder }: { folder: string }) {
  const close = useRepoReviewStore((s) => s.closeReview);
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: ["repoCommands", folder],
    queryFn: () => trpcInvoke<Review>("repoCommands.review", { folder }),
    staleTime: 0,
  });
  const approve = () => {
    if (!data) return;
    trpcInvoke("repoCommands.approve", { folder, digest: data.digest })
      .then(() => queryClient.invalidateQueries({ queryKey: ["resources", "projectDetect"] }))
      .catch(toastError("Not approved"));
  };
  return (
    <ConfirmDialog
      open
      wide
      onOpenChange={(open) => !open && close()}
      title={data ? `Commands in ${data.projectName}` : "Commands"}
      confirmLabel="Allow these commands"
      cancelLabel="Not now"
      autoFocusCancel
      confirmDisabled={!data || data.commands.length === 0}
      onConfirm={approve}
      description={
        <div className="flex flex-col gap-2">
          <p>
            This repo's Exegol files define commands that run on your machine: hooks run by
            themselves when an agent starts or a worktree is made or removed, actions when you click
            them. Allow them only if you trust what they do. A change to any of them asks again.
          </p>
          <ul className="flex max-h-72 flex-col gap-1.5 overflow-y-auto">
            {data?.commands.map((c) => (
              <li key={`${c.file}\u0000${c.key}`} className="flex flex-col gap-0.5">
                <span className="text-text-muted text-xs">
                  {c.file} · {c.key}
                </span>
                <code className="break-all rounded bg-bg-primary px-2 py-1 font-mono text-xs">
                  {c.command}
                </code>
              </li>
            ))}
          </ul>
        </div>
      }
    />
  );
}
