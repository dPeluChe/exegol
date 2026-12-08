import { type CliUpdateStatus, cliRestartNeeded, pathBase } from "@exegol/shared";
import type { KnownServer } from "../mcp/claude-servers";
import type { ProcRow } from "../system/process-table";
import { indexProcesses, type ProcIndex } from "../system/process-tree";
import { terminalKinds } from "../system/session-processes";
import { programTokens } from "../system/shell-clis";
import {
  type IdleContext,
  type IdleSession,
  isIdleShellFork,
  lastActiveAt,
  SHELL_PROGRAM,
} from "./idle-suspend";

// Each CLI's own helpers, started and ended with it (checked live); a listener in one still
// blocks (agentBusy). Claude Code keeps the Mac awake with caffeinate
const CLI_HELPERS: Record<string, RegExp> = {
  "claude-code": /^caffeinate -i -t \d+$/,
  codex: /^(node_repl( --require-browser-access)?|codex-code-mode-host --listen grpc\+stdio:\/\/)$/,
  devin: /^devin acp --process-model=in-process$/,
  opencode: /^(opencode serve( --[a-z-]+( \d+)?)*|opencode-pty daemon .*)$/,
};

/** The program's file name and its arguments: the exact form a helper runs with */
function helperShape(args: string): string {
  const [first = "", ...rest] = args.trim().split(/\s+/);
  return [pathBase(first), ...rest].join(" ");
}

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

/** The CLI's process: the PTY's own, or under a shell its foreground job leader (`tpgid`).
 *  null when the PTY's process is gone or no leader tells the CLI apart */
export function cliPidOf(pid: number, rows: ProcRow[]): number | null {
  const self = rows.find((r) => r.pid === pid);
  if (!self) return null;
  if (!SHELL_PROGRAM.test(programTokens(self.args)[0] ?? "")) return pid;
  return rows.find((r) => r.ppid === pid && r.pid === self.tpgid)?.pid ?? null;
}

/** The CLI's own helpers: named in `CLI_HELPERS` and started by the CLI or by another helper
 *  (opencode's server starts opencode-pty) */
export function cliHelpers(
  cli: number,
  rows: ProcRow[],
  cliType?: string,
  index: ProcIndex = indexProcesses(rows),
): Set<number> {
  const re = cliType ? CLI_HELPERS[cliType] : undefined;
  const found = new Set<number>();
  if (!re) return found;
  const queue = [cli];
  for (let pid = queue.pop(); pid !== undefined; pid = queue.pop()) {
    for (const r of index.children.get(pid) ?? []) {
      if (found.has(r.pid) || !re.test(helperShape(r.args))) continue;
      found.add(r.pid);
      queue.push(r.pid);
    }
  }
  return found;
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
  index: ProcIndex = indexProcesses(rows),
): ProcRow[] | null {
  const cli = cliPidOf(pid, rows);
  if (cli === null) return null;
  const { all, kindOf } = terminalKinds(pid, rows, known, index);
  const helpers = cliHelpers(cli, rows, cliType, index);
  const helper = (r: ProcRow) => helpers.has(r.pid);
  return all.filter(
    (r) =>
      r.pid !== pid &&
      r.pid !== cli &&
      (kindOf(r).kind === "other" || !!kindOf(r).guess) &&
      !helper(r) &&
      !isIdleShellFork(r, pid, index),
  );
}
