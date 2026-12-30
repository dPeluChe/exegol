import { GEN_UI_LIMITS } from "@exegol/shared";
import { cn } from "@exegol/ui";
import { MessageSquarePlus, MessageSquareText } from "lucide-react";

/** The per-item note: a small icon until opened, then an inline box under the row */
export function NoteButton({
  open,
  hasNote,
  onToggle,
  label,
}: {
  open: boolean;
  hasNote: boolean;
  onToggle: () => void;
  label: string;
}) {
  const Icon = hasNote ? MessageSquareText : MessageSquarePlus;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-label={`Note on ${label}`}
      title={hasNote ? "Edit note" : "Add a note"}
      className={cn(
        "flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-white/10",
        hasNote ? "text-accent" : "text-text-muted opacity-60 hover:opacity-100",
      )}
    >
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
}

export function NoteBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <textarea
      // biome-ignore lint/a11y/noAutofocus: opened by the person's own click on the note button
      autoFocus
      value={value}
      maxLength={GEN_UI_LIMITS.note}
      onChange={(e) => onChange(e.target.value)}
      placeholder="A note for the agent"
      rows={2}
      className="mt-2 w-full resize-none rounded-md border border-border bg-bg-primary px-2 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none"
    />
  );
}
