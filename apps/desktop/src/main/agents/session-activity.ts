import { recentHops } from "./message-chain";

/** Last input per session (output is agent-messaging's lastOutputAt), and the throttled copy in
 *  agents.last_activity_at that the idle sweep reads after a restart. A leaf: PtyHost imports it */
const PERSIST_MS = 5 * 60_000;
const lastInputAt = new Map<string, number>();
const lastPersistedAt = new Map<string, number>();
/** The person's own: keys in its terminal or a line from its chat, never what Exegol types */
const personInputAt = new Map<string, number>();
/** Chains of agent messages (their send times) that reached the session since the person last
 *  wrote (message-chain.ts). Several are kept: a shorter, newer one can outlast a longer one */
const chainHops = new Map<string, readonly (readonly number[])[]>();
const CHAINS_KEPT = 8;
export type ActivityKind = "bytes" | "person";
let persist: ((agentId: string, at: number, kind: ActivityKind) => void) | null = null;
const PERSON_PERSIST_MS = 60_000;
const personPersistedAt = new Map<string, number>();

export function setActivityPersister(
  fn: (agentId: string, at: number, kind: ActivityKind) => void,
): void {
  persist = fn;
}

export function noteSessionActivity(agentId: string, kind: "input" | "output"): void {
  const now = Date.now();
  if (kind === "input") lastInputAt.set(agentId, now);
  if (!persist || now - (lastPersistedAt.get(agentId) ?? 0) < PERSIST_MS) return;
  lastPersistedAt.set(agentId, now);
  try {
    persist?.(agentId, now, "bytes");
  } catch {
    /* DB closed during shutdown */
  }
}

export function notePersonInput(agentId: string): void {
  const now = Date.now();
  personInputAt.set(agentId, now);
  chainHops.delete(agentId);
  // Persisted so an app restart (the PTY survives) does not read the session as idle for days
  if (!persist || now - (personPersistedAt.get(agentId) ?? 0) < PERSON_PERSIST_MS) return;
  personPersistedAt.set(agentId, now);
  try {
    persist(agentId, now, "person");
  } catch {
    /* DB closed during shutdown */
  }
}

export function chainHopsOf(agentId: string, now = Date.now()): number[] {
  const live = (chainHops.get(agentId) ?? []).map((c) => recentHops(c, now));
  return live.reduce<number[]>((longest, c) => (c.length > longest.length ? c : longest), []);
}

/** Hops sent before the person last wrote here no longer count, even when they arrive later */
export function noteChainHops(agentId: string, hops: readonly number[], now = Date.now()): void {
  const since = personInputAt.get(agentId) ?? Number.NEGATIVE_INFINITY;
  const incoming = recentHops(hops, now).filter((t) => t > since);
  if (incoming.length === 0) return;
  const kept = (chainHops.get(agentId) ?? [])
    .map((c) => recentHops(c, now))
    .filter((c) => c.length > 0);
  const newestFirst = [incoming, ...kept].sort((x, y) => (y.at(-1) ?? 0) - (x.at(-1) ?? 0));
  chainHops.set(agentId, newestFirst.slice(0, CHAINS_KEPT));
}

export function lastPersonInputOf(agentId: string): number | undefined {
  return personInputAt.get(agentId);
}

export function msSincePersonInput(agentId: string): number | null {
  const at = personInputAt.get(agentId);
  return at === undefined ? null : Date.now() - at;
}

export function lastInputOf(agentId: string): number | undefined {
  return lastInputAt.get(agentId);
}

export function pruneSessionActivity(live: ReadonlySet<string>): void {
  for (const map of [lastInputAt, lastPersistedAt, personInputAt, personPersistedAt, chainHops]) {
    for (const id of map.keys()) if (!live.has(id)) map.delete(id);
  }
}
