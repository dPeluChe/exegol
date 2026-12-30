// Staggered auto-resume after a lost sidecar: 36 CLIs relaunched at once took process memory
// from 11.2 to 15 GB, so they come back 3 at a time, what is on screen first.
import type { McpAgentState } from "@exegol/shared";
import { findAgentPane } from "../stores/agent-navigation";
import { collectPaneIds } from "../stores/workspace";
import type { ProjectWorkspace } from "../stores/workspace/types";

export const AUTO_RESUME_CONCURRENCY = 3;
/** The next resume starts once the previous CLI is up, or after this */
export const AUTO_RESUME_SETTLE_MS = 10_000;
/** A CLI at its prompt is still starting its MCP servers: it must stay up this long */
export const AUTO_RESUME_HOLD_MS = 2_000;
/** A shell holds its slot this long: 16 at once timed out on their ready marker */
export const SHELL_SETTLE_MS = 1_000;

/** Resumes wait while the one-minute load is above this many times the core count */
export const LOAD_LIMIT_PER_CORE = 1.5;
/** Load is read again this often while it holds */
export const LOAD_RECHECK_MS = 2_000;
/** One session waits at most this long for the machine: a load that never drops still resumes */
export const LOAD_WAIT_MAX_MS = 30_000;
/** A load read not answered in this long counts as unknown, which never holds */
export const LOAD_READ_TIMEOUT_MS = 1_000;

export interface MachineLoad {
  load: number;
  cores: number;
}

/** Pure: the machine is too busy to start another session */
export function loadHolds({ load, cores }: MachineLoad): boolean {
  return cores > 0 && load > cores * LOAD_LIMIT_PER_CORE;
}

/** One per pass, shared by its workers: one load read per LOAD_RECHECK_MS, LOAD_WAIT_MAX_MS of wall
 *  time held per pass at most (by `now`, monotonic; a read started near the end may add up to
 *  LOAD_READ_TIMEOUT_MS), and `heldMs` counts time with any worker held.
 *  An unreadable or unanswered load never holds */
export function machineGate(
  read: () => Promise<MachineLoad>,
  sleep: (ms: number) => Promise<void>,
  now: () => number,
) {
  let reading: { at: number; busy: Promise<boolean> } | null = null;
  let firstHold: number | null = null;
  let waiting = 0;
  let since = 0;
  let held = 0;
  const busy = () => {
    const t = now();
    if (!reading || t - reading.at >= LOAD_RECHECK_MS)
      reading = {
        at: t,
        busy: Promise.race([
          read().then(loadHolds, () => false),
          sleep(LOAD_READ_TIMEOUT_MS).then(() => false),
        ]),
      };
    return reading.busy;
  };
  const left = () =>
    firstHold === null ? LOAD_WAIT_MAX_MS : LOAD_WAIT_MAX_MS - (now() - firstHold);
  return {
    async wait(): Promise<void> {
      if (left() <= 0 || !(await busy())) return;
      firstHold ??= now();
      if (waiting++ === 0) since = now();
      try {
        for (let rest = left(); rest > 0; rest = left()) {
          await sleep(Math.min(LOAD_RECHECK_MS, rest));
          if (left() <= 0 || !(await busy())) break;
        }
      } finally {
        if (--waiting === 0) held += now() - since;
      }
    },
    heldMs: () => Math.round(held),
  };
}

const SETTLED_STATUSES = new Set([
  "waiting_input",
  "idle",
  "completed",
  "failed",
  "stopped",
  "crashed",
]);

/** Pure: at its prompt, ended or gone, and its Exegol bridge connected when one was wired */
export function sessionUp(status: string | undefined, mcp: McpAgentState | undefined): boolean {
  if (status !== undefined && !SETTLED_STATUSES.has(status)) return false;
  return status === "waiting_input" || status === "idle" ? mcp !== "not_connected" : true;
}

/** Resolves once `isUp` has held for `holdMs`, or after `maxMs`; `subscribe` reports changes */
export function waitUntilUp(
  isUp: () => boolean,
  subscribe: (onChange: () => void) => () => void,
  holdMs: number,
  maxMs: number,
): Promise<void> {
  return new Promise((resolve) => {
    let hold: ReturnType<typeof setTimeout> | null = null;
    const done = () => {
      clearTimeout(cap);
      if (hold) clearTimeout(hold);
      unsub();
      resolve();
    };
    const check = () => {
      if (!isUp()) {
        if (hold) clearTimeout(hold);
        hold = null;
      } else if (!hold) hold = setTimeout(done, holdMs);
    };
    const cap = setTimeout(done, maxMs);
    const unsub = subscribe(check);
    check();
  });
}

/** A recent lost session comes back by itself when pinned in Watching or with a pane to resume in;
 *  else it is kept suspended */
export function autoResumeTakes(
  agentId: string,
  projectId: string,
  pinned: ReadonlySet<string>,
): boolean {
  return pinned.has(agentId) || !!findAgentPane(agentId, projectId);
}

/** Pure: -1 pinned in Watching, 0 in the active project's active tab, 1 in another project's
 *  active tab, 2 in any other pane, 3 without a pane */
export function screenRank(
  agentId: string,
  projectId: string,
  workspaces: Record<string, ProjectWorkspace>,
  activeProjectId: string | null,
  pinned: ReadonlySet<string> = new Set(),
): number {
  if (pinned.has(agentId)) return -1;
  const pw = workspaces[projectId];
  if (!pw) return 3;
  const holds = (tabId: string | null) => {
    const tab = pw.tabs.find((t) => t.id === tabId);
    return !!tab && collectPaneIds(tab.layout).some((id) => pw.panes[id]?.agentId === agentId);
  };
  if (holds(pw.activeTabId)) return projectId === activeProjectId ? 0 : 1;
  return pw.tabs.some((t) => holds(t.id)) ? 2 : 3;
}

/** Pure: on screen first, then the most recently active */
export function orderAutoResume<T extends { lastActiveAt: number }>(
  items: T[],
  rankOf: (item: T) => number,
): T[] {
  const ranked = items.map((item) => ({ item, rank: rankOf(item) }));
  ranked.sort((a, b) => a.rank - b.rank || b.item.lastActiveAt - a.item.lastActiveAt);
  return ranked.map((r) => r.item);
}

/** Runs `run` over `items` in order, at most `limit` at once */
export async function staggered<T>(
  items: T[],
  limit: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++] as T;
      await run(item).catch(() => {});
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}
