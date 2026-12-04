import { WORKTREE_WARN_GB, type WorktreeCleanupRow } from "@exegol/shared";
import { Loader2, Sparkles } from "lucide-react";
import { useState } from "react";
import { useSettings, useUpdateSettings } from "../../hooks/use-trpc";
import { useCleanWorktrees, useWorktreeCleanup } from "../../hooks/use-trpc-models";
import { useToastStore } from "../../stores/toasts";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { formatBytes } from "../workspace/sections/resource-format";
import { SMALL_BUTTON } from "./settings-ui";

function sizeOf(rows: WorktreeCleanupRow[]): string {
  const bytes = rows.reduce((sum, r) => sum + (r.bytes ?? 0), 0);
  return rows.some((r) => r.bytes === null)
    ? `${formatBytes(bytes)} and some not measured`
    : formatBytes(bytes);
}

function RowLine({ row }: { row: WorktreeCleanupRow }) {
  return (
    <li className="flex items-center gap-2 text-[11px]">
      <span className="shrink-0 text-text-muted">{row.projectName}</span>
      <code className="min-w-0 flex-1 truncate text-text-primary">{row.branchName}</code>
      <span className="shrink-0 tabular-nums text-text-secondary">
        {row.bytes === null ? "?" : formatBytes(row.bytes)}
      </span>
    </li>
  );
}

/** Closed sessions' worktrees: the warning size and a cleanup that lists what goes first */
export function WorktreeCleanup() {
  const [open, setOpen] = useState(false);
  const preview = useWorktreeCleanup(open);
  const clean = useCleanWorktrees();
  const { data: warnGb } = useSettings((s) => s.worktreeWarnGb);
  const updateSettings = useUpdateSettings();
  // A refetch on each open: an older list is never shown or confirmed
  const checking = preview.isFetching;
  const rows = checking ? [] : (preview.data ?? []);
  const safe = rows.filter((r) => r.removable);
  const kept = rows.filter((r) => !r.removable);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <p className="flex-1 text-[11px] text-text-muted">
        Worktrees of closed sessions. Safe ones are clean, hold only build output besides their
        code, and have every commit on a remote; their branches stay.
      </p>
      <label className="flex items-center gap-1 text-[11px] text-text-muted">
        Warn above
        <select
          value={warnGb ?? 5}
          onChange={(e) => updateSettings.mutate({ worktreeWarnGb: Number(e.target.value) })}
          className="rounded border border-border bg-bg-primary px-1 py-0.5 text-[11px] text-text-primary"
        >
          {WORKTREE_WARN_GB.map((gb) => (
            <option key={gb} value={gb}>
              {gb === 0 ? "Off" : `${gb} GB`}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className={SMALL_BUTTON}
        disabled={clean.isPending}
        onClick={() => setOpen(true)}
      >
        {clean.isPending ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <Sparkles className="h-3 w-3" />
        )}
        Clean the safe ones
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        wide
        title="Clean closed sessions' worktrees"
        confirmLabel={safe.length > 0 ? `Remove ${safe.length}` : "Nothing to remove"}
        confirmDisabled={checking || safe.length === 0}
        variant="destructive"
        description={
          checking ? (
            <span className="flex items-center gap-1.5">
              <Loader2 className="h-3 w-3 animate-spin" /> Checking each worktree...
            </span>
          ) : (
            <div className="space-y-2">
              <p>
                {safe.length > 0
                  ? `These go (${sizeOf(safe)}), each checked again first:`
                  : "None is safe to remove."}
              </p>
              {safe.length > 0 && (
                <ul className="max-h-40 space-y-0.5 overflow-y-auto">
                  {safe.map((r) => (
                    <RowLine key={r.id} row={r} />
                  ))}
                </ul>
              )}
              {kept.length > 0 && (
                <p className="text-text-muted">
                  {kept.length} stay: {[...new Set(kept.map((r) => r.reason))].join(", ")}.
                </p>
              )}
            </div>
          )
        }
        onConfirm={() =>
          clean.mutate(
            safe.map((r) => r.id),
            {
              onSuccess: ({ removed, kept: left }) =>
                useToastStore.getState().addToast({
                  type: "success",
                  title: `Removed ${removed} worktree(s)`,
                  body: left > 0 ? `${left} changed since the check and stayed` : undefined,
                }),
            },
          )
        }
      />
    </div>
  );
}
