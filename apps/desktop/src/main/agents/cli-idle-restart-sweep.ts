import { userInfo } from "node:os";
import type Database from "libsql";
import { setAgentSuspended } from "../db/queries/agents";
import { getAppSettings } from "../db/queries/settings";
import { broadcast } from "../lib/event-bus";
import { logger } from "../lib/logger";
import { trackTask } from "../lib/main-stalls";
import { untilQuit } from "../lib/until-quit";
import { knownClaudeServers } from "../mcp/claude-servers";
import { cliUpdateStatus } from "../system/cli-versions";
import { listTcpListeners } from "../system/ports";
import type { ProcRow } from "../system/shell-clis";
import { readProcessTable } from "../system/shell-clis";
import { getPtyHost } from "../terminal/pty-host";
import { isShownNow } from "../terminal/pty-visibility";
import { hasUnsentText, holdsDelivery, queuedFor } from "./agent-message-queue";
import { cliJobs, idleOnOldCli, type RestartContext, restartBlocker } from "./cli-idle-restart";
import { listFollowUps } from "./follow-up-queue";
import { idleExemptReported } from "./idle-exempt";
import { agentBusy, lastActiveAt } from "./idle-suspend";
import { freshContext, type LiveRow, liveSessions } from "./idle-suspend-sweep";
import { getAgentManager } from "./manager";
import { getProviderRegistry } from "./registry";

const SWEEP_MS = 3 * 60_000;
/** A few per sweep: each restart starts a CLI, and dozens at once would load the machine */
const PER_SWEEP = 3;
/** The renderer drops a request when the session got busy: ask again later, not every sweep */
const ASK_AGAIN_MS = 30 * 60_000;
/** Views report what they show only once mounted: until then "not shown" proves nothing */
const STARTUP_GRACE_MS = 10 * 60_000;
const startedAt = Date.now();

const asked = new Map<string, number>();
const skipLogged = new Map<string, string>();
let timer: ReturnType<typeof setInterval> | null = null;
let busy = false;

function forgetEnded(liveIds: Set<string>): void {
  for (const map of [asked, skipLogged]) {
    for (const id of map.keys()) if (!liveIds.has(id)) map.delete(id);
  }
}

export async function sweepCliIdleRestarts(db: Database.Database): Promise<void> {
  const minutes = getAppSettings(db).cliIdleRestartMinutes;
  const host = getPtyHost();
  const live = liveSessions(db).filter((s) => host.isAlive(s.id));
  forgetEnded(new Set(live.map((s) => s.id)));
  if (!minutes || !idleExemptReported()) return;

  if (Date.now() - startedAt < STARTUP_GRACE_MS) return;

  const ctx = restartContext(minutes);
  const now = ctx.now;
  // The cheap test first: only sessions idle long enough cost a version read
  const idle = live.filter(
    (s) =>
      s.cliType !== "shell" &&
      !s.launchedInShell &&
      now - lastActiveAt(s, ctx) >= minutes * 60_000 &&
      now - (asked.get(s.id) ?? 0) >= ASK_AGAIN_MS,
  );
  if (idle.length === 0) return;
  const statuses = new Map(
    (await cliUpdateStatus([...new Set(idle.map((s) => s.cliType))])).map((x) => [x.cliType, x]),
  );

  const ready: { s: LiveRow; idleMs: number; to: string | null }[] = [];
  for (const s of idle) {
    const status = statuses.get(s.cliType);
    const idleMs = idleOnOldCli(s, ctx, status);
    if (idleMs === null) continue;
    const reason = restartBlocker(s, ctx);
    if (reason === null) ready.push({ s, idleMs, to: status?.installed ?? null });
    else if (skipLogged.get(s.id) !== reason) {
      skipLogged.set(s.id, reason);
      logger.info(`[CliIdleRestart] ${s.id} ${s.cliType} -> skipped (${reason})`);
    }
  }
  if (ready.length === 0) return;
  ready.sort((a, b) => b.idleMs - a.idleMs);

  // A dev server or job in its terminal would die with the CLI: any doubt keeps the session
  const rows = await readProcessTable().catch(() => []);
  const listening = await listTcpListeners(String(userInfo().uid), true)
    .then((l) => new Set(l.map((x) => x.pid)))
    .catch(() => null);
  let sent = 0;
  for (const { s, idleMs, to } of ready) {
    if (sent >= PER_SWEEP) break;
    const pid = host.getPid(s.id) ?? s.pid;
    if (
      rows.length === 0 ||
      !pid ||
      !listening ||
      (await workInTerminal(s, pid, rows, listening))
    ) {
      if (skipLogged.get(s.id) !== "busy") {
        skipLogged.set(s.id, "busy");
        logger.info(`[CliIdleRestart] ${s.id} ${s.cliType} -> skipped (busy)`);
      }
      continue;
    }
    // The reads above took time: the person may have opened or typed in it since
    const fresh = stillReady(db, s.id, minutes, statuses.get(s.cliType));
    if (fresh !== null) {
      logger.info(`[CliIdleRestart] ${s.id} ${s.cliType} -> skipped (${fresh})`);
      continue;
    }
    asked.set(s.id, now);
    skipLogged.delete(s.id);
    sent++;
    broadcast("agent:cli-idle-restart", { agentId: s.id });
    logger.info(
      `[CliIdleRestart] ${s.id} ${s.cliType} ${s.cliVersion ?? "?"} -> ${to ?? "?"}, idle ${Math.floor(idleMs / 60_000)}m -> requested`,
    );
  }
}

function restartContext(minutes: number): RestartContext {
  const registry = getProviderRegistry();
  return {
    ...freshContext(0),
    minutes,
    shown: isShownNow,
    holds: (id) =>
      holdsDelivery(id) ||
      hasUnsentText(id) ||
      queuedFor(id).length > 0 ||
      listFollowUps(id).length > 0,
    resumable: (cliType) => !!registry.get(cliType)?.capabilities?.supportsResume,
  };
}

/** Synchronous re-read right before the push: null when it may still restart */
function stillReady(
  db: Database.Database,
  id: string,
  minutes: number,
  status: Parameters<typeof idleOnOldCli>[2],
): string | null {
  const [s] = liveSessions(db, id);
  if (!s || !getPtyHost().isAlive(id)) return "ended";
  const ctx = restartContext(minutes);
  if (idleOnOldCli(s, ctx, status) === null) return "active again";
  return restartBlocker(s, ctx);
}

/** A dev server, or any job the CLI started that is not an MCP server or Exegol's bridge, dies
 *  with the CLI */
async function workInTerminal(
  s: LiveRow,
  pid: number,
  rows: ProcRow[],
  listening: ReadonlySet<number>,
): Promise<boolean> {
  if (agentBusy(pid, rows, listening, s.cliType)) return true;
  const known = await knownClaudeServers(s.projectPath).catch(() => []);
  return (cliJobs(pid, rows, known, s.cliType)?.length ?? 1) > 0;
}

/** The renderer's suspend for an idle restart: rechecked and marked suspended with no await in
 *  between, so neither the person nor the idle-suspend sweep can slip in after the check */
export async function suspendForIdleRestart(db: Database.Database, id: string): Promise<boolean> {
  const minutes = getAppSettings(db).cliIdleRestartMinutes;
  const [row] = liveSessions(db, id);
  if (!minutes || !row) return false;
  const [status] = await cliUpdateStatus([row.cliType]);
  const reason = stillReady(db, id, minutes, status);
  if (reason !== null) {
    logger.info(`[CliIdleRestart] ${id} ${row.cliType} -> skipped at suspend (${reason})`);
    return false;
  }
  setAgentSuspended(db, id, Math.floor(Date.now() / 1000), "update");
  await getAgentManager().stop(db, id);
  return true;
}

export function startCliIdleRestart(db: Database.Database): void {
  if (timer) return;
  timer = setInterval(() => {
    if (busy) return;
    busy = true;
    trackTask("cli idle restart", () => sweepCliIdleRestarts(db))
      .catch((err) => logger.warn("[CliIdleRestart] sweep failed:", err))
      .finally(() => {
        busy = false;
      });
  }, SWEEP_MS);
  untilQuit(timer);
}
