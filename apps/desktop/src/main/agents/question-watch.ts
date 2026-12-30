import type { AgentStatus, ScreenDialog } from "@exegol/shared";
import type Database from "libsql";
import { logger } from "../lib/logger";
import { trackTask } from "../lib/main-stalls";
import { untilQuit } from "../lib/until-quit";
import { getNotificationBus } from "../notifications/bus";
import { getPtyHost } from "../terminal/pty-host";
import {
  approvalStamp,
  isAgentAwaitingApproval,
  setAgentAwaitingApproval,
} from "./agent-message-queue";
import { lastAgentOutput } from "./agent-message-sweep";
import { questionStep, type Watched } from "./question-step";
import { broadcastAgentStatus } from "./spawn-env";
import { writeAgentStatus } from "./status-writes";

const CHECK_MS = 3_000;
const ANSWERED_STEP = "Working";
const ASKED_STEP = "Waiting for your answer";

type Row = {
  id: string;
  project_id: string;
  cli_type: string;
  status: AgentStatus;
  muted: number | null;
};

const watched = new Map<string, Watched>();

function liveSessions(db: Database.Database): Row[] {
  return db
    .prepare(
      `SELECT id, project_id, cli_type, status, muted FROM agents
       WHERE archived_at IS NULL AND suspended_at IS NULL AND cli_type != 'shell'
         AND status IN ('running', 'idle', 'waiting_input')`,
    )
    .all() as Row[];
}

function push(row: Row, status: AgentStatus, step: string, needsAttention: boolean): void {
  broadcastAgentStatus({
    agentId: row.id,
    projectId: row.project_id,
    status,
    currentStep: step,
    cliType: row.cli_type,
    timestamp: Date.now(),
    needsAttention,
  });
}

function alert(db: Database.Database, row: Row, state: Watched, dialog: ScreenDialog): void {
  const shape = `${dialog.picked ? "picker" : "list"}, ${dialog.options.length} option(s)${dialog.question ? ", a question" : ""}`;
  logger.info(`[QuestionWatch] ${row.id} ${row.cli_type} question on screen (${shape})`);
  // A picker replaced by another keeps the status move of the first
  if (row.status !== "waiting_input") {
    state.movedStatus = true;
    writeAgentStatus(db, row.id, "waiting_input", ASKED_STEP);
  }
  getNotificationBus().emit({
    type: "agent:attention",
    title: "Agent needs your attention",
    body: dialog.question ?? "",
    agentId: row.id,
    projectId: row.project_id,
    at: Date.now(),
  });
  push(row, "waiting_input", ASKED_STEP, true);
  state.stamp = approvalStamp(row.id);
}

/** The flag this watch raised goes with the dialog, also for a session that was already waiting
 *  (a status push alone keeps it there); one a hook raised since stays. The sweep then delivers */
function release(db: Database.Database, row: Row, state: Watched): void {
  const moved = state.movedStatus;
  state.movedStatus = false;
  const own = approvalStamp(row.id) === state.stamp;
  state.stamp = undefined;
  logger.info(`[QuestionWatch] ${row.id} ${row.cli_type} question left the screen`);
  if (!own) return;
  setAgentAwaitingApproval(row.id, false);
  if (moved && row.status === "waiting_input") {
    writeAgentStatus(db, row.id, "running", ANSWERED_STEP);
    push(row, "running", ANSWERED_STEP, false);
  }
}

/** CLIs ask in their own screen, most with no hook for it: the picker itself is the signal.
 *  A permission prompt with a hook already alerted, so it stays out */
export function checkQuestions(db: Database.Database): void {
  const host = getPtyHost();
  const live = liveSessions(db).filter((r) => host.isAlive(r.id));
  const liveIds = new Set(live.map((r) => r.id));
  for (const id of watched.keys()) if (!liveIds.has(id)) watched.delete(id);
  for (const row of live) {
    const state = watched.get(row.id) ?? {};
    watched.set(row.id, state);
    const output = lastAgentOutput(row.id);
    if (output === state.readAt && !state.seen) continue;
    state.readAt = output;
    // A hook's approval alerted by itself; once this watch alerted, the flag is its own
    if (row.muted === 1 || (isAgentAwaitingApproval(row.id) && !state.alerted)) continue;
    const dialog = host.screenDialog(row.id);
    const step = questionStep(state, dialog);
    if (step === "alert" && dialog) alert(db, row, state, dialog);
    if (step === "resolved") release(db, row, state);
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

export function startQuestionWatch(db: Database.Database): void {
  if (timer) return;
  timer = setInterval(() => {
    try {
      trackTask("question watch", () => checkQuestions(db));
    } catch (err) {
      logger.warn("[QuestionWatch] check failed:", err);
    }
  }, CHECK_MS);
  untilQuit(timer);
}
