import type { GenUiView } from "@exegol/shared";
import { cn } from "@exegol/ui";
import { ExternalLink, X } from "lucide-react";
import type { CSSProperties, KeyboardEvent } from "react";
import { useProject } from "../../hooks/use-trpc";
import { IS_MAC } from "../../lib/keymap";
import { ProjectAvatar } from "../common/ProjectAvatar";

const DRAG = { WebkitAppRegion: "drag" } as CSSProperties;
const NO_DRAG = { WebkitAppRegion: "no-drag" } as CSSProperties;

/** Which project asks, big enough to read at a glance, and a pill per session that asked. The
 *  whole header moves the window; on macOS the traffic lights keep their corner */
export const genUiTabId = (base: string, id: string) => `${base}-tab-${id}`;
export const genUiPanelId = (base: string, id: string) => `${base}-panel-${id}`;

const ARROWS: Record<string, (i: number, n: number) => number> = {
  ArrowRight: (i, n) => (i + 1) % n,
  ArrowLeft: (i, n) => (i - 1 + n) % n,
  Home: () => 0,
  End: (_, n) => n - 1,
};

export function GenUiHeader({
  views,
  active,
  onPick,
  ids,
}: {
  views: GenUiView[];
  active: GenUiView;
  onPick: (id: string) => void;
  ids: string;
}) {
  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = ARROWS[e.key];
    if (!step) return;
    e.preventDefault();
    const next =
      views[
        step(
          views.findIndex((v) => v.id === active.id),
          views.length,
        )
      ];
    if (!next) return;
    onPick(next.id);
    document.getElementById(genUiTabId(ids, next.id))?.focus();
  };
  const { data: project } = useProject(active.projectId);
  const color = project?.color ?? undefined;
  return (
    <header
      className="shrink-0 border-b border-border bg-bg-secondary"
      style={{ ...DRAG, borderTop: `3px solid ${color ?? "var(--color-accent)"}` }}
    >
      <div className={cn("flex h-10 items-center gap-2 pr-2", IS_MAC ? "pl-[76px]" : "pl-3")}>
        {project && <ProjectAvatar project={project} className="h-5 w-5" />}
        <span className="min-w-0 flex-1 truncate text-sm font-semibold text-text-primary">
          {active.projectName}
        </span>
        <button
          type="button"
          style={NO_DRAG}
          onClick={() => window.api.floating.selfClose()}
          className="flex h-6 w-6 items-center justify-center rounded text-text-muted hover:bg-white/10 hover:text-text-primary"
          aria-label="Close"
          title="Close (every question here ends unanswered)"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="flex items-center gap-1.5 px-3 pb-2">
        <span className="shrink-0 text-[11px] text-text-muted">from</span>
        <div
          role="tablist"
          aria-label="Sessions asking"
          onKeyDown={onTabKey}
          className="flex min-w-0 flex-1 gap-1 overflow-x-auto"
          style={NO_DRAG}
        >
          {views.map((v) => (
            <button
              key={v.id}
              type="button"
              role="tab"
              id={genUiTabId(ids, v.id)}
              aria-controls={genUiPanelId(ids, v.id)}
              aria-selected={v.id === active.id}
              tabIndex={v.id === active.id ? 0 : -1}
              onClick={() => onPick(v.id)}
              className={cn(
                "shrink-0 truncate rounded-full px-2.5 py-0.5 text-[11px]",
                v.id === active.id
                  ? "bg-accent/15 text-accent ring-1 ring-accent/40"
                  : "bg-white/5 text-text-secondary hover:bg-white/10",
              )}
            >
              {v.sessionName}
            </button>
          ))}
        </div>
        {views.length > 1 && (
          <span
            className="shrink-0 rounded-full bg-white/10 px-1.5 text-[10px] text-text-secondary"
            title={`${views.length} sessions are asking`}
          >
            {views.length}
          </span>
        )}
        <button
          type="button"
          style={NO_DRAG}
          onClick={() => window.api.genUi.focusSession(active.id)}
          className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-text-muted hover:bg-white/10 hover:text-text-primary"
        >
          <ExternalLink className="h-3 w-3" />
          Show session
        </button>
      </div>
    </header>
  );
}
