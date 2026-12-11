import type { AgentStatus, SuspendReason } from "@exegol/shared";
import { pathBase, RESUME_FAILED_STEP, samePath } from "@exegol/shared";

/** What an ended session's pane offers; `reopen` is a shell's own Resume */
export type EndedAction =
  | "resume"
  | "restart"
  | "reopen"
  | "new"
  | "terminal"
  | "files"
  | "browser";

export interface EndedContext {
  isShell: boolean;
  /** The CLI can continue the conversation (resumableCliTypes) */
  canResume: boolean;
  /** Shown in a workspace pane: new sessions and conversions need one to land in */
  hasPane: boolean;
}

/** The primary action first, then the launcher's; a shell's terminal is its Reopen */
export function endedActions({ isShell, canResume, hasPane }: EndedContext): EndedAction[] {
  const primary: EndedAction = isShell ? "reopen" : canResume ? "resume" : "restart";
  if (!hasPane) return [primary];
  return isShell ? [primary, "files", "browser"] : [primary, "new", "terminal", "files", "browser"];
}

export const ENDED_ACTION_KEYS: Record<EndedAction, string> = {
  resume: "R",
  restart: "R",
  reopen: "R",
  new: "N",
  terminal: "T",
  files: "F",
  browser: "B",
};

/** T reopens a shell too: in a shell pane it is the same thing */
const KEY_ACTIONS: Record<string, EndedAction[]> = {
  r: ["resume", "restart", "reopen"],
  n: ["new"],
  t: ["terminal", "reopen"],
  f: ["files"],
  b: ["browser"],
};

export type EndedKey = { action: EndedAction } | { agentIndex: number };

/** A launcher key of the ended pane, with no field taking the typing; 1-9 pick the switcher's agents */
export function endedKeyAction(
  e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "repeat">,
  typing: boolean,
  actions: EndedAction[],
  agentCount: number,
): EndedKey | null {
  if (typing || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return null;
  const key = e.key.toLowerCase();
  if (/^[1-9]$/.test(key)) {
    const index = Number(key) - 1;
    return index < agentCount ? { agentIndex: index } : null;
  }
  const action = KEY_ACTIONS[key]?.find((a) => actions.includes(a));
  return action ? { action } : null;
}

/** The folder's name when it is not the project root (a worktree, a shell's subfolder) */
export function folderLabel(
  folder: string | null | undefined,
  projectPath: string | null | undefined,
): string | null {
  if (!folder) return null;
  if (projectPath && samePath(folder, projectPath)) return null;
  return pathBase(folder);
}

/** "Claude Code ended", the session's name, "project / folder" */
export function endedHeader({
  cliName,
  name,
  projectName,
  folder,
  suspended,
}: {
  cliName: string;
  name?: string | null;
  projectName?: string | null;
  folder?: string | null;
  suspended?: boolean;
}): string[] {
  const where = [projectName, folder].filter(Boolean).join(" / ");
  return [`${cliName} ${suspended ? "suspended" : "ended"}`, name ?? "", where].filter(Boolean);
}

/** The small status chip: "completed · exit 0" */
export function statusChipText(
  status: AgentStatus,
  exitCode?: number | null,
  suspended?: boolean,
): string {
  // A suspend's own stop exits non-zero: that code says nothing about the session
  if (suspended) return "suspended";
  const label = status.replace("_", " ");
  return exitCode == null ? label : `${label} · exit ${exitCode}`;
}

const SUSPEND_WHY: Record<SuspendReason, string> = {
  idle: "for inactivity",
  update: "to restart it on a newer CLI version",
  restart: "to restart it",
  person: "by you",
  kept: "when terminals restarted: idle for 3+ days, so it was not resumed",
  no_pane: "when terminals restarted: it had no pane to reopen in",
};

/** Under a suspended session: when, why, and that nothing was lost */
const SUSPEND_NEXT: Partial<Record<EndedAction, string>> = {
  resume: "The conversation is kept: Resume continues it.",
  restart: "Restart opens it again in the same place.",
  reopen: "Reopen starts the shell again in its folder.",
};

export function suspendedNote(
  suspendedAt: number | null | undefined,
  reason?: SuspendReason | null,
  next: EndedAction = "resume",
): string {
  const kept = SUSPEND_NEXT[next] ?? SUSPEND_NEXT.resume;
  const why = reason ? SUSPEND_WHY[reason] : "to save resources";
  if (suspendedAt == null) return `Suspended ${why}. ${kept}`;
  const when = new Date(suspendedAt * 1000).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `Suspended on ${when} ${why}. ${kept}`;
}

/** The step under an ended pane: a failed resume's reason always; for a suspended session the
 *  note already says why; a completed one has nothing to add */
export function stepShown(agent: {
  status: string;
  suspended?: boolean;
  currentStep?: string | null;
}): boolean {
  const step = agent.currentStep;
  if (!step) return false;
  if (step.startsWith(RESUME_FAILED_STEP)) return true;
  return !agent.suspended && agent.status !== "completed";
}

/** Typing that was meant for the CLI lands here once it exits: keys wait this long after mount */
export const ENDED_KEYS_SETTLE_MS = 500;

/** The launcher's keys work only with the focus inside it, after the settle time, and never
 *  while a respawn is on its way */
export function endedKeysLive({
  mountedAt,
  now,
  focusInside,
  held,
}: {
  mountedAt: number;
  now: number;
  focusInside: boolean;
  held: boolean;
}): boolean {
  return focusInside && !held && now - mountedAt >= ENDED_KEYS_SETTLE_MS;
}

/** The bits of a focused element the key gate reads (an HTMLElement in the app) */
export interface FocusTarget {
  tagName: string;
  type?: string;
  readOnly?: boolean;
  disabled?: boolean;
  isContentEditable?: boolean;
  closest(selector: string): unknown;
}

interface Container {
  contains(node: never): boolean;
}

const TEXT_INPUTS = new Set(["text", "search", "url", "email", ""]);

export function isTextField(el: FocusTarget): boolean {
  if (el.isContentEditable) return true;
  const tag = el.tagName.toUpperCase();
  if (tag === "TEXTAREA") return !el.readOnly && !el.disabled;
  if (tag === "INPUT") return TEXT_INPUTS.has(el.type ?? "") && !el.readOnly && !el.disabled;
  return tag === "SELECT";
}

/** Where the keyboard may be for the launcher's keys: nowhere (body), the launcher, or anywhere in
 *  its pane but a real text field; the scrollback xterm's helper textarea is not one */
export function endedFocusAllowed(
  active: FocusTarget | null,
  ctx: { body: unknown; launcher: Container | null; pane: Container | null },
): boolean {
  if (!active || active === ctx.body) return true;
  if (ctx.launcher?.contains(active as never)) return true;
  if (!ctx.pane?.contains(active as never)) return false;
  return !!active.closest(".xterm") || !isTextField(active);
}

export const PRIMARY_LABEL: Record<"resume" | "restart" | "reopen", string> = {
  resume: "Resume",
  restart: "Restart",
  reopen: "Reopen terminal here",
};
