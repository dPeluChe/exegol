import { type CliUpdateStatus, cliRestartNeeded } from "@exegol/shared";
import type { KnownServer } from "../mcp/claude-servers";
import type { ProcRow } from "../system/process-table";
import { terminalKinds } from "../system/session-processes";
import { programTokens } from "../system/shell-clis";
import { type IdleContext, type IdleSession, lastActiveAt } from "./idle-suspend";

const SHELL = /^-?(sh|bash|zsh|ksh|dash|fish|pwsh|powershell|cmd)(\.exe)?$/i;

export interface RestartContext extends IdleContext {
  /** 0 = Off */
  minutes: number;
  /** A pane or mirror shows it now */
  shown: (id: string) => boolean;
  /** A draft the person typed, or a message or follow-up waiting to be delivered */
  holds: (id: string) => boolean;
  /** The provider resumes a conversation by id (else a restart starts a new task) */
  resumable: (cliType: string) => boolean;
}

/** Idle long enough with a newer CLI installed than the one it runs. Pure; null: nothing to do */
export function idleOnOldCli(
  s: IdleSession & { cliVersion: string | null },
  ctx: Pick<RestartContext, "now" | "minutes" | "activity" | "since">,
  status: Pick<CliUpdateStatus, "installed" | "installedAt"> | undefined,
): number | null {
  if (ctx.minutes <= 0 || s.cliType === "shell" || s.launchedInShell) return null;
  const idleMs = ctx.now - lastActiveAt(s, ctx);
  if (idleMs < ctx.minutes * 60_000) return null;
  return cliRestartNeeded(s, status) ? idleMs : null;
}

/** What keeps an idle session on its old CLI for now: anything the restart could cut short */
export function restartBlocker(
  s: IdleSession & { hasSessionHandle: boolean },
  ctx: RestartContext,
): string | null {
  if (!ctx.resumable(s.cliType) || !s.hasSessionHandle) return "no session to resume";
  if (ctx.exempt.has(s.id)) return "watched or needs attention";
  if (s.prWatch) return "pr watch";
  if (s.driven) return "pipeline, queue or parallel run";
  if (s.status === "running" || s.status === "spawning") return "running";
  if (ctx.awaitingApproval(s.id) || ctx.questionOnScreen(s.id)) return "needs attention";
  if (ctx.holds(s.id)) return "draft or queued message";
  if (ctx.shown(s.id)) return "on screen";
  return null;
}

/** Processes in the session's terminal that are neither the CLI itself, an MCP server nor
 *  Exegol's bridge: work a restart would kill. `pid` is the PTY's process, a shell that runs the
 *  CLI (its children are the CLI) or the CLI itself */
export function cliJobs(pid: number, rows: ProcRow[], known: KnownServer[]): ProcRow[] {
  const self = rows.find((r) => r.pid === pid);
  if (!self) return [];
  const isShell = SHELL.test(programTokens(self.args)[0] ?? "");
  const cli = new Set(isShell ? rows.filter((r) => r.ppid === pid).map((r) => r.pid) : [pid]);
  const { all, kindOf } = terminalKinds(pid, rows, known);
  return all.filter((r) => r.pid !== pid && !cli.has(r.pid) && kindOf(r).kind === "other");
}
