import { type AgentBrowserPaneState, needsUserReason } from "@exegol/shared";
import { nanoid } from "nanoid";
import { create } from "zustand";
import { mountBehind, sleepingPaneOn } from "../lib/agent-browser-open";
import { findPane, useAgentStore } from "./agents";
import { useAppStore } from "./app";
import { useWorkspaceStore } from "./workspace";
import { collectPaneIds, projectOfPane } from "./workspace/helpers";

interface AgentBrowserStore {
  /** Keyed by paneId: who drives each browser pane (main pushes every change) */
  panes: Record<string, AgentBrowserPaneState>;
}

export const useAgentBrowserStore = create<AgentBrowserStore>()(() => ({ panes: {} }));

export const useAgentBrowserPane = (paneId: string) => useAgentBrowserStore((s) => s.panes[paneId]);

/** An agent asking the user for the browser raises one alert that opens that pane (a wait that
 *  follows a login it stopped at is the same ask); the hand-back or a closed pane clears it */
function syncAttention(prev: AgentBrowserPaneState | undefined, next: AgentBrowserPaneState) {
  const reason = needsUserReason(next);
  const store = useAgentStore.getState();
  const prevReason = prev && prev.agentId === next.agentId ? needsUserReason(prev) : null;
  if (reason && next.agentId && !prevReason) {
    const alias = next.alias ?? "An agent";
    store.addAttentionItem(next.agentId, {
      level: "action_needed",
      reason: `${alias} needs you to ${reason}`,
      paneId: next.paneId,
    });
  } else if (!reason && prev && needsUserReason(prev) && prev.agentId) {
    if (store.attentionItems[prev.agentId]?.paneId === next.paneId) {
      store.dismissAttention(prev.agentId);
    }
  }
}

function apply(state: AgentBrowserPaneState, mainWindow: boolean): void {
  const prev = useAgentBrowserStore.getState().panes[state.paneId];
  useAgentBrowserStore.setState((s) => {
    const { [state.paneId]: _gone, ...rest } = s.panes;
    return { panes: state.closed ? rest : { ...rest, [state.paneId]: state } };
  });
  if (mainWindow) syncAttention(prev, state);
}

/** browser_open with no live pane: a pane of the project already on that site when the project is
 *  not mounted (mounted again behind the shown one), else beside the agent when its project is on
 *  screen, else a floating window */
/** Projects with a browser pane an agent drives or waits on, or the person took */
function busyProjects(): Set<string> {
  const out = new Set<string>();
  for (const s of Object.values(useAgentBrowserStore.getState().panes)) {
    if (s.active || s.userHasControl || s.waitingReason || s.needsUserHost) out.add(s.projectId);
  }
  return out;
}

function openForAgent(req: { projectId: string; agentId: string; url: string; fresh?: boolean }): {
  paneId: string;
  reused: boolean;
} {
  const paneId = nanoid(8);
  const ws = useWorkspaceStore.getState();
  const pw = ws.projectWorkspaces[req.projectId];
  const asleep =
    pw && !req.fresh && !ws.mountedProjects.includes(req.projectId)
      ? sleepingPaneOn(pw.panes, req.url, ws.floatingPanes)
      : null;
  const mounted = asleep ? mountBehind(ws.mountedProjects, req.projectId, busyProjects()) : [];
  if (asleep && mounted.includes(req.projectId)) {
    useWorkspaceStore.setState({ mountedProjects: mounted });
    return { paneId: asleep, reused: true };
  }
  if (useAppStore.getState().activeProjectId === req.projectId && pw) {
    const agentTab = pw.tabs.find((t) =>
      collectPaneIds(t.layout).some((id) => pw.panes[id]?.agentId === req.agentId),
    );
    const tabId = agentTab?.id ?? pw.activeTabId ?? pw.tabs[0]?.id;
    if (tabId) {
      const beside = agentTab
        ? collectPaneIds(agentTab.layout).find((id) => pw.panes[id]?.agentId === req.agentId)
        : null;
      ws.splitPane(tabId, beside ?? null, "horizontal", "browser", { url: req.url, id: paneId });
      return { paneId, reused: false };
    }
  }
  void window.api.floating.open({
    paneId,
    type: "browser",
    title: "Agent browser",
    url: req.url,
    projectId: req.projectId,
    inactive: true,
  });
  return { paneId, reused: false };
}

function closeForAgent(paneId: string): void {
  const ws = useWorkspaceStore.getState();
  const pid = projectOfPane(ws, paneId);
  const found = pid ? findPane(pid, paneId) : null;
  if (found) ws.removePane(found.tabId, paneId);
  else void window.api.floating.close(paneId);
}

let stop: (() => void) | null = null;

/** Once per window. The main window also raises alerts and opens panes for browser_open */
export function startAgentBrowserPush(mainWindow: boolean): () => void {
  if (stop) return stop;
  const offState = window.api.browser.onAgentState((s) => apply(s, mainWindow));
  const offOpen = mainWindow
    ? window.api.browser.onOpenRequest((req) => {
        try {
          void window.api.browser.openResult({ requestId: req.requestId, ...openForAgent(req) });
        } catch (err) {
          void window.api.browser.openResult({ requestId: req.requestId, error: String(err) });
        }
      })
    : () => {};
  const offClose = mainWindow ? window.api.browser.onCloseRequest(closeForAgent) : () => {};
  window.api.browser
    .agentStates()
    .then((list) => {
      for (const s of list) apply(s, false);
    })
    .catch(() => {});
  stop = () => {
    offState();
    offOpen();
    offClose();
    stop = null;
  };
  return stop;
}
