import { jumpToAgent, useAgentStore } from "../stores/agents";
import { useMountEffect } from "./use-mount-effect";

/** T240: a session waiting on its UI window needs the person; the window's button shows it */
export function useGenUiSignals(): void {
  useMountEffect(() => {
    const offNeeds = window.api.onGenUiNeedsYou(({ agentId, paneId, open }) => {
      const store = useAgentStore.getState();
      if (open) {
        store.addAttentionItem(agentId, {
          level: "action_needed",
          reason: "Waiting for your answer in its window",
          paneId,
        });
      } else if (store.attentionItems[agentId]?.paneId === paneId) {
        store.dismissAttention(agentId);
      }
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
