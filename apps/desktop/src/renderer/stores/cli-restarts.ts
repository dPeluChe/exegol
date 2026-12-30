import { create } from "zustand";

/** true: once the turn ends; "now": even mid-turn; "update": once a newer CLI is installed (an
 *  update running in a shell) and the turn ends; "idle": main found it idle on an older CLI, so
 *  quietly and only while it is still free */
export type RestartWhen = true | "now" | "update" | "idle";

/** The update a pending "update" waits on: the shell running it, and when that shell ended */
export interface UpdateRun {
  startedAt: number;
  shellId: string | null;
  shellEndedAt?: number;
}

/** No newer version 10 min after the start, or 30 s after the update's shell ended (the last
 *  version check runs meanwhile): the update did not install one */
export const UPDATE_MAX_MS = 10 * 60 * 1000;
const AFTER_SHELL_MS = 30_000;

export function updateGaveUp(run: UpdateRun | undefined, now: number): boolean {
  if (!run) return false;
  if (now - run.startedAt > UPDATE_MAX_MS) return true;
  return run.shellEndedAt !== undefined && now - run.shellEndedAt > AFTER_SHELL_MS;
}

/** The session the person is in first, then its project's, then the rest as asked */
export function restartOrder(
  ids: string[],
  projectOf: (id: string) => string | undefined,
  focusedId: string | null,
  activeProjectId: string | null,
): string[] {
  const rank = (id: string) => (id === focusedId ? 0 : projectOf(id) === activeProjectId ? 1 : 2);
  return [...ids].sort((a, b) => rank(a) - rank(b));
}

/** The sessions the restart effect reads: the pending ones and the shells their updates run in */
export function restartSlice<T>(
  agents: Record<string, T>,
  pending: Record<string, RestartWhen>,
  updates: Record<string, UpdateRun>,
): Record<string, T> {
  const slice: Record<string, T> = {};
  for (const id of Object.keys(pending)) {
    const shellId = updates[id]?.shellId;
    for (const key of shellId ? [id, shellId] : [id]) {
      const agent = agents[key];
      if (agent) slice[key] = agent;
    }
  }
  return slice;
}

/** Sessions to restart onto a newer CLI (Suspend + Resume keeps model, YOLO, mode and name) */
interface CliRestartStore {
  pending: Record<string, RestartWhen>;
  updates: Record<string, UpdateRun>;
  request: (agentId: string, when?: RestartWhen) => void;
  /** These "update" restarts wait on the shell `shellId` runs the update in */
  watchUpdate: (agentIds: string[], shellId: string | null) => void;
  shellEnded: (agentId: string, at: number) => void;
  cancel: (agentId: string) => void;
}

export const useCliRestartStore = create<CliRestartStore>()((set) => ({
  pending: {},
  updates: {},
  request: (agentId, when = true) => set((s) => ({ pending: { ...s.pending, [agentId]: when } })),
  watchUpdate: (agentIds, shellId) =>
    set((s) => {
      const updates = { ...s.updates };
      for (const id of agentIds) updates[id] = { startedAt: Date.now(), shellId };
      return { updates };
    }),
  shellEnded: (agentId, at) =>
    set((s) => {
      const run = s.updates[agentId];
      return run ? { updates: { ...s.updates, [agentId]: { ...run, shellEndedAt: at } } } : {};
    }),
  cancel: (agentId) =>
    set((s) => {
      const { [agentId]: _, ...pending } = s.pending;
      const { [agentId]: __, ...updates } = s.updates;
      return { pending, updates };
    }),
}));
