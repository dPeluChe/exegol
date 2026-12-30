import { jumpToAgent, useAgentStore } from "../stores/agents";
import { useMountEffect } from "./use-mount-effect";

const GEN_UI_PANE = "genui-";

/** T240: a session waiting on its UI window needs the person; the window's button shows it.
 *  Its item never replaces another question or request of that session (approval, browser) */
export function useGenUiSignals(): void {
  useMountEffect(() => {
    // Items persist; a UI that ended while this window was gone must not keep one
    void window.api.genUi.waiting().then((waiting) => {
      const open = new Set(waiting);
      const store = useAgentStore.getState();
      for (const item of Object.values(store.attentionItems)) {
        if (item.paneId?.startsWith(GEN_UI_PANE) && !open.has(item.agentId)) {
          store.dismissAttention(item.agentId);
        }
      }
    });
    const offNeeds = window.api.onGenUiNeedsYou(({ agentId, paneId, open }) => {
      const store = useAgentStore.getState();
      const existing = store.attentionItems[agentId];
      if (!open) {
        if (existing?.paneId === paneId) store.dismissAttention(agentId);
        return;
      }
      if (existing?.level === "action_needed" && existing.paneId !== paneId) return;
      store.addAttentionItem(agentId, {
        level: "action_needed",
        reason: "Waiting for your answer in its window",
        paneId,
      });
    });
    const offFocus = window.api.onGenUiFocusSession(({ agentId, projectId }) =>
      jumpToAgent(agentId, projectId),
    );
    return () => {
      offNeeds();
      offFocus();
    };
  });
}
