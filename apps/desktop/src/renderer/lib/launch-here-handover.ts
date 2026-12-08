import { deleteAgent } from "../hooks/use-delete-agent";
import { setPaneIn } from "../hooks/use-resume-agent";
import { useAgentStore } from "../stores/agents";
import { useToastStore } from "../stores/toasts";
import { useWorkspaceStore } from "../stores/workspace";
import { handOver } from "./ended-session-actions";
import { startOutcome } from "./launch-here";

/** Past this the new session counts as started even if it never reached its prompt */
const START_WAIT_MS = 20_000;

/** The terminal `sourceId` gave its pane to `newId`: it goes once the new CLI is at its prompt,
 *  and takes the pane back when the CLI ended at start. A pane that changed meanwhile keeps both */
export function handOverWhenUp(
  sourceId: string,
  newId: string,
  projectId: string,
  paneId: string,
): void {
  const holds = () =>
    useWorkspaceStore.getState().projectWorkspaces[projectId]?.panes[paneId]?.agentId === newId;
  if (!holds()) return;
  let settled = false;
  const settle = (outcome: "up" | "ended") => {
    if (settled) return;
    settled = true;
    unsubscribe();
    clearTimeout(timer);
    if (!holds()) return;
    if (outcome === "up") {
      handOver(sourceId, newId);
      return;
    }
    const step = useAgentStore.getState().agents[newId]?.currentStep;
    if (setPaneIn(projectId, paneId, { type: "terminal", agentId: sourceId })) deleteAgent(newId);
    useToastStore.getState().addToast({
      type: "error",
      title: "The agent ended as it started; the terminal is back",
      body: step ?? undefined,
    });
  };
  const check = () => {
    const outcome = startOutcome(useAgentStore.getState().agents[newId]?.status);
    if (outcome !== "pending") settle(outcome);
  };
  const unsubscribe = useAgentStore.subscribe(check);
  const timer = setTimeout(() => settle("up"), START_WAIT_MS);
  check();
}
