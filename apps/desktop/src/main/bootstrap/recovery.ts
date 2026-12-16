import { addLost, bindLostStore, restoreLost } from "../agents/lost-sessions";
import { getAgentManager } from "../agents/manager";
import { getDb } from "../db/client";
import { recoverStaleAgents } from "../db/queries";
import { markStaleQueuedUndeliverable } from "../db/queries/messages";
import { broadcast } from "../lib/event-bus";
import { logger } from "../lib/logger";
import { getPtyHost } from "../terminal/pty-host";
import {
  ensureSidecar,
  isProcessAlive,
  previousSidecarGone,
  waitForExit,
} from "../terminal/pty-sidecar-discovery";
import { settleAllReattach } from "../terminal/reattach-gate";
import { lostAtStartup } from "../terminal/sidecar-loss";
import { successorSidecar } from "../terminal/sidecar-reconnect";
import {
  type CrashContext,
  countReasons,
  crashReason,
  writeReplacedInventory,
} from "./sidecar-replacement";

// Background: stale data cleanup (not needed before first paint)
export function cleanupStaleData(): void {
  try {
    // T181: agent sessions are NO LONGER deleted here. This used to drop every
    // completed/failed/stopped session older than a day and every crashed one
    // older than an hour — and the DELETE cascades into agent_scores,
    // token_usage, oplog and host_metrics, so the score, the spend and the
    // operation log went with it. That is exactly what Project › History
    // answers from; purging it silently at startup meant "what have I run on
    // this repo" could never be answered past a day.
    //
    // Shells stay ephemeral: no task, no score, no memory (they bypass all of
    // it by design), so they are terminal tabs rather than sessions. Only ENDED
    // ones go: this ran before the sidecar was even queried, deleted a live
    // shell's row, and the orphan sweep then killed its PTY (a `pnpm dev` died
    // on every app restart). Live ones reattach; dead ones are marked crashed
    // and their pane opens a fresh shell, then drops the row.
    const shellCleanup = getDb()
      .prepare(
        "DELETE FROM agents WHERE cli_type = 'shell' AND status IN ('completed', 'failed', 'stopped', 'crashed') AND suspended_at IS NULL",
      )
      .run();
    if (shellCleanup.changes > 0) {
      logger.info(`[Startup] Cleaned ${shellCleanup.changes} shell terminal(s)`);
    }
  } catch (err) {
    logger.warn("[Startup] Could not clean shell terminals:", err);
  }
}

/** The sidecar stopped under the running app: a fresh one for the resumes, then the renderer
 *  takes the lost list again */
async function reconnectAfterLoss(reason: string): Promise<void> {
  try {
    const oldPid = getPtyHost().getSidecarClient()?.pid ?? null;
    const client = await successorSidecar({ oldPid, waitForExit, isProcessAlive, ensureSidecar });
    if (!client) throw new Error(`pid ${oldPid} is still the only sidecar`);
    getPtyHost().connectToSidecar(client);
    logger.info(
      `[Sidecar] reconnected to pid ${client.pid} after pid ${oldPid} stopped (${reason})`,
    );
  } catch (err) {
    logger.warn("[Sidecar] no new sidecar after the stop, sessions resume in legacy mode:", err);
  }
  broadcast("agent:sessions-lost", { reason });
}

// Background: sidecar connection + agent recovery (non-blocking)
export async function runStartupRecovery(): Promise<void> {
  // Before anything can throw: a sidecar lost later in this run is still saved
  bindLostStore(getDb());
  // Snapshot of DB agents at startup — helps diagnose recovery issues
  try {
    const db = getDb();
    const preRecoveryStats = db
      .prepare("SELECT status, COUNT(*) as count FROM agents GROUP BY status")
      .all() as Array<{ status: string; count: number }>;
    if (preRecoveryStats.length > 0) {
      logger.info(
        `[Startup] DB agent counts pre-recovery: ${preRecoveryStats
          .map((r) => `${r.status}=${r.count}`)
          .join(", ")}`,
      );
    }
  } catch (err) {
    logger.warn("[Startup] Could not snapshot DB agents:", err);
  }

  // T170.1: before ANY queue can exist again. The in-memory queue died with the
  // process, so a message still marked queued was never going to arrive — the
  // sender gets an answer instead of waiting on something that exists nowhere.
  try {
    const stranded = markStaleQueuedUndeliverable(getDb());
    if (stranded > 0) {
      logger.info(`[Recovery] ${stranded} queued message(s) marked undeliverable`);
    }
  } catch (err) {
    logger.warn("[Recovery] Could not sweep stranded messages:", err);
  }

  const recoveryStarted = Date.now();
  // Per stage, so a block during recovery points at the stage that ran it
  const stages: string[] = [];
  let stageStart = recoveryStarted;
  const stage = (name: string) => {
    const now = Date.now();
    stages.push(`${name} ${now - stageStart}ms`);
    stageStart = now;
  };
  const replaced = new Set<string>();
  let aliveSessionIds: string[] = [];
  let sidecarConnected = false;
  /** -1: unknown (old sidecar, or none): never read as "every session was lost" */
  let sidecarSessionTotal = -1;
  const previousGone = previousSidecarGone();
  try {
    const sidecarClient = await ensureSidecar((r) => {
      for (const id of r.liveSessionIds) replaced.add(id);
      writeReplacedInventory(getDb(), r);
    });
    getPtyHost().connectToSidecar(sidecarClient);
    getPtyHost().onSidecarLost(reconnectAfterLoss);
    sidecarConnected = true;
  } catch (err) {
    logger.warn("[Startup] PTY sidecar unavailable, using legacy subprocess mode:", err);
  }
  stage("connect");

  // Query sessions AFTER connection succeeded, with a separate try/catch so
  // a listInfo failure (e.g., older sidecar missing the RPC) doesn't cause
  // us to abandon the connected sidecar and fall back to legacy subprocess.
  if (sidecarConnected) {
    try {
      const sessionInfo = await getPtyHost().listSidecarSessionsInfo();
      sidecarSessionTotal = sessionInfo.length;
      aliveSessionIds = sessionInfo.filter((s) => s.alive).map((s) => s.id);
      const deadInfo = sessionInfo.filter((s) => !s.alive);
      logger.info(
        `[Startup] Sidecar connected — ${sessionInfo.length} total, ${aliveSessionIds.length} alive, ${deadInfo.length} dead`,
      );
      if (aliveSessionIds.length > 0) {
        logger.info(`[Startup] Alive sidecar sessions: ${aliveSessionIds.join(", ")}`);
      }
      if (deadInfo.length > 0) {
        const line = `[Startup] Dead sidecar sessions (in 60s grace period): ${deadInfo
          .map((s) => `${s.id}(exit=${s.exitCode ?? "?"}/sig=${s.signal ?? "?"})`)
          .join(", ")}`;
        // Exit 0 is a session that ended; anything else stays visible in bug reports
        if (deadInfo.every((s) => s.exitCode === 0 && !s.signal)) logger.info(line);
        else logger.warn(line);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("Unknown method")) {
        // Running against an older sidecar that doesn't have session.listInfo.
        // Fall back to session.list and treat all returned ids as alive.
        // Dead-session detection is lost for this run, but the sidecar stays
        // connected and new spawns work normally. The next restart will
        // reuse the new sidecar (version bump in pty-sidecar-protocol.ts
        // triggers a shutdown + respawn via ensureSidecar).
        logger.warn(
          "[Startup] Old sidecar detected (no session.listInfo). Dead-session detection disabled for this run — restart the app to auto-upgrade.",
        );
        try {
          aliveSessionIds = await getPtyHost().listSidecarSessions();
          logger.info(
            `[Startup] Fallback sidecar list — ${aliveSessionIds.length} session(s): ${aliveSessionIds.join(", ")}`,
          );
        } catch (fallbackErr) {
          logger.error("[Startup] Sidecar fallback listing failed:", fallbackErr);
        }
      } else {
        logger.error("[Startup] Sidecar listInfo failed:", err);
      }
    }
  }
  stage("list");
  let crashedIds: string[] = [];
  try {
    // Only agents that are ACTUALLY alive get skipped from the crash sweep.
    // Dead sidecar sessions (session map still populated during grace period
    // but PTY exited) fall through to recoverStaleAgents so they're marked
    // as crashed instead of sitting in DB as "running" with no live process.
    let aliveSkipIds = new Set<string>();
    let orphans = 0;
    const why: CrashContext = {
      replaced,
      dead: new Set(),
      failed: new Set(),
      sidecarConnected,
      sidecarSessionTotal,
    };
    if (aliveSessionIds.length > 0) {
      const result = await getAgentManager().reattachSidecarAgents(getDb(), aliveSessionIds);
      stage("reattach");
      aliveSkipIds = result.aliveIds;
      why.dead = result.deadIds;
      why.failed = result.failedIds;
      logger.info(
        `[Startup] Reattach result: alive=${result.reattached}, dead=${result.deadIds.size}, failed=${result.failedIds.size}`,
      );
      if (result.deadIds.size > 0) {
        logger.warn(
          `[Startup] Dead sidecar sessions (will be marked crashed): ${Array.from(result.deadIds).join(", ")}`,
        );
      }
      if (result.failedIds.size > 0) {
        logger.warn(
          `[Startup] Failed reattach attempts (will be marked crashed): ${Array.from(result.failedIds).join(", ")}`,
        );
      }
      // Verify round 3: sidecar sessions whose DB agent is gone/terminal
      // (closed tabs) survived forever as zombies — 6 alive vs 3 real
      // agents observed. Kill anything the reattach didn't claim.
      const ptyHost = getPtyHost();
      for (const sessionId of aliveSessionIds) {
        if (result.aliveIds.has(sessionId) || result.deadIds.has(sessionId)) continue;
        try {
          ptyHost.killUnclaimed(sessionId);
          orphans++;
          logger.info(`[Startup] Killed orphan sidecar session ${sessionId} (no live DB agent)`);
        } catch {
          /* non-fatal */
        }
      }
    }
    stage("orphan kills sent");
    const recovery = recoverStaleAgents(getDb(), aliveSkipIds, (id) => crashReason(id, why));
    stage("sweep");
    crashedIds = recovery.crashedIds;
    logger.info(
      `[Recovery] done in ${Date.now() - recoveryStarted}ms: ${recovery.alive} reattached, ${recovery.crashed} crashed${recovery.crashed > 0 ? ` (${countReasons(recovery.reasons)})` : ""}, ${orphans} orphan session(s) killed (${stages.join(", ")})`,
    );
    restoreLost(getDb());
    // An empty sidecar, or none after the old one died (reboot), lost every session at once:
    // bring them back in their panes
    if (
      lostAtStartup(sidecarSessionTotal, sidecarConnected, previousGone) &&
      recovery.crashedIds.length > 0
    ) {
      addLost(
        recovery.crashedIds.map((id) => ({ id, lastActiveAt: recovery.lastActive.get(id) ?? 0 })),
      );
      logger.info(
        `[Startup] ${recovery.crashedIds.length} session(s) lost with the sidecar${sidecarConnected ? "" : " (none came up)"}: offered for auto-resume`,
      );
    }

    // Final snapshot after recovery — verify nothing is stuck
    try {
      const postStats = getDb()
        .prepare("SELECT status, COUNT(*) as count FROM agents GROUP BY status")
        .all() as Array<{ status: string; count: number }>;
      logger.info(
        `[Startup] DB agent counts post-recovery: ${postStats
          .map((r) => `${r.status}=${r.count}`)
          .join(", ")}`,
      );
    } catch {
      /* non-fatal */
    }
  } catch (err) {
    logger.error("[Startup] Agent recovery failed (non-fatal):", err);
  } finally {
    settleAllReattach(crashedIds);
  }
}
