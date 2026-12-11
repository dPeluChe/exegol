import { cn } from "@exegol/ui";
import { Plus, Terminal } from "lucide-react";
import { type DragEvent, useCallback, useRef, useState } from "react";
import { useProjectContext } from "../../contexts/ProjectContext";
import { closeWithConfirm } from "../../lib/close-target";
import { movePane } from "../../lib/move-pane";
import { focusNewPane } from "../../lib/pane-focus";
import { addTabAndFocus } from "../../lib/split-terminal";
import { trpcMutate } from "../../lib/trpc-client";
import { useAgentBrowserStore } from "../../stores/agent-browser";
import { useAgentStore } from "../../stores/agents";
import { useTerminalStore } from "../../stores/terminals";
import { useToastStore } from "../../stores/toasts";
import {
  collectPaneIds,
  findFirstPaneId,
  getFocusedOrFirstPaneId,
  getProjectState,
  selectActiveTabId,
  selectPanes,
  selectTabs,
  useWorkspaceStore,
} from "../../stores/workspace";
import { tabCloseTarget } from "../../stores/workspace/helpers";
import { GitHubMenu } from "./GitHubMenu";
import { InboxMenu } from "./InboxMenu";
import { LayoutPresets } from "./LayoutPresets";
import { PANE_ALONE_DRAG_TYPE, PANE_DRAG_TYPE, readPaneDrag } from "./PaneDragHandle";
import { QuickLaunchBar } from "./QuickLaunchBar";
import { getTabMeta, tabDotClass, tabNameTaken, tabSignal } from "./tab-bar-helpers";
import { WorkspaceTabItem } from "./WorkspaceTabItem";

// ─── Component ──────────────────────────────────────────────────────────────

export function WorkspaceTabBar() {
  const tabs = useWorkspaceStore(selectTabs);
  const activeTabId = useWorkspaceStore(selectActiveTabId);
  const addTab = useWorkspaceStore((s) => s.addTab);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const renameTab = useWorkspaceStore((s) => s.renameTab);
  const reorderTab = useWorkspaceStore((s) => s.reorderTab);
  const updatePane = useWorkspaceStore((s) => s.updatePane);
  const addAgent = useAgentStore((s) => s.addAgent);
  const createTerminal = useTerminalStore((s) => s.createTerminal);
  const panes = useWorkspaceStore(selectPanes);
  const agents = useAgentStore((s) => s.agents);
  const attentionItems = useAgentStore((s) => s.attentionItems);
  const browserPanes = useAgentBrowserStore((s) => s.panes);
  const browsingPanes = new Set(
    Object.values(browserPanes)
      .filter((p) => p.active)
      .map((p) => p.paneId),
  );
  const { projectId } = useProjectContext();

  /** Close a tab, after asking when that ends a session, a terminal or unsaved edits */
  const handleCloseTab = useCallback(
    (tabId: string) => closeWithConfirm(tabCloseTarget(getProjectState(), tabId)),
    [],
  );

  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOverTabId, setDragOverTabId] = useState<string | null>(null);
  const [paneDragOverBar, setPaneDragOverBar] = useState(false);
  const draggedTabIdRef = useRef<string | null>(null);

  const handleTabDragStart = useCallback((e: DragEvent, tabId: string) => {
    draggedTabIdRef.current = tabId;
    e.dataTransfer.setData("application/exegol-tab", tabId);
    e.dataTransfer.effectAllowed = "move";
  }, []);

  // A tab takes a dragged tab (reorder) or a dragged pane (move into it)
  const handleTabDragOver = useCallback((e: DragEvent, tabId: string) => {
    const { types } = e.dataTransfer;
    if (!types.includes("application/exegol-tab") && !types.includes(PANE_DRAG_TYPE)) return;
    e.preventDefault();
    e.stopPropagation(); // Keep drag inside tab bar — don't trigger pane merge indicators
    e.dataTransfer.dropEffect = "move";
    setDragOverTabId(tabId);
    setPaneDragOverBar(false);
  }, []);

  const handleTabDragLeave = useCallback(() => {
    setDragOverTabId(null);
  }, []);

  const handleTabDrop = useCallback(
    (e: DragEvent, targetTabId: string) => {
      e.preventDefault();
      e.stopPropagation(); // Prevent bubbling to WorkspacePane merge handler
      setDragOverTabId(null);
      setPaneDragOverBar(false);
      const pane = readPaneDrag(e);
      if (pane) {
        if (pane.tabId !== targetTabId) movePane(pane.paneId, targetTabId);
        return;
      }
      const sourceTabId = e.dataTransfer.getData("application/exegol-tab");
      if (!sourceTabId || sourceTabId === targetTabId) return;
      const fromIndex = tabs.findIndex((t) => t.id === sourceTabId);
      const toIndex = tabs.findIndex((t) => t.id === targetTabId);
      if (fromIndex !== -1 && toIndex !== -1) {
        reorderTab(fromIndex, toIndex);
      }
    },
    [tabs, reorderTab],
  );

  const handleTabDragEnd = useCallback(() => {
    draggedTabIdRef.current = null;
    setDragOverTabId(null);
  }, []);

  // Pane drag → tab bar: extract pane to new tab
  const handleBarDragOver = useCallback((e: DragEvent) => {
    const { types } = e.dataTransfer;
    if (!types.includes(PANE_DRAG_TYPE) || types.includes(PANE_ALONE_DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setPaneDragOverBar(true);
  }, []);

  const handleBarDragLeave = useCallback((e: DragEvent) => {
    if ((e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) return;
    setPaneDragOverBar(false);
  }, []);

  const handleBarDrop = useCallback((e: DragEvent) => {
    setPaneDragOverBar(false);
    const pane = readPaneDrag(e);
    if (!pane) return;
    e.preventDefault();
    e.stopPropagation();
    movePane(pane.paneId, "new");
  }, []);

  const handleNewTerminal = useCallback(async () => {
    if (!projectId) return;
    try {
      // T95: Reuse focused empty pane, otherwise create a new tab
      const freshPw = getProjectState();
      const activeTab = freshPw.tabs.find((t) => t.id === freshPw.activeTabId);
      const focusedId = activeTab ? getFocusedOrFirstPaneId(activeTab) : null;
      const focusedPane = focusedId ? freshPw.panes[focusedId] : null;

      let targetPaneId: string | null = null;

      if (focusedPane?.type === "empty" && focusedId) {
        targetPaneId = focusedId;
      } else {
        const newTabId = addTab("Terminal");
        const tab = getProjectState().tabs.find((t) => t.id === newTabId);
        targetPaneId = tab ? findFirstPaneId(tab.layout) : null;
      }

      // Spawn a shell agent
      // biome-ignore lint/suspicious/noExplicitAny: tRPC dynamic shape
      const agent = await trpcMutate<any>("agents.spawn", {
        projectId,
        cliType: "shell",
        taskDescription: "Terminal",
      });
      addAgent({
        id: agent.id,
        projectId,
        cliType: agent.cliType,
        status: agent.status,
        currentStep: agent.currentStep,
        taskDescription: agent.taskDescription,
        branchName: agent.branchName ?? null,
        alias: agent.alias ?? null,
        tokenUsage: { input: 0, output: 0, cost: 0 },
        startedAt: agent.startedAt,
        accessMode: agent.accessMode ?? null,
        claudeSessionId: null,
        activityLevel: "busy",
      });
      createTerminal(agent.id);

      // Convert the target pane to terminal
      if (targetPaneId) {
        updatePane(targetPaneId, { type: "terminal", agentId: agent.id });
        focusNewPane(targetPaneId);
      }
    } catch {
      // Spawn failed — tab stays with empty pane
    }
  }, [projectId, addTab, addAgent, createTerminal, updatePane]);

  const startEditing = useCallback((tabId: string, currentLabel: string) => {
    setEditingTabId(tabId);
    setEditValue(currentLabel);
    setTimeout(() => inputRef.current?.select(), 0);
  }, []);

  // Agents read at call time: a status push must not hand every memo(WorkspaceTabItem) a new one
  const finishEditing = useCallback(() => {
    const tab = tabs.find((t) => t.id === editingTabId);
    if (tab && editValue.trim() && editValue.trim() !== tab.label) {
      if (tabNameTaken(editValue, tab.layout, panes, useAgentStore.getState().agents)) {
        useToastStore.getState().addToast({
          type: "warning",
          title: "A session in this tab has that name",
          body: "Pick another name for the tab.",
        });
      } else renameTab(tab.id, editValue.trim());
    }
    setEditingTabId(null);
  }, [editingTabId, editValue, renameTab, tabs, panes]);

  return (
    <div className="flex h-full min-w-0 flex-1 items-center">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: drop target for pane extraction */}
      <div
        className={cn(
          "flex h-full min-w-0 items-center gap-0.5 overflow-x-auto px-1 transition-colors",
          paneDragOverBar && "bg-accent/10 ring-1 ring-inset ring-accent/40",
        )}
        onDragOver={handleBarDragOver}
        onDragLeave={handleBarDragLeave}
        onDrop={handleBarDrop}
      >
        {tabs.map((tab) => {
          const { displayName, Icon, agentCliType, sessions } = getTabMeta(
            tab.label,
            tab.layout,
            panes,
            agents,
          );
          const paneIds = collectPaneIds(tab.layout);
          const signal = tabSignal(paneIds, panes, agents, attentionItems);

          return (
            <WorkspaceTabItem
              key={tab.id}
              tab={tab}
              isActive={tab.id === activeTabId}
              isEditing={editingTabId === tab.id}
              displayName={displayName}
              TabIcon={Icon}
              agentCliType={agentCliType}
              sessionsTitle={sessions?.join(", ") ?? null}
              paneCount={paneIds.length}
              needsYou={signal.needsYou}
              dotClass={tabDotClass(signal)}
              agentBrowsing={paneIds.some((id) => browsingPanes.has(id))}
              dragOverTabId={dragOverTabId}
              editValue={editValue}
              setEditValue={setEditValue}
              setEditingTabId={setEditingTabId}
              inputRef={inputRef}
              finishEditing={finishEditing}
              startEditing={startEditing}
              setActiveTab={setActiveTab}
              handleCloseTab={handleCloseTab}
              handleTabDragStart={handleTabDragStart}
              handleTabDragOver={handleTabDragOver}
              handleTabDragLeave={handleTabDragLeave}
              handleTabDrop={handleTabDrop}
              handleTabDragEnd={handleTabDragEnd}
            />
          );
        })}

        <button
          type="button"
          onClick={() => addTabAndFocus()}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-text-muted transition-colors hover:bg-white/5"
          title="New tab"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={handleNewTerminal}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-text-muted transition-colors hover:bg-white/5 hover:text-accent"
          title="New terminal"
        >
          <Terminal className="h-3.5 w-3.5" />
        </button>
      </div>
      {/* Outside the overflow container so its dropdown escapes clipping */}
      <div className="flex h-full shrink-0 items-center border-l border-border/40 px-1">
        <LayoutPresets tabId={activeTabId} />
        <InboxMenu key={`inbox-${projectId}`} />
        <GitHubMenu key={projectId} />
      </div>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the free bar space still takes a pane drop */}
      <div
        className={cn("h-full min-w-0 flex-1", paneDragOverBar && "bg-accent/10")}
        onDragOver={handleBarDragOver}
        onDragLeave={handleBarDragLeave}
        onDrop={handleBarDrop}
      />
      <QuickLaunchBar />
    </div>
  );
}
