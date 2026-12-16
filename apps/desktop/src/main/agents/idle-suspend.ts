import type { AgentStatus } from "@exegol/shared";
import {
  descendantsOf,
  indexProcesses,
  type ProcIndex,
  terminalProcesses,
} from "../system/process-tree";
import { type ProcRow, programTokens } from "../system/shell-clis";

const HOUR_MS = 3_600_000;
/** Before this, main saw no input or output: a shell's clock never starts earlier */
const trackingSince = Date.now();

export interface IdleSession {
  id: string;
  cliType: string;
  status: AgentStatus;
  launchedInShell: boolean;
  prWatch: boolean;
  /** In a parallel run, or a pipeline/queue waits on its exit */
  driven: boolean;
  /** Unix seconds */
  startedAt: number;
  /** ms */
  statusChangedAt: number | null;
  /** ms, agents.last_activity_at (throttled copy of input/output) */
  lastActivityAt: number | null;
}

export interface IdleContext {
  now: number;
  /** 0 = Off */
  hours: number;
  /** Pinned in Watching or with an unread attention item (the renderer reports them) */
  exempt: ReadonlySet<string>;
  awaitingApproval: (id: string) => boolean;
  /** A numbered question (permission prompt) on the session's screen */
  questionOnScreen: (id: string) => boolean;
  /** Last input or output main saw this run */
  activity: (id: string) => number | undefined;
  /** The person's own keys or chat line this run (never Exegol's repaints or xterm's replies) */
  personInput?: (id: string) => number | undefined;
  /** Unsent text the person left in its prompt, however long ago */
  draft?: (id: string) => boolean;
  since?: number;
}

/** A shell, or a CLI typed in one that exited back to its prompt: judged by what the tty runs */
export const isShellLike = (s: Pick<IdleSession, "cliType" | "launchedInShell" | "status">) =>
  s.cliType === "shell" || (s.launchedInShell && s.status === "idle");

/** CLIs whose every turn reaches Exegol (hooks): their clock is turns plus the person's input.
 *  The rest may work with no status change, so any terminal byte still counts */
export const TURN_CLOCK_CLIS: ReadonlySet<string> = new Set(["claude-code", "codex"]);

// A CLI typed in a shell runs without Exegol's hooks: parser only
export const usesTurnClock = (s: Pick<IdleSession, "cliType" | "launchedInShell">) =>
  !s.launchedInShell && TURN_CLOCK_CLIS.has(s.cliType);

export function lastActiveAt(
  s: IdleSession,
  ctx: Pick<IdleContext, "activity" | "since" | "personInput">,
): number {
  const seen = ctx.activity(s.id) ?? 0;
  const started = s.startedAt * 1000;
  // A shell's status never moves: without a persisted time its clock starts with main
  if (isShellLike(s))
    return Math.max(seen, s.lastActivityAt ?? ctx.since ?? trackingSince, started);
  // Raw bytes move whenever a pane mounts (repaint, xterm's replies): for these CLIs only turns
  // and the person's own input count (last_activity_at holds only that for them)
  if (usesTurnClock(s)) {
    const person = ctx.personInput?.(s.id) ?? 0;
    return Math.max(person, s.lastActivityAt ?? 0, s.statusChangedAt ?? 0, started);
  }
  return Math.max(seen, s.lastActivityAt ?? 0, s.statusChangedAt ?? 0, started);
}

export type IdleVerdict =
  | { kind: "agent" | "shell"; idleMs: number }
  | { kind: "skip"; idleMs: number; reason: string };

/** null: not idle long enough (or the setting is Off), nothing to say about it */
export function idleVerdict(s: IdleSession, ctx: IdleContext): IdleVerdict | null {
  if (ctx.hours <= 0) return null;
  const idleMs = ctx.now - lastActiveAt(s, ctx);
  if (idleMs < ctx.hours * HOUR_MS) return null;
  const skip = (reason: string): IdleVerdict => ({ kind: "skip", idleMs, reason });
  if (ctx.exempt.has(s.id)) return skip("watched or needs attention");
  if (s.prWatch) return skip("pr watch");
  if (s.driven) return skip("pipeline, queue or parallel run");
  if (isShellLike(s)) return { kind: "shell", idleMs };
  if (s.status === "running" || s.status === "spawning") return skip("running");
  if (ctx.awaitingApproval(s.id) || ctx.questionOnScreen(s.id)) return skip("needs attention");
  if (ctx.draft?.(s.id)) return skip("draft");
  return { kind: "agent", idleMs };
}

/** Prompt helpers that live under every shell and run nothing of the user's (powerlevel10k) */
const PROMPT_HELPER = /^(\S*\/)?gitstatusd\S*(\s|$)/;

/** What a terminal runs beyond its shell's own forks (same command line, no children) and prompt
 *  helpers, from the set a close would terminate (`terminalProcesses`); `cli` is left out */
export function shellExtras(
  shellPid: number,
  rows: ProcRow[],
  cli?: ReadonlySet<number>,
  index: ProcIndex = indexProcesses(rows),
): ProcRow[] {
  const shell = index.byPid.get(shellPid);
  if (!shell) return [];
  return terminalProcesses(shellPid, rows, index).filter(
    (r) =>
      !cli?.has(r.pid) &&
      (index.children.has(r.pid) ||
        (r.args !== shell.args && !PROMPT_HELPER.test(r.args.trimStart()))),
  );
}

/** Nothing of the user's in the terminal (`shellExtras`). `cli` (a CLI typed in it) is left out
 *  of the judgment */
export function shellAtRest(shellPid: number, rows: ProcRow[], cli?: ReadonlySet<number>): boolean {
  const shell = rows.find((r) => r.pid === shellPid);
  if (!shell) return false;
  const fg = shell.tpgid ?? 0;
  if (!cli && fg > 0 && fg !== shell.pgid) return false;
  return shellExtras(shellPid, rows, cli).length === 0;
}

const subtree = (pid: number, rows: ProcRow[], index?: ProcIndex) =>
  new Set([pid, ...descendantsOf(pid, rows, index?.children).map((r) => r.pid)]);

export const SHELL_PROGRAM = /^-?(sh|bash|zsh|ksh|dash|fish|pwsh|powershell|cmd)(\.exe)?$/i;

/** A childless copy of the terminal's own shell (same command line): what zsh plugins fork at
 *  startup and leave on the tty. A shell running a script or builtin loop has other args */
export function isIdleShellFork(row: ProcRow, rootPid: number, index: ProcIndex): boolean {
  const root = index.byPid.get(rootPid);
  return (
    !!root &&
    row.pid !== rootPid &&
    row.args === root.args &&
    SHELL_PROGRAM.test(programTokens(row.args)[0] ?? "") &&
    !index.children.has(row.pid)
  );
}

/** These CLIs listen on 127.0.0.1 from their own process (checked live); their servers run as
 *  child processes. Other CLIs keep every listener: one may serve from its own process */
const OWN_PORT_CLIS = new Set(["claude-code", "codex", "agy"]);

/** The PTY's root and, under a shell, its foreground job leader: the CLI itself */
function ownListener(pid: number, index: ProcIndex, cliType?: string): Set<number> {
  if (!cliType || !OWN_PORT_CLIS.has(cliType)) return new Set();
  const fg = index.byPid.get(pid)?.tpgid ?? 0;
  const leader = fg > 0 && index.byPid.get(fg)?.ppid === pid ? [fg] : [];
  return new Set([pid, ...leader]);
}

/** What an agent's terminal runs besides its CLI (and the CLI's own children, MCP servers
 *  included), plus anything in it listening on a TCP port (a dev server it started) */
export function agentExtras(
  pid: number,
  rows: ProcRow[],
  listening: ReadonlySet<number>,
  index: ProcIndex = indexProcesses(rows),
  cliType?: string,
): ProcRow[] {
  const cli = subtree(pid, rows, index);
  const all = new Set([...cli, ...terminalProcesses(pid, rows, index).map((r) => r.pid)]);
  const own = ownListener(pid, index, cliType);
  return [...all]
    .filter((p) => !cli.has(p) || (listening.has(p) && !own.has(p)))
    .flatMap((p) => index.byPid.get(p) ?? [])
    .filter((r) => cli.has(r.pid) || listening.has(r.pid) || !isIdleShellFork(r, pid, index));
}

export function agentBusy(
  pid: number,
  rows: ProcRow[],
  listening: ReadonlySet<number>,
  cliType?: string,
): boolean {
  if (!rows.some((r) => r.pid === pid)) return true;
  return agentExtras(pid, rows, listening, undefined, cliType).length > 0;
}

/** The foreground job of a shell a CLI was typed in, with its children; null when the shell
 *  itself has the terminal */
function typedCliGroup(shellPid: number, rows: ProcRow[], index: ProcIndex): Set<number> | null {
  const shell = index.byPid.get(shellPid);
  const fg = shell?.tpgid ?? 0;
  if (!shell || fg <= 0 || fg === shell.pgid) return null;
  const cli = new Set<number>();
  for (const r of rows) if (r.pgid === fg) for (const p of subtree(r.pid, rows, index)) cli.add(p);
  return cli;
}

/** A CLI typed in a shell, still running: the shell rule on the shell minus the CLI's group, plus
 *  any listener in the terminal. null when no CLI has the terminal (nothing to judge it by) */
export function typedCliExtras(
  shellPid: number,
  rows: ProcRow[],
  listening: ReadonlySet<number>,
  index: ProcIndex = indexProcesses(rows),
): ProcRow[] | null {
  const cli = typedCliGroup(shellPid, rows, index);
  if (!cli) return null;
  const extra = new Set(shellExtras(shellPid, rows, cli, index));
  for (const r of [index.byPid.get(shellPid), ...terminalProcesses(shellPid, rows, index)]) {
    if (r && listening.has(r.pid)) extra.add(r);
  }
  return [...extra];
}

export function typedCliBusy(
  shellPid: number,
  rows: ProcRow[],
  listening: ReadonlySet<number>,
): boolean {
  const extras = typedCliExtras(shellPid, rows, listening);
  return extras === null || extras.length > 0;
}

/** The session's process tree in MB (0 when the table does not have it) */
export function treeRssMb(pid: number | null, rows: ProcRow[]): number {
  if (!pid) return 0;
  const tree = [rows.find((r) => r.pid === pid), ...descendantsOf(pid, rows)];
  const kb = tree.reduce((sum, r) => sum + (r?.rss ?? 0), 0);
  return Math.round(kb / 1024);
}
