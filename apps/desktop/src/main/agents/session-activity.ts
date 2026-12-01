import { recentHops } from "./message-chain";

/** Last input per session (output is agent-messaging's lastOutputAt), and the throttled copy in
 *  agents.last_activity_at that the idle sweep reads after a restart. A leaf: PtyHost imports it */
const PERSIST_MS = 5 * 60_000;
const lastInputAt = new Map<string, number>();
const lastPersistedAt = new Map<string, number>();
/** The person's own: keys in its terminal or a line from its chat, never what Exegol types */
const personInputAt = new Map<string, number>();
/** Send times of the agent messages chained into the session since the person last wrote (message-chain.ts) */
const chainHops = new Map<string, readonly number[]>();
let persist: ((agentId: string, at: number) => void) | null = null;

export function setActivityPersister(fn: (agentId: string, at: number) => void): void {
  persist = fn;
}

export function noteSessionActivity(agentId: string, kind: "input" | "output"): void {
  const now = Date.now();
  if (kind === "input") lastInputAt.set(agentId, now);
  if (!persist || now - (lastPersistedAt.get(agentId) ?? 0) < PERSIST_MS) return;
  lastPersistedAt.set(agentId, now);
  try {
    persist?.(agentId, now);
  } catch {
    /* DB closed during shutdown */
  }
}

export function notePersonInput(agentId: string): void {
  personInputAt.set(agentId, Date.now());
  chainHops.delete(agentId);
}

export const chainHopsOf = (agentId: string, now = Date.now()): number[] =>
  recentHops(chainHops.get(agentId) ?? [], now);

/** Of the chains that reach a session it keeps the longest still inside the window */
export function noteChainHops(agentId: string, hops: readonly number[], now = Date.now()): void {
  const incoming = recentHops(hops, now);
  if (incoming.length > chainHopsOf(agentId, now).length) chainHops.set(agentId, incoming);
}

export function msSincePersonInput(agentId: string): number | null {
  const at = personInputAt.get(agentId);
  return at === undefined ? null : Date.now() - at;
}

export function lastInputOf(agentId: string): number | undefined {
  return lastInputAt.get(agentId);
}

export function pruneSessionActivity(live: ReadonlySet<string>): void {
  for (const map of [lastInputAt, lastPersistedAt, personInputAt, chainHops]) {
    for (const id of map.keys()) if (!live.has(id)) map.delete(id);
  }
}
