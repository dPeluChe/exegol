import type { TurnChanges } from "@exegol/shared";
import { FileDiff, Undo2, X } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { useTurnDiff, useUndoTurn } from "../../hooks/use-trpc-scoring";
import { plural } from "../../lib/plural";
import { ConfirmDialog } from "../common/ConfirmDialog";
import { DiffFileView } from "../workspace/sections/diff/DiffFileView";
import { parseUnifiedDiff } from "../workspace/sections/diff/diff-parser";
import { useExpandedDiffFiles } from "../workspace/sections/diff/use-expanded-diff-files";

const SHOWN_NAMES = 5;

function undoDescription(turn: TurnChanges): string {
  const names = turn.files.slice(0, SHOWN_NAMES).map((f) => f.path);
  const more = turn.files.length - names.length;
  return (
    `Restores ${plural(turn.files.length, "file")} to how they were before turn ${turn.turnIndex}: ` +
    `${names.join(", ")}${more > 0 ? ` and ${more} more` : ""}. ` +
    "A file edited since the turn ended is left as it is. Nothing is committed: a safety " +
    "snapshot in the Oplog keeps the current state, so this can be undone as well."
  );
}

/** A diff dropped under the branch chip: its files folded, each opened on a click */
export function DiffPanel({
  title,
  rawDiff,
  isLoading,
  error,
  empty,
  onClose,
  footer,
}: {
  title: ReactNode;
  rawDiff: string | undefined;
  isLoading: boolean;
  error: unknown;
  empty: string;
  onClose: () => void;
  footer?: ReactNode;
}) {
  const files = useMemo(() => parseUnifiedDiff(rawDiff ?? ""), [rawDiff]);
  const { expandedFiles, toggleFile } = useExpandedDiffFiles(rawDiff, files);

  return (
    <div className="flex max-h-[inherit] flex-col gap-2 p-3">
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-text-primary">
          <FileDiff className="h-3 w-3 shrink-0 text-accent" />
          <span className="min-w-0 truncate">{title}</span>
        </span>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="shrink-0 rounded p-1 text-text-muted hover:bg-white/10"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
        {isLoading ? (
          <p className="text-[11px] text-text-muted">Loading diff...</p>
        ) : error ? (
          <p className="text-[11px] text-error">{(error as Error).message}</p>
        ) : files.length === 0 ? (
          <p className="text-[11px] text-text-muted">{empty}</p>
        ) : (
          files.map((file) => (
            <DiffFileView
              key={file.newPath}
              file={file}
              viewMode="unified"
              collapsed={!expandedFiles.has(file.newPath)}
              onToggle={() => toggleFile(file.newPath)}
              projectId={null}
            />
          ))
        )}
      </div>
      {footer && <div className="flex justify-end">{footer}</div>}
    </div>
  );
}

/** T200.5: what the last turn changed; Undo asks its owner */
export function TurnDiffPanel({
  turn,
  busy,
  onUndo,
  onClose,
}: {
  turn: TurnChanges;
  busy: boolean;
  onUndo: () => void;
  onClose: () => void;
}) {
  const { data, isLoading, error } = useTurnDiff(turn);
  return (
    <DiffPanel
      title={`Turn ${turn.turnIndex}: ${plural(turn.files.length, "file")} changed`}
      rawDiff={data}
      isLoading={isLoading}
      error={error}
      empty="No changes left from this turn"
      onClose={onClose}
      footer={
        <button
          type="button"
          disabled={busy}
          onClick={onUndo}
          className="flex items-center gap-1 rounded border border-border px-3 py-1 text-[11px] text-error hover:bg-error/10 disabled:opacity-50"
          title={busy ? "The agent is working: undo once its turn ends" : undefined}
        >
          <Undo2 className="h-3 w-3" />
          Undo turn
        </button>
      }
    />
  );
}

/** Outside the panel's portal, so its dialog is never under the panel's backdrop */
export function UndoTurnConfirm({
  turn,
  onOpenChange,
}: {
  turn: TurnChanges | null;
  onOpenChange: (open: boolean) => void;
}) {
  const undo = useUndoTurn();
  return (
    <ConfirmDialog
      open={turn !== null}
      onOpenChange={onOpenChange}
      title={`Undo turn ${turn?.turnIndex ?? ""}?`}
      description={turn ? undoDescription(turn) : ""}
      confirmLabel="Undo turn"
      variant="destructive"
      confirmDisabled={undo.isPending}
      onConfirm={() => turn && undo.mutate(turn)}
    />
  );
}
