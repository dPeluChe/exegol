import { type CliUpdateStatus, cliRestartNeeded, pathBase } from "@exegol/shared";
import type { KnownServer } from "../mcp/claude-servers";
import type { ProcRow } from "../system/process-table";
import { indexProcesses } from "../system/process-tree";
import { terminalKinds } from "../system/session-processes";
import { programTokens } from "../system/shell-clis";
import {
  type IdleContext,
  type IdleSession,
  isIdleShellFork,
  lastActiveAt,
  SHELL_PROGRAM,
} from "./idle-suspend";

// Codex's own tool hosts, started and ended with it; a listener in one still blocks (agentBusy)
const CLI_HELPERS: Record<string, RegExp> = { codex: /^(node_repl|codex-code-mode-host)$/ };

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
  ctx: Pick<RestartContext, "now" | "minutes" | "activity" | "since" | "personInput">,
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
 *  Exegol's bridge: work a restart would kill. `pid` is the PTY's process: the CLI itself, or a
 *  shell whose foreground job leader (`tpgid`) is the CLI. null when the CLI cannot be told
 *  apart from the shell's other children: the caller keeps the session */
export function cliJobs(
  pid: number,
  rows: ProcRow[],
  known: KnownServer[],
  cliType?: string,
): ProcRow[] | null {
  const self = rows.find((r) => r.pid === pid);
  if (!self) return null;
  let cli = pid;
  if (SHELL_PROGRAM.test(programTokens(self.args)[0] ?? "")) {
    const leader = rows.find((r) => r.ppid === pid && r.pid === self.tpgid);
    if (!leader) return null;
    cli = leader.pid;
  }
  const index = indexProcesses(rows);
  const { all, kindOf } = terminalKinds(pid, rows, known, index);
  const helpers = cliType ? CLI_HELPERS[cliType] : undefined;
  const helper = (r: ProcRow) =>
    !!helpers && r.ppid === cli && helpers.test(pathBase(programTokens(r.args)[0] ?? ""));
  return all.filter(
    (r) =>
      r.pid !== pid &&
      r.pid !== cli &&
      kindOf(r).kind === "other" &&
      !helper(r) &&
      !isIdleShellFork(r, pid, index),
  );
}
