import type { GenUiTable } from "@exegol/shared";
import { cn } from "@exegol/ui";
import { Fragment, useId, useState } from "react";
import { NoteBox, NoteButton } from "./GenUiNote";

/** Rows to compare, picked with a radio (one) or a checkbox (many); a note per row either way */
export function TableBody({
  spec,
  selected,
  notes,
  onToggle,
  onNote,
}: {
  spec: GenUiTable;
  selected: Set<string>;
  notes: Record<string, string>;
  onToggle: (id: string) => void;
  onNote: (id: string, note: string) => void;
}) {
  const [noting, setNoting] = useState<string | null>(null);
  // Each tab stays mounted: radio groups must not span two tables
  const group = useId();
  const select = spec.select ?? "none";
  const span = spec.columns.length + (select === "none" ? 1 : 2);
  return (
    // No overflow here: the window's scroll area is what the sticky header sticks to
    <div className="rounded-lg border border-border">
      <table className="w-full border-collapse text-xs">
        <thead className="sticky top-0 z-10 bg-bg-secondary">
          <tr>
            {select !== "none" && (
              <th className="w-8 border-b border-border px-2 py-1.5">
                <span className="sr-only">Pick</span>
              </th>
            )}
            {spec.columns.map((c) => (
              <th
                key={c.id}
                className={cn(
                  "border-b border-border px-2 py-1.5 font-medium text-text-secondary",
                  c.type === "number" ? "text-right" : "text-left",
                )}
              >
                {c.label}
              </th>
            ))}
            <th className="w-8 border-b border-border">
              <span className="sr-only">Note</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {spec.rows.map((row) => {
            const on = selected.has(row.id);
            const first = spec.columns[0];
            const name =
              first && Object.hasOwn(row.cells, first.id) ? String(row.cells[first.id]) : row.id;
            return (
              <Fragment key={row.id}>
                <tr
                  className={cn(
                    "border-b border-border/60 last:border-b-0",
                    on ? "bg-accent/10" : "hover:bg-white/5",
                  )}
                >
                  {select !== "none" && (
                    <td className="px-2 py-1.5 align-top">
                      <input
                        type={select === "one" ? "radio" : "checkbox"}
                        name={group}
                        checked={on}
                        onChange={() => onToggle(row.id)}
                        aria-label={name}
                        className="h-3.5 w-3.5 accent-accent"
                      />
                    </td>
                  )}
                  {spec.columns.map((c) => {
                    const v = Object.hasOwn(row.cells, c.id) ? row.cells[c.id] : "";
                    return (
                      <td
                        key={c.id}
                        className={cn(
                          "whitespace-pre-wrap break-words px-2 py-1.5 align-top text-text-primary",
                          c.type === "number" && "text-right tabular-nums",
                        )}
                      >
                        {String(v)}
                      </td>
                    );
                  })}
                  <td className="px-1 py-1 align-top">
                    <NoteButton
                      open={noting === row.id}
                      hasNote={!!notes[row.id]?.trim()}
                      onToggle={() => setNoting(noting === row.id ? null : row.id)}
                      label={name}
                    />
                  </td>
                </tr>
                {noting === row.id && (
                  <tr>
                    <td colSpan={span} className="px-2 pb-2">
                      <NoteBox value={notes[row.id] ?? ""} onChange={(v) => onNote(row.id, v)} />
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
