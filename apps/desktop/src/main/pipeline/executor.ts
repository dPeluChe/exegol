import type {
  AgentCliType,
  PipelineRun,
  PipelineStepResult,
  PipelineTemplate,
} from "@exegol/shared";
import type Database from "libsql";
import { getAgentManager } from "../agents/manager";
import { getProviderRegistry } from "../agents/registry";
import { prepareNewWorktree } from "../agents/worktrees";
import {
  createAgent,
  createPipelineRun,
  getAgent,
  getPipelineRun,
  getPipelineTemplate,
  getProject,
  recoverStalePipelineRuns,
  updatePipelineRun,
} from "../db/queries";
import { logger } from "../lib/logger";
import { getPtyHost } from "../terminal/pty-host";
import { buildStepPrompt, getPreviousOutput, getRetryFeedback } from "./context";
import { handleEvaluatorStep } from "./evaluator-step-handler";
import { prepareStepSnapshot } from "./oplog-snapshots";
import { broadcastPipelineStatus, captureGitDiff, captureTree, now } from "./pipeline-helpers";
import {
  forgetStepAgent,
  handleStepComplete,
  type StepHandlerDeps,
  startIdleMonitor,
} from "./pipeline-step-handler";
import { cleanupPipelineWorktree, createPipelineWorktree } from "./pipeline-worktree";
import { RunTurns } from "./run-turns";
import { assertTransition } from "./state-machine";

export { checkGitSync } from "./pipeline-helpers";

// ─── Singleton ─────────────────────────────────────────────────────────────

let instance: PipelineExecutor | null = null;

export function getPipelineExecutor(): PipelineExecutor {
  if (!instance) {
    instance = new PipelineExecutor();
  }
  return instance;
}

// ─── PipelineExecutor ──────────────────────────────────────────────────────

export class PipelineExecutor {
  private activeAgents: Map<string, string> = new Map();
  private turns = new RunTurns();
  /** Agents whose spawn has not returned: a stop then would find nothing to stop */
  private starting: Map<string, Promise<void>> = new Map();
  /** Agents being stopped, and those that did not stop: their exit is not the step's result */
  private stopping: Map<string, Promise<boolean>> = new Map();
  private refused: Set<string> = new Set();
  private idleTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();
  /** T129 — prepared (uncommitted) oplog snapshot tree, keyed by agent id. */
  private pendingSnapshots: Map<string, string> = new Map();

  private getStepDeps(): StepHandlerDeps {
    return {
      activeAgents: this.activeAgents,
      turns: this.turns,
      idleTimers: this.idleTimers,
      pendingSnapshots: this.pendingSnapshots,
      advanceStep: (db, runId, stepIndex, template) =>
        this.advanceStep(db, runId, stepIndex, template),
      completeRun: (db, run) => this.completeRun(db, run),
      pauseRun: (db, runId, reason) => this.pauseRun(db, runId, reason),
    };
  }

  async startRun(
    db: Database.Database,
    templateId: string,
    projectId: string,
    task: string,
    maxIterations = 5,
    useWorktree = true,
  ): Promise<PipelineRun> {
    const template = getPipelineTemplate(db, templateId);
    if (!template) throw new Error(`Pipeline template ${templateId} not found`);

    const worktree = useWorktree ? createPipelineWorktree(db, projectId, task) : null;
    const worktreePath = worktree?.path ?? null;

    const run = createPipelineRun(db, {
      templateId,
      projectId,
      originalTask: task,
      maxIterations,
      worktreePath,
    });

    const project = getProject(db, projectId);
    const evidencePath = worktreePath ?? project?.path ?? null;
    if (evidencePath) {
      const baseRevision = `refs/exegol/pipelines/${run.id}/base`;
      try {
        await captureTree(evidencePath, baseRevision);
        updatePipelineRun(db, run.id, { evidencePath, baseRevision });
      } catch (err) {
        updatePipelineRun(db, run.id, { evidencePath });
        this.pauseRun(
          db,
          run.id,
          "Cannot capture pipeline baseline; start a new run after fixing Git.",
        );
        logger.warn("[Pipeline] Baseline capture failed:", err);
        return getPipelineRun(db, run.id) ?? run;
      }
    }
    if (worktree && project) {
      const { path, branchName } = worktree;
      await prepareNewWorktree(db, projectId, project.path, path, branchName).done;
    }

    // Paused while it was being prepared: Resume starts it
    const prepared = getPipelineRun(db, run.id);
    if (prepared?.status !== "pending") return prepared ?? run;

    logger.info("[Pipeline] Starting run:", { runId: run.id, template: template.name });

    await this.advanceStep(db, run.id, 0, template);
    return getPipelineRun(db, run.id) ?? run;
  }

  async advanceStep(
    db: Database.Database,
    runId: string,
    stepIndex: number,
    template?: PipelineTemplate,
  ): Promise<void> {
    const run = getPipelineRun(db, runId);
    if (!run) throw new Error(`Pipeline run ${runId} not found`);

    if (!template) {
      template = getPipelineTemplate(db, run.templateId) ?? undefined;
      if (!template) throw new Error(`Pipeline template ${run.templateId} not found`);
    }

    const stepDef = template.steps[stepIndex];
    if (!stepDef) {
      this.completeRun(db, run);
      return;
    }

    const startedAt = run.startedAt ?? now();
    if (!assertTransition(run.status, "running")) return;
    updatePipelineRun(db, runId, {
      status: "running",
      currentStepIndex: stepIndex,
      startedAt,
    });
    const mine = this.turns.take(db, runId);

    const evidencePath = run.evidencePath ?? run.worktreePath;
    const diff = evidencePath ? await captureGitDiff(evidencePath, run.baseRevision) : "";
    if (!mine()) return;

    // T88v2 — evaluator gates resolve synchronously (judge calls, no spawned
    // agent), so they route to their own handler instead of the agent flow.
    if (stepDef.evaluator) {
      const deps = this.getStepDeps();
      await handleEvaluatorStep(deps, db, runId, stepIndex, stepDef, template, diff, mine);
      return;
    }

    const stepResult: PipelineStepResult = {
      stepIndex,
      iteration: run.iterationCount,
      agentId: null,
      status: "running",
      exitCode: null,
      outputSummary: "",
      diffSummary: "",
      startedAt: now(),
      completedAt: null,
    };

    const previousOutput = getPreviousOutput(run.stepResults);
    const retryFeedback = getRetryFeedback(run.stepResults);
    const isLastStep = stepIndex === template.steps.length - 1;
    const prompt = buildStepPrompt(stepDef, {
      task: run.originalTask,
      diff,
      previousOutput,
      iteration: run.iterationCount,
      isLastStep,
      retryFeedback,
    });

    if (evidencePath) {
      const baseRevision = `refs/exegol/pipelines/${run.id}/steps/${run.stepResults.length}`;
      try {
        await captureTree(evidencePath, baseRevision);
        stepResult.baseRevision = baseRevision;
      } catch (err) {
        logger.warn("[Pipeline] Step baseline capture failed:", err);
        if (!mine()) return;
        this.pauseRun(db, runId, "Cannot capture step baseline; check Git before resuming.");
        return;
      }
      if (!mine()) return;
    }

    const agent = createAgent(db, {
      projectId: run.projectId,
      cliType: stepDef.cliType as AgentCliType,
      taskDescription: prompt,
      cwdOverride: evidencePath ?? undefined,
      accessMode: stepDef.accessMode,
    });

    stepResult.agentId = agent.id;

    const updatedResults = [...run.stepResults, stepResult];
    updatePipelineRun(db, runId, { stepResults: updatedResults });

    const snapshotTreeSha = prepareStepSnapshot(run.worktreePath);
    if (snapshotTreeSha) this.pendingSnapshots.set(agent.id, snapshotTreeSha);

    this.attachStepAgent(db, run.id, run.projectId, stepIndex, agent.id, template);
    const manager = getAgentManager();

    const registry = getProviderRegistry();
    const provider = registry.get(stepDef.cliType);

    try {
      const spawned = manager.spawn(db, agent, {
        projectId: run.projectId,
        cliType: stepDef.cliType as AgentCliType,
        taskDescription: prompt,
        cwdOverride: evidencePath ?? undefined,
        accessMode: stepDef.accessMode,
        // Pipeline steps run unattended, so they cannot answer a permission
        // prompt. This used to push the flag onto the SHARED registry provider
        // and strip it in `finally` — two concurrent spawns could remove each
        // other's flag. The per-spawn override (T161) is the same intent
        // without the global mutation.
        yolo: true,
      });
      const settled = spawned.catch(() => {}).finally(() => this.starting.delete(agent.id));
      this.starting.set(agent.id, settled);
      await spawned;
    } catch (err) {
      logger.error("[Pipeline] Failed to spawn agent for step:", err);
      // Paused or cancelled meanwhile: that decides the run, not this failure
      if (this.stopping.has(agent.id)) return;
      handleStepComplete(this.getStepDeps(), db, runId, stepIndex, agent.id, 1, template);
      // No PTY, so no exit would ever remove an idle monitor's data listener and timer
      return;
    }

    const idleSeconds = provider?.capabilities?.pipelineIdleCloseSeconds ?? 0;
    if (idleSeconds > 0) {
      startIdleMonitor(this.idleTimers, agent.id, idleSeconds);
    }
  }

  private completeRun(db: Database.Database, run: PipelineRun): void {
    if (!assertTransition(run.status, "completed")) return;
    updatePipelineRun(db, run.id, {
      status: "completed",
      completedAt: now(),
    });

    void cleanupPipelineWorktree(db, run);

    broadcastPipelineStatus({
      runId: run.id,
      projectId: run.projectId,
      status: "completed",
      currentStepIndex: run.currentStepIndex,
      stepLabel: null,
      timestamp: Date.now(),
    });

    logger.info("[Pipeline] Run completed:", { runId: run.id });
  }

  /** Paused at once; false later when its agent did not stop and the run goes on */
  pauseRun(db: Database.Database, runId: string, reason?: string): Promise<boolean> {
    const run = getPipelineRun(db, runId);
    if (!run) return Promise.resolve(true);
    if (!assertTransition(run.status, "paused")) return Promise.resolve(true);

    const activeAgentId = this.activeAgents.get(runId);
    const stopped = activeAgentId
      ? this.stopStepAgent(db, runId, activeAgentId).then((gone) => {
          if (!gone) this.unpause(db, runId);
          return gone;
        })
      : Promise.resolve(true);

    updatePipelineRun(db, runId, { status: "paused" });

    broadcastPipelineStatus({
      runId,
      projectId: run.projectId,
      status: "paused",
      currentStepIndex: run.currentStepIndex,
      stepLabel: reason ?? null,
      timestamp: Date.now(),
    });

    logger.info("[Pipeline] Run paused:", { runId, reason });
    return stopped;
  }

  /** Whether the step's agent is gone. `AgentManager.stop` gives up after a few seconds and returns
   *  with it still alive: then the run keeps it, and Pause or Cancel can be tried again */
  private stopStepAgent(db: Database.Database, runId: string, agentId: string): Promise<boolean> {
    const current = this.stopping.get(agentId);
    if (current) return current;
    this.refused.delete(agentId);
    let settle: (gone: boolean) => void = () => {};
    const attempt = new Promise<boolean>((resolve) => {
      settle = resolve;
    });
    // Before the stop: an exit can arrive inside it
    this.stopping.set(agentId, attempt);
    void (this.starting.get(agentId) ?? Promise.resolve())
      .then(() => getAgentManager().stop(db, agentId))
      .catch((err) => logger.warn("[Pipeline] Stopping the step's agent failed:", err))
      .then(() => {
        this.stopping.delete(agentId);
        const gone = !getPtyHost().isAlive(agentId);
        if (gone) forgetStepAgent(this.getStepDeps(), runId, agentId);
        else {
          this.refused.add(agentId);
          logger.warn("[Pipeline] The step's agent did not stop:", { runId, agentId });
        }
        settle(gone);
      });
    return attempt;
  }

  /** An agent that would not stop went later: the pause the person asked for, and a step that Resume
   *  runs again, whatever its exit said */
  private pauseAfterAll(db: Database.Database, runId: string, agentId: string): void {
    const run = getPipelineRun(db, runId);
    if (!run) return;
    const stepResults = run.stepResults.map((r) =>
      r.agentId === agentId ? { ...r, status: "skipped" as const, completedAt: now() } : r,
    );
    updatePipelineRun(db, runId, { stepResults });
    void this.pauseRun(db, runId, "Its agent stopped after you asked: Resume repeats the step");
  }

  /** A pause whose agent did not stop: the run shows what is true, an agent still working */
  private unpause(db: Database.Database, runId: string): void {
    const run = getPipelineRun(db, runId);
    if (run?.status !== "paused") return;
    updatePipelineRun(db, runId, { status: "running" });
    broadcastPipelineStatus({
      runId,
      projectId: run.projectId,
      status: "running",
      currentStepIndex: run.currentStepIndex,
      stepLabel: "its agent did not stop",
      timestamp: Date.now(),
    });
  }

  /** The step's agent is this run's: track it, announce it, and judge its exit */
  private attachStepAgent(
    db: Database.Database,
    runId: string,
    projectId: string,
    stepIndex: number,
    agentId: string,
    template: PipelineTemplate,
  ): void {
    this.activeAgents.set(runId, agentId);
    broadcastPipelineStatus({
      runId,
      projectId,
      status: "running",
      currentStepIndex: stepIndex,
      stepLabel: template.steps[stepIndex]?.label ?? null,
      timestamp: Date.now(),
    });
    getAgentManager().onAgentComplete(agentId, (exitCode) => {
      const current = this.activeAgents.get(runId) === agentId;
      if (!current || this.stopping.has(agentId) || this.refused.has(agentId)) {
        forgetStepAgent(this.getStepDeps(), runId, agentId);
        if (this.refused.delete(agentId)) this.pauseAfterAll(db, runId, agentId);
        return;
      }
      handleStepComplete(this.getStepDeps(), db, runId, stepIndex, agentId, exitCode, template);
    });
  }

  async resumeRun(db: Database.Database, runId: string): Promise<void> {
    // Resumed while its agent is still going away: re-attaching would judge that exit as the step's
    const leaving = this.stopping.get(this.activeAgents.get(runId) ?? "");
    if (leaving && !(await leaving)) {
      throw new Error("The step's agent did not stop, so the run was not paused");
    }
    const run = getPipelineRun(db, runId);
    if (!run || run.status !== "paused") {
      throw new Error(`Pipeline run ${runId} is not paused`);
    }

    if (!run.baseRevision) throw new Error("Pipeline has no Git baseline; start a new run.");

    const template = getPipelineTemplate(db, run.templateId);
    if (!template) throw new Error(`Pipeline template ${run.templateId} not found`);

    // A restart pauses running runs, but the step's agent lives on in the
    // sidecar; only its completion hook died with the old process. Spawning the
    // step again ran two agents on one worktree (and threw away a finished one).
    const current = run.stepResults.at(-1);
    if (
      current?.status === "running" &&
      current.stepIndex === run.currentStepIndex &&
      current.agentId
    ) {
      const { agentId, stepIndex } = current;
      const finished = getAgent(db, agentId)?.status;
      const alive = getPtyHost().isAlive(agentId);
      // Asked to stop with nobody listening for its exit (after a restart): that exit is no result
      const interrupted = this.refused.delete(agentId);
      if (alive || (!interrupted && (finished === "completed" || finished === "failed"))) {
        if (!assertTransition(run.status, "running")) return;
        updatePipelineRun(db, runId, { status: "running" });
        if (alive) {
          this.turns.take(db, runId);
          this.attachStepAgent(db, runId, run.projectId, stepIndex, agentId, template);
          logger.info("[Pipeline] Resumed by re-attaching to the step's live agent:", {
            runId,
            agentId,
          });
        } else {
          // It finished while the app was closed: judge that result, don't redo the step
          this.activeAgents.set(runId, agentId);
          const exitCode = finished === "completed" ? 0 : 1;
          handleStepComplete(this.getStepDeps(), db, runId, stepIndex, agentId, exitCode, template);
        }
        return;
      }
    }

    await this.advanceStep(db, runId, run.currentStepIndex, template);
  }

  async cancelRun(db: Database.Database, runId: string): Promise<void> {
    const run = getPipelineRun(db, runId);
    if (!run) return;
    if (!assertTransition(run.status, "cancelled")) return;

    // After a restart nobody tracks the step's agent, and it can still be working
    const current = run.stepResults.at(-1);
    const left = current?.status === "running" ? current.agentId : null;
    const activeAgentId =
      this.activeAgents.get(runId) ?? (left && getPtyHost().isAlive(left) ? left : null);
    if (activeAgentId && !(await this.stopStepAgent(db, runId, activeAgentId))) {
      throw new Error("The step's agent did not stop, so the run was not cancelled. Try again");
    }

    const updatedResults = run.stepResults.map((r) =>
      r.status === "pending" || r.status === "running"
        ? { ...r, status: "skipped" as const, completedAt: now() }
        : r,
    );

    updatePipelineRun(db, runId, {
      status: "cancelled",
      stepResults: updatedResults,
      completedAt: now(),
    });

    await cleanupPipelineWorktree(db, run);

    broadcastPipelineStatus({
      runId,
      projectId: run.projectId,
      status: "cancelled",
      currentStepIndex: run.currentStepIndex,
      stepLabel: null,
      timestamp: Date.now(),
    });

    logger.info("[Pipeline] Run cancelled:", { runId });
  }

  recoverOnStartup(db: Database.Database): void {
    const count = recoverStalePipelineRuns(db);
    if (count > 0) {
      logger.info(`[Pipeline] Recovered ${count} stale pipeline runs (set to paused)`);
    }
  }
}
