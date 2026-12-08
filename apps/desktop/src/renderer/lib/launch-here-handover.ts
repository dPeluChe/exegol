import { deleteAgent } from "../hooks/use-delete-agent";
import { setPaneIn } from "../hooks/use-resume-agent";
import { useAgentStore } from "../stores/agents";
import { useToastStore } from "../stores/toasts";
import { useWorkspaceStore } from "../stores/workspace";
import { handOver } from "./ended-session-actions";
import { startOutcome } from "./launch-here";

/** At its prompt this long with nothing asked: the question watch reads a startup dialog in ~6 s */
const UP_HOLD_MS = 8_000;

/** `cliType:status` of a session: the state "Launch agent here" was opened in */
export const hereState = (a: { cliType: string; status: string } | undefined) =>
  a ? `${a.cliType}:${a.status}` : null;

/** The terminal `sourceId` gave its pane to `newId`: it goes (with its Watching pin) once the new
 *  CLI holds its prompt with no question, and takes the pane back when the CLI ended first. Kept
 *  when the pane moved on, or when the terminal left the state the launch was opened in */
export function handOverWhenUp(
  sourceId: string,
  sourceState: string | null,
  newId: string,
  projectId: string,
  paneId: string,
): void {
  const holds = () =>
    useWorkspaceStore.getState().projectWorkspaces[projectId]?.panes[paneId]?.agentId === newId;
  if (!holds()) return;
  let settled = false;
  let upTimer: ReturnType<typeof setTimeout> | undefined;
  const readyNow = () => {
    const s = useAgentStore.getState();
    const agent = s.agents[newId];
    return !!agent && startOutcome(agent.status) === "up" && !s.attentionItems[newId];
  };
  const settle = (outcome: "up" | "ended" | "gone") => {
    if (settled) return;
    settled = true;
    unsubscribe();
    clearTimeout(upTimer);
    if (outcome === "gone" || !holds()) return;
    const agents = useAgentStore.getState().agents;
    if (outcome === "up") {
      if (hereState(agents[sourceId]) === sourceState) handOver(sourceId, newId);
      else
        useToastStore.getState().addToast({
          type: "info",
          title: "The terminal changed meanwhile, so it was kept",
          body: "It still runs; open it from the sidebar to close it.",
        });
      return;
    }
    const step = agents[newId]?.currentStep;
    if (setPaneIn(projectId, paneId, { type: "terminal", agentId: sourceId })) deleteAgent(newId);
    useToastStore.getState().addToast({
      type: "error",
      title: "The agent ended as it started; the terminal is back",
      body: step ?? undefined,
    });
  };
  const check = () => {
    const agent = useAgentStore.getState().agents[newId];
    if (!agent) return settle("gone");
    if (startOutcome(agent.status) === "ended") return settle("ended");
    if (!readyNow()) {
      clearTimeout(upTimer);
      upTimer = undefined;
      return;
    }
    upTimer ??= setTimeout(() => {
      upTimer = undefined;
      if (readyNow()) settle("up");
    }, UP_HOLD_MS);
  };
  // No overall time limit: a CLI still starting or on a question keeps the terminal
  const unsubscribe = useAgentStore.subscribe(check);
  check();
}
