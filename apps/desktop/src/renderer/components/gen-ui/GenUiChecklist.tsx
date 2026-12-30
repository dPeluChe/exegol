import type { GenUiChecklist } from "@exegol/shared";
import { cn } from "@exegol/ui";
import { useState } from "react";
import { NoteBox, NoteButton } from "./GenUiNote";

export function ChecklistBody({
  spec,
  checked,
  notes,
  onToggle,
  onNote,
}: {
  spec: GenUiChecklist;
  checked: Set<string>;
  notes: Record<string, string>;
  onToggle: (id: string) => void;
  onNote: (id: string, note: string) => void;
}) {
  const [noting, setNoting] = useState<string | null>(null);
  return (
    <ul className="flex flex-col gap-1.5">
      {spec.items.map((item) => {
        const on = checked.has(item.id);
        return (
          <li
            key={item.id}
            className={cn(
              "rounded-lg border px-3 py-2 transition-colors",
              on
                ? "border-accent/40 bg-accent/10"
                : "border-border bg-bg-secondary hover:border-white/20 hover:bg-white/5",
            )}
          >
            <div className="flex items-start gap-2.5">
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => onToggle(item.id)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-accent"
                />
                <span className="min-w-0 flex-1">
                  <span className="block whitespace-pre-wrap break-words text-[13px] text-text-primary">
                    {item.label}
                  </span>
                  {item.note && (
                    <span className="mt-0.5 block whitespace-pre-wrap break-words text-[11px] text-text-muted">
                      {item.note}
                    </span>
                  )}
                </span>
              </label>
              <NoteButton
                open={noting === item.id}
                hasNote={!!notes[item.id]?.trim()}
                onToggle={() => setNoting(noting === item.id ? null : item.id)}
                label={item.label}
              />
            </div>
            {noting === item.id && (
              <NoteBox value={notes[item.id] ?? ""} onChange={(v) => onNote(item.id, v)} />
            )}
          </li>
        );
      })}
    </ul>
  );
}
