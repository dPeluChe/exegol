import { LIVE_STATUSES, type Project } from "@exegol/shared";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronsDownUp, FolderPlus } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { type SuspendedSession, useSuspendedSessions } from "../../hooks/use-suspended-sessions";
import {
  useCreateProjectGroup,
  useProjectGroups,
  useProjects,
  useSetProjectGroup,
} from "../../hooks/use-trpc";
import { needsYou } from "../../lib/agent-groups";
import { shortcutLabel, useProjectShortcuts } from "../../lib/live-tabs";
import { passesFilter } from "../../lib/project-filter";
import { autoOrderProjects } from "../../lib/project-order";
import { trpcMutate } from "../../lib/trpc-client";
import type { AgentState } from "../../stores/agents";
import { isLiveAgent, useAgentStore } from "../../stores/agents";
import { useAppStore } from "../../stores/app";
import type { ShortcutDigit } from "../../stores/shortcuts";
import { useWatchStore } from "../../stores/watch";
import { GROUP_COLORS } from "./GroupIconColorPicker";
import { ProjectGroupHeader } from "./ProjectGroupHeader";
import { ProjectItem } from "./ProjectItem";

const NONE: SuspendedSession[] = [];

/** Reorder a subset of `all` in-place at their original slots. */
function reorderWithinSection(
  all: Project[],
  sectionIds: Set<string>,
  newOrder: Project[],
): Project[] {
  let i = 0;
  return all.map((p) => (sectionIds.has(p.id) ? (newOrder[i++] as Project) : p));
}

interface ProjectListSectionProps {
  list: Project[];
  allProjects: Project[];
  activeProjectId: string | null;
  expandedIds: Set<string>;
  agentsById: Record<string, AgentState>;
  /** Cmd+n that shows the project as it was left (lib/live-tabs) */
  shortcuts: Map<string, ShortcutDigit>;
  draggedProjectIdRef: React.MutableRefObject<string | null>;
  /** Manual order: a drop within the list moves the project there (auto keeps its own order) */
  sortable: boolean;
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
  onRename: (id: string, name: string) => void;
}

/** A flat, reorderable list of projects — either "ungrouped" or one group's members. */
function ProjectListSection({
  list,
  allProjects,
  activeProjectId,
  expandedIds,
  agentsById,
  shortcuts,
  draggedProjectIdRef,
  sortable,
  onSelect,
  onToggle,
  onRename,
}: ProjectListSectionProps) {
  const queryClient = useQueryClient();
  // The dashboard spans every project: none is "selected" while it shows
  const onDashboard = useAppStore((s) => s.activeView === "dashboard");
  const suspendedByProject = useSuspendedSessions();
  const dragIndexRef = useRef<number | null>(null);
  const ids = new Set(list.map((p) => p.id));

  const handleDragStart = (index: number) => {
    dragIndexRef.current = index;
    draggedProjectIdRef.current = list[index]?.id ?? null;
  };
  const handleDragOver = (e: React.DragEvent) => e.preventDefault();
  const handleDrop = async (targetIndex: number) => {
    const fromIndex = dragIndexRef.current;
    dragIndexRef.current = null;
    // Always clear the shared ref: a within-section reorder that leaves it set
    // would make a later unrelated drop on a group header silently move this
    // project into that group.
    draggedProjectIdRef.current = null;
    if (!sortable || fromIndex === null || fromIndex === targetIndex) return;

    const reordered = [...list];
    const [moved] = reordered.splice(fromIndex, 1);
    if (!moved) return;
    reordered.splice(targetIndex, 0, moved);

    const merged = reorderWithinSection(allProjects, ids, reordered);
    await trpcMutate("projects.reorder", { orderedIds: merged.map((p) => p.id) });
    queryClient.invalidateQueries({ queryKey: ["projects"] });
  };

  return (
    <div className="space-y-0.5">
      {list.map((project, index) => (
        <ProjectItem
          key={project.id}
          project={project}
          isSelected={!onDashboard && project.id === activeProjectId}
          isExpanded={expandedIds.has(project.id)}
          onSelect={() => onSelect(project.id)}
          onToggle={() => onToggle(project.id)}
          onRename={onRename}
          agents={Object.values(agentsById).filter(
            // Live agents only — finished/failed ones live in Recent Sessions,
            // not the project tree (verify 2026-08-11: 4 shown, 2 real).
            (a) => a.projectId === project.id && LIVE_STATUSES.has(a.status),
          )}
          suspended={suspendedByProject.get(project.id) ?? NONE}
          shortcut={shortcutLabel(shortcuts.get(project.id)) ?? undefined}
          index={index}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
        />
      ))}
    </div>
  );
}

/** Projects with something live: a running (non-shell) session or one pinned on the Dashboard */
function useActiveProjects(agents: Record<string, AgentState>): Set<string> {
  const watched = useWatchStore((s) => s.watched);
  return useMemo(() => {
    const active = new Set<string>();
    for (const a of Object.values(agents)) {
      if (isLiveAgent(a)) active.add(a.projectId);
    }
    for (const id of watched) {
      const a = agents[id];
      if (a) active.add(a.projectId);
    }
    return active;
  }, [agents, watched]);
}

export function ProjectsSection() {
  const { data: stored } = useProjects();
  const { data: groups } = useProjectGroups();
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  const setActiveProject = useAppStore((s) => s.setActiveProject);
  const agents = useAgentStore((s) => s.agents);
  const shortcuts = useProjectShortcuts();
  const active = useActiveProjects(agents);
  const auto = useAppStore((s) => s.projectsOrder === "auto");
  const ordered = useMemo(
    () => (stored && auto ? autoOrderProjects(stored, shortcuts, active) : stored),
    [stored, auto, shortcuts, active],
  );
  const filter = useAppStore((s) => s.projectsFilter);
  const suspendedByProject = useSuspendedSessions();
  const attentionItems = useAgentStore((s) => s.attentionItems);
  const projects = useMemo(() => {
    if (!ordered || filter === "all") return ordered;
    const live = new Set<string>();
    const suspended = new Set<string>();
    for (const [projectId, rows] of suspendedByProject) {
      // A row just resumed is live in the store before the query rereads
      const status = (id: string) => agents[id]?.status ?? "stopped";
      if (rows.some((r) => !LIVE_STATUSES.has(status(r.id)))) suspended.add(projectId);
    }
    for (const a of Object.values(agents)) {
      // Agents only: a plain terminal pane is not a live session here
      if (a.cliType === "shell" || !LIVE_STATUSES.has(a.status)) continue;
      if (a.suspended) suspended.add(a.projectId);
      else live.add(a.projectId);
    }
    const attention = new Set<string>();
    for (const item of Object.values(attentionItems)) {
      const agent = agents[item.agentId];
      if (agent && needsYou(agent, item)) attention.add(item.projectId);
    }
    return ordered.filter((p) => passesFilter(p.id, filter, { live, suspended, attention }));
  }, [ordered, filter, agents, attentionItems, suspendedByProject]);
  const queryClient = useQueryClient();
  const setProjectGroup = useSetProjectGroup();
  const createGroup = useCreateProjectGroup();

  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [dropTargetGroupId, setDropTargetGroupId] = useState<string | null>(null);
  /** Shared across sections so a group header can accept a drop from any list. */
  const draggedProjectIdRef = useRef<string | null>(null);

  const toggleProject = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleRename = useCallback(
    async (id: string, name: string) => {
      await trpcMutate("projects.rename", { id, name });
      queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
    [queryClient],
  );

  const handleAddGroup = () => {
    createGroup.mutate({
      name: "New Group",
      color: GROUP_COLORS[0] ?? "#3B82F6",
      icon: "Folder",
      background: null,
    });
  };

  if (!projects || projects.length === 0) {
    return (
      <p className="py-2 text-center text-xs text-text-muted">
        {ordered?.length ? "No projects match the filter" : "No projects yet"}
      </p>
    );
  }

  // Zero visual change for users who never created a group.
  const hasGroups = (groups?.length ?? 0) > 0;

  const collapseAllButton = expandedIds.size > 0 && (
    <button
      type="button"
      onClick={() => setExpandedIds(new Set())}
      className="flex items-center gap-1 px-2 py-0.5 text-[9px] text-text-muted hover:text-text-secondary"
      title="Collapse all"
    >
      <ChevronsDownUp className="h-2.5 w-2.5" />
      <span>Collapse all</span>
    </button>
  );

  if (!hasGroups) {
    return (
      <div className="space-y-0.5">
        {collapseAllButton}
        <ProjectListSection
          list={projects}
          allProjects={ordered ?? []}
          activeProjectId={activeProjectId}
          expandedIds={expandedIds}
          agentsById={agents}
          shortcuts={shortcuts}
          draggedProjectIdRef={draggedProjectIdRef}
          sortable={!auto}
          onSelect={setActiveProject}
          onToggle={toggleProject}
          onRename={handleRename}
        />
      </div>
    );
  }

  const grouped = new Map<string, Project[]>();
  for (const p of projects) {
    if (!p.groupId) continue;
    const list = grouped.get(p.groupId) ?? [];
    list.push(p);
    grouped.set(p.groupId, list);
  }
  const ungrouped = projects.filter((p) => !p.groupId);

  const dropOnGroup = (groupId: string | null) => {
    const draggedId = draggedProjectIdRef.current;
    draggedProjectIdRef.current = null;
    setDropTargetGroupId(null);
    if (!draggedId) return;
    setProjectGroup.mutate({ id: draggedId, groupId });
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        {collapseAllButton}
        <button
          type="button"
          onClick={handleAddGroup}
          className="ml-auto flex items-center gap-1 px-2 py-0.5 text-[9px] text-text-muted hover:text-text-secondary"
          title="New group"
        >
          <FolderPlus className="h-2.5 w-2.5" />
          <span>New group</span>
        </button>
      </div>

      {(groups ?? [])
        .filter((group) => filter === "all" || grouped.has(group.id))
        .map((group) => (
          <div key={group.id}>
            <ProjectGroupHeader
              group={group}
              projectCount={grouped.get(group.id)?.length ?? 0}
              isDropTarget={dropTargetGroupId === group.id}
              onDragOver={(e) => e.preventDefault()}
              onDragEnter={() => setDropTargetGroupId(group.id)}
              onDragLeave={() => setDropTargetGroupId(null)}
              onDrop={() => dropOnGroup(group.id)}
            />
            {!group.collapsed && (
              <div className="ml-3">
                <ProjectListSection
                  list={grouped.get(group.id) ?? []}
                  allProjects={ordered ?? []}
                  activeProjectId={activeProjectId}
                  expandedIds={expandedIds}
                  agentsById={agents}
                  shortcuts={shortcuts}
                  draggedProjectIdRef={draggedProjectIdRef}
                  sortable={!auto}
                  onSelect={setActiveProject}
                  onToggle={toggleProject}
                  onRename={handleRename}
                />
              </div>
            )}
          </div>
        ))}

      <div>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: drop target to ungroup a project */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDragEnter={() => setDropTargetGroupId("__ungrouped__")}
          onDragLeave={() => setDropTargetGroupId(null)}
          onDrop={() => dropOnGroup(null)}
          className="mb-0.5 rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-text-muted"
          style={
            dropTargetGroupId === "__ungrouped__"
              ? { backgroundColor: "rgba(255,255,255,0.05)" }
              : undefined
          }
        >
          Ungrouped
        </div>
        <ProjectListSection
          list={ungrouped}
          allProjects={ordered ?? []}
          activeProjectId={activeProjectId}
          expandedIds={expandedIds}
          agentsById={agents}
          shortcuts={shortcuts}
          draggedProjectIdRef={draggedProjectIdRef}
          sortable={!auto}
          onSelect={setActiveProject}
          onToggle={toggleProject}
          onRename={handleRename}
        />
      </div>
    </div>
  );
}
