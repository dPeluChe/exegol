import {
  AGENT_CLI_TYPES,
  type AgentCliType,
  type AgentStatus,
  LIVE_STATUSES,
} from "@exegol/shared";
import type Database from "libsql";
import { setAgentModel, setAgentYolo } from "../db/queries";
import { logger } from "../lib/logger";
import { trackTask } from "../lib/main-stalls";
import {
  foregroundCommands,
  launchFlagsFromArgs,
  matchShellClis,
  providerCommands,
  readProcessTable,
} from "../system/shell-clis";
import { failQueuedMessages } from "./agent-messaging";
import { pickAgentCodename } from "./agent-names";
import { attachOutputPipeline, detachOutputPipeline } from "./output-pipeline";
import { lastInputOf } from "./session-activity";
import type { SessionMaps } from "./session-maps";
import { broadcastAgentStatus } from "./spawn-env";

/** A terminal session the watcher looks at: a plain shell, or one already promoted */
interface TerminalSession {
  id: string;
  pid: number;
  projectId: string;
  cliType: string;
  status: AgentStatus;
  currentStep: string | null;
  alias: string | null;
  launchedInShell: boolean;
}

type ShellTransition =
  /** A CLI runs below the shell: the session becomes that agent (or switches to it) */
  | { id: string; kind: "promote"; cliType: AgentCliType }
  /** The CLI exited: back at the prompt, still the same agent */
  | { id: string; kind: "prompt" };

const KNOWN_CLIS = new Set<string>(AGENT_CLI_TYPES);

/** What each session should become, given the CLI found below its shell (if any) */
export function planShellTransitions(
  sessions: TerminalSession[],
  found: Record<string, string>,
  isParsing: (id: string) => boolean,
): ShellTransition[] {
  const plan: ShellTransition[] = [];
  for (const s of sessions) {
    const cli = found[s.id];
    if (cli && KNOWN_CLIS.has(cli)) {
      if (s.cliType !== cli || !isParsing(s.id)) {
        plan.push({ id: s.id, kind: "promote", cliType: cli as AgentCliType });
      }
    } else if (s.launchedInShell && isParsing(s.id)) {
      plan.push({ id: s.id, kind: "prompt" });
    }
  }
  return plan;
}

function listTerminalSessions(db: Database.Database): TerminalSession[] {
  const statuses = [...LIVE_STATUSES];
  const rows = db
    .prepare(
      `SELECT id, pid, project_id, cli_type, status, current_step, alias, launched_in_shell FROM agents
       WHERE (cli_type = 'shell' OR launched_in_shell = 1) AND pid IS NOT NULL
       AND status IN (${statuses.map(() => "?").join(",")})`,
    )
    .all(...statuses) as {
    id: string;
    pid: number;
    project_id: string;
    cli_type: string;
    status: AgentStatus;
    current_step: string | null;
    alias: string | null;
    launched_in_shell: number;
  }[];
  return rows.map((r) => ({
    id: r.id,
    pid: r.pid,
    projectId: r.project_id,
    cliType: r.cli_type,
    status: r.status,
    currentStep: r.current_step,
    alias: r.alias,
    launchedInShell: r.launched_in_shell === 1,
  }));
}

function applyTransition(
  db: Database.Database,
  maps: SessionMaps,
  session: TerminalSession,
  step: ShellTransition,
  cliArgs: string,
): void {
  const ctx = maps.contexts.get(session.id);
  if (step.kind === "promote") {
    // Same row, pane, PTY and scrollback: only what it is changes
    const alias = session.alias ?? pickAgentCodename(db);
    db.prepare(
      `UPDATE agents SET cli_type = ?, launched_in_shell = 1, alias = ?, status = 'running',
       current_step = NULL, resume_command = NULL, claude_session_id = NULL WHERE id = ?`,
    ).run(step.cliType, alias, session.id);
    // A handle from an earlier CLI run in this shell names another conversation
    maps.sessionIdsCaptured.delete(session.id);
    // Typed with --dangerously-skip-permissions or --model: Suspend + Resume (or a restart onto
    // an update) relaunches it from Exegol, which only knows what the row says
    const flags = launchFlagsFromArgs(step.cliType, cliArgs);
    setAgentYolo(db, session.id, flags.yolo);
    if (flags.model) setAgentModel(db, session.id, flags.model);
    if (ctx) {
      ctx.cliType = step.cliType;
      ctx.launchedInShell = true;
      attachOutputPipeline(maps, ctx);
    }
    logger.info(`[ShellPromotion] ${session.id} became ${step.cliType}`);
    broadcastAgentStatus({
      agentId: session.id,
      projectId: session.projectId,
      status: "running",
      currentStep: null,
      cliType: step.cliType,
      timestamp: Date.now(),
      alias,
      launchedInShell: true,
    });
    return;
  }
  failQueuedMessages(db, session.id);
  // The prompt's own output must not be read as the agent's status
  detachOutputPipeline(maps, session.id);
  db.prepare("UPDATE agents SET status = 'idle', current_step = NULL WHERE id = ?").run(session.id);
  logger.info(`[ShellPromotion] ${session.id} (${session.cliType}) is back at its shell prompt`);
  broadcastAgentStatus({
    agentId: session.id,
    projectId: session.projectId,
    status: "idle",
    currentStep: null,
    cliType: session.cliType,
    timestamp: Date.now(),
    launchedInShell: true,
  });
}

/** A plain shell's foreground command as its current step (null at the prompt), on change only */
function reportShellCommands(
  db: Database.Database,
  shells: TerminalSession[],
  commands: Record<string, string | null>,
): void {
  const update = db.prepare("UPDATE agents SET current_step = ? WHERE id = ? AND status = ?");
  for (const shell of shells) {
    const command = commands[shell.id] ?? null;
    if (command === shell.currentStep) continue;
    // The status guard: a shell that exited during the ps call keeps its final status
    if (update.run(command, shell.id, shell.status).changes === 0) continue;
    broadcastAgentStatus({
      agentId: shell.id,
      projectId: shell.projectId,
      status: shell.status,
      currentStep: command,
      cliType: "shell",
      timestamp: Date.now(),
    });
  }
}

const POLL_MS = 3_000;
/** A read this recent (and newer than the last input) is as good as a new one */
const SHARED_READ_MS = 1_500;
/** Shells left alone still get a read this often: a background job can start a CLI */
const IDLE_READ_MS = 30_000;
/** With every window hidden nobody watches a promotion land, so idle reads wait longer */
const HIDDEN_IDLE_READ_MS = 60_000;

export interface ProcessRead {
  at: number;
  ids: ReadonlySet<string>;
  /** Each session's `busyKey` at that read */
  busy: ReadonlyMap<string, string>;
}

/** What a session runs: a promoted CLI or a foreground command, null at a plain prompt */
export function busyKey(
  s: Pick<TerminalSession, "cliType" | "currentStep" | "launchedInShell">,
): string | null {
  if (s.cliType !== "shell" || s.launchedInShell) return `cli:${s.cliType}`;
  return s.currentStep === null ? null : `cmd:${s.currentStep}`;
}

/**
 * Whether a tick needs the process table. A session starts nothing new until input reaches it,
 * so a tick skips the `ps` unless a session is new, got input since the poll before the last
 * read, or changed what it runs since that read (seen once more, then left to the idle pace).
 * The extra poll covers a read landing between Enter and the CLI's exec (slow preexec hooks).
 */
export function needsProcessRead(
  sessions: Pick<TerminalSession, "id" | "cliType" | "currentStep" | "launchedInShell">[],
  lastRead: ProcessRead,
  inputAt: (id: string) => number | undefined,
  now: number,
  hidden = false,
): boolean {
  if (now - lastRead.at >= (hidden ? HIDDEN_IDLE_READ_MS : IDLE_READ_MS)) return true;
  return sessions.some(
    (s) =>
      !lastRead.ids.has(s.id) ||
      (lastRead.busy.get(s.id) ?? null) !== busyKey(s) ||
      (inputAt(s.id) ?? 0) >= lastRead.at - POLL_MS,
  );
}

/** How old a shared read may be: never older than the newest input, so a CLI typed is seen */
export function sharedReadAge(lastInput: number, now: number): number {
  return Math.max(0, Math.min(SHARED_READ_MS, now - lastInput - 1));
}

/**
 * An agent CLI typed in a plain terminal (any provider) turns that session into the agent:
 * rename, status, attention, resume and scoring then work as for one Exegol launched.
 * One `ps` per tick, only while a terminal session is live and could have started something
 * (`needsProcessRead`), shared with the metrics collector when recent.
 */
export function startShellPromotion(
  db: Database.Database,
  maps: SessionMaps,
  appHidden: () => boolean = () => false,
): () => void {
  // A Windows process read starts PowerShell (~0.5 s CPU): too heavy every 3 s
  if (process.platform === "win32") {
    logger.info("[ShellPromotion] Off on Windows: a CLI typed in a terminal stays a terminal");
    return () => {};
  }
  let busy = false;
  let lastFailure = "";
  let lastRead: ProcessRead = { at: 0, ids: new Set(), busy: new Map() };
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const sessions = listTerminalSessions(db);
      if (sessions.length === 0) return;
      const now = Date.now();
      if (!needsProcessRead(sessions, lastRead, lastInputOf, now, appHidden())) return;
      const newestInput = Math.max(0, ...sessions.map((s) => lastInputOf(s.id) ?? 0));
      const maxAgeMs = sharedReadAge(newestInput, now);
      const args: Record<string, string> = {};
      const rows = await readProcessTable({ maxAgeMs });
      const busy = new Map<string, string>();
      for (const s of sessions) {
        const key = busyKey(s);
        if (key !== null) busy.set(s.id, key);
      }
      lastRead = { at: now - maxAgeMs, ids: new Set(sessions.map((s) => s.id)), busy };
      const found = matchShellClis(sessions, rows, providerCommands(), args);
      const shells = sessions.filter((s) => s.cliType === "shell" && !found[s.id]);
      reportShellCommands(db, shells, foregroundCommands(shells, rows));
      const byId = new Map(sessions.map((s) => [s.id, s]));
      for (const step of planShellTransitions(sessions, found, (id) =>
        maps.outputProcessors.has(id),
      )) {
        const session = byId.get(step.id);
        if (session) applyTransition(db, maps, session, step, args[step.id] ?? "");
      }
      lastFailure = "";
    } catch (err) {
      // Every 3 s while it lasts: a run of these would push real problems out of a bug report
      const failure = String(err);
      if (failure !== lastFailure) logger.warn("[ShellPromotion] Tick failed:", err);
      lastFailure = failure;
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void trackTask("shell promotion", tick), POLL_MS);
  timer.unref?.();
  return () => clearInterval(timer);
}
