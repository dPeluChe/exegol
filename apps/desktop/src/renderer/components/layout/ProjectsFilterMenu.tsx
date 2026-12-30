import { cn } from "@exegol/ui";
import { Check, ListFilter } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { useDismiss } from "../../hooks/use-dismiss";
import { PROJECTS_FILTERS, type ProjectsFilter } from "../../lib/project-filter";
import { useAppStore } from "../../stores/app";

interface ProjectsFilterMenuProps {
  buttonClass: string;
  /** Own filter (the Projects view); without it the menu drives the sidebar's */
  value?: ProjectsFilter;
  onChange?: (filter: ProjectsFilter) => void;
}

export function ProjectsFilterMenu({ buttonClass, value, onChange }: ProjectsFilterMenuProps) {
  const sidebarFilter = useAppStore((s) => s.projectsFilter);
  const setSidebarFilter = useAppStore((s) => s.setProjectsFilter);
  const filter = value ?? sidebarFilter;
  const setFilter = onChange ?? setSidebarFilter;
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(ref, open, close);
  const current = PROJECTS_FILTERS.find((f) => f.id === filter) ?? PROJECTS_FILTERS[0];
  const filtered = filter !== "all";

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Filter: ${current?.label}`}
        title={`Filter: ${current?.label}`}
        className={cn(buttonClass, filtered && "bg-accent/15 text-accent hover:text-accent")}
      >
        <ListFilter className="h-3 w-3" />
        {filtered && <span className="max-w-24 truncate">{current?.label}</span>}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-1 min-w-[180px] rounded-lg border py-1 shadow-2xl"
          style={{ background: "var(--bg-secondary)", borderColor: "var(--border)" }}
        >
          {PROJECTS_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="menuitemradio"
              aria-checked={f.id === filter}
              onClick={() => {
                setFilter(f.id);
                setOpen(false);
              }}
              className="flex w-full items-center gap-2.5 rounded px-2.5 py-1.5 text-left text-[11px] text-text-secondary transition-colors hover:bg-white/10"
            >
              <Check className={cn("h-3 w-3", f.id !== filter && "invisible")} />
              {f.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
