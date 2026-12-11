import type { SuspendReason } from "@exegol/shared";
import { useAgentStore } from "../stores/agents";
import { trpcMutate } from "./trpc-client";

/** Mute: the session keeps running but leaves Needs attention and stops notifying */
export async function setAgentMuted(agentId: string, muted: boolean): Promise<void> {
  const store = useAgentStore.getState();
  store.updateAgent(agentId, { muted });
  if (muted) store.dismissAttention(agentId);
  await trpcMutate("agents.setMuted", { id: agentId, muted });
}

/** PR watch: optimistic, rolled back if main refuses */
export async function setAgentPrWatch(agentId: string, on: boolean): Promise<void> {
  const store = useAgentStore.getState();
  store.updateAgent(agentId, { prWatch: on });
  try {
    await trpcMutate("agents.setPrWatch", { id: agentId, on });
  } catch (err) {
    store.updateAgent(agentId, { prWatch: !on });
    throw err;
  }
}

/**
 * Suspend: stop it quietly and keep it for Resume. The flag goes on first so
 * the stop's own status event does not land in Needs attention.
 */
export async function suspendAgent(
  agentId: string,
  reason: "person" | "update" | "restart" = "person",
): Promise<void> {
  markSuspended(agentId, true, reason);
  await trpcMutate("agents.suspend", { id: agentId, reason });
}

/** Before the stop lands: out of Needs attention, and its exit makes no noise */
export function markSuspended(
  agentId: string,
  suspended = true,
  reason: SuspendReason = "person",
): void {
  const store = useAgentStore.getState();
  store.updateAgent(agentId, {
    suspended,
    suspendedAt: suspended ? Math.floor(Date.now() / 1000) : null,
    suspendReason: suspended ? reason : null,
  });
  if (suspended) store.dismissAttention(agentId);
}
