import { deleteAgent, pendingStop } from "../hooks/use-delete-agent";
import { setPaneIn } from "../hooks/use-resume-agent";
import { useAgentStore } from "../stores/agents";
import { useToastStore } from "../stores/toasts";
import { useWorkspaceStore } from "../stores/workspace";
import { handOver } from "./ended-session-actions";
import { startOutcome } from "./launch-here";
import { trpcInvoke, trpcMutate } from "./trpc-client";

/** At its prompt this long before main is asked whether anything on it waits on the person */
const UP_HOLD_MS = 4_000;
/** Asked again while it does: a startup question can take as long as the person does */
const ASK_EVERY_MS = 2_000;

/** `cliType:status` of a session: the state "Launch agent here" was opened in */
export const hereState = (a: { cliType: string; status: string } | undefined) =>
  a ? `${a.cliType}:${a.status}` : null;

/** The terminal `sourceId` gave its pane to `newId`: it goes (with its Watching pin) once the new
 *  CLI holds its prompt and main sees nothing on it waiting on the person (an approval, a dialog
 *  or a gate on screen), and takes the pane back when the CLI ended first. Dropped when the pane
 *  moves on; kept when the terminal left the state the launch was opened in */
export function handOverWhenUp(
  sourceId: string,
  sourceState: string | null,
  newId: string,
  projectId: string,
  paneId: string,
  takesName = false,
): void {
  const holds = () =>
    useWorkspaceStore.getState().projectWorkspaces[projectId]?.panes[paneId]?.agentId === newId;
  if (!holds()) return;
  // The name it started with: a rename made while it starts is the person's and stays
  const expect = useAgentStore.getState().agents[newId]?.alias ?? null;
  let settled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // One stretch at the prompt: an answer from an earlier stretch never hands over
  let stretch = 0;
  let asking = false;
  const atPrompt = () => startOutcome(useAgentStore.getState().agents[newId]?.status) === "up";

  const settle = (outcome: "up" | "ended" | "gone") => {
    if (settled) return;
    settled = true;
    unsubAgents();
    unsubPanes();
    clearTimeout(timer);
    if (outcome === "gone" || !holds()) return;
    const agents = useAgentStore.getState().agents;
    if (outcome === "up") {
      if (hereState(agents[sourceId]) === sourceState) {
        handOver(sourceId, newId);
        // Main moves the name only once the terminal is no longer live and the session was not
        // renamed meanwhile: two live sessions never share it
        if (takesName)
          pendingStop(sourceId)
            .then(() => trpcMutate("agents.inheritAlias", { id: newId, fromId: sourceId, expect }))
            .catch(() => {});
      } else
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

  const ask = async () => {
    timer = undefined;
    const mine = stretch;
    if (settled || !atPrompt()) return;
    asking = true;
    const waits = await trpcInvoke<boolean>("agents.needsUser", { id: newId }).catch(() => true);
    if (mine !== stretch) return;
    asking = false;
    if (settled || !atPrompt()) return;
    if (!waits) return settle("up");
    timer = setTimeout(ask, ASK_EVERY_MS);
  };

  const check = () => {
    if (!holds()) return settle("gone");
    const agent = useAgentStore.getState().agents[newId];
    if (!agent) return settle("gone");
    if (startOutcome(agent.status) === "ended") return settle("ended");
    if (!atPrompt()) {
      if (timer || asking) stretch++;
      clearTimeout(timer);
      timer = undefined;
      asking = false;
      return;
    }
    if (!timer && !asking) timer = setTimeout(ask, UP_HOLD_MS);
  };
  // No overall time limit: a CLI still starting or on a question keeps the terminal
  const unsubAgents = useAgentStore.subscribe(check);
  const unsubPanes = useWorkspaceStore.subscribe(check);
  check();
}
