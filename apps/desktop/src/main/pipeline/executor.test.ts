import type { PipelineStepDef } from "@exegol/shared";
import Database from "libsql";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runMigrations } from "../db/migrations";
import { createPipelineTemplate, createProject, getPipelineRun } from "../db/queries";
import { logger } from "../lib/logger";
import { handleEvaluatorStep } from "./evaluator-step-handler";
import { PipelineExecutor } from "./executor";
import { captureGitDiff, captureTree } from "./pipeline-helpers";

const mocks = vi.hoisted(() => {
  const completionCallbacks = new Map<string, (exitCode: number) => void>();
  const manager = {
    spawn: vi.fn(async () => {}),
    stop: vi.fn(async () => {}),
    onAgentComplete: vi.fn((agentId: string, cb: (exitCode: number) => void) => {
      completionCallbacks.set(agentId, cb);
    }),
    onAgentData: vi.fn(() => () => {}),
  };
  return { completionCallbacks, manager, alive: new Set<string>() };
});

vi.mock("../agents/manager", () => ({ getAgentManager: () => mocks.manager }));
vi.mock("../agents/registry", () => ({
  getProviderRegistry: () => ({
    get: () => ({ args: [], capabilities: { pipelineIdleCloseSeconds: 0 } }),
  }),
}));
vi.mock("../agents/spawn-env", () => ({
  coreRust: null,
  slugifyBranchName: (s: string) => s,
}));
vi.mock("../agents/worktrees", () => ({
  createManagedWorktree: vi.fn(),
  removeManagedWorktree: vi.fn(),
  prepareNewWorktree: vi.fn(() => ({ copied: Promise.resolve(), done: Promise.resolve() })),
}));
vi.mock("../hooks/project-hooks", () => ({ runSetupHook: vi.fn(async () => {}) }));
vi.mock("./oplog-snapshots", () => ({
  prepareStepSnapshot: () => null,
  commitStepSnapshot: vi.fn(),
}));
vi.mock("./evidence", () => ({
  attachStepScore: () => null,
  summarizeStepDiff: vi.fn(async () => null),
}));
vi.mock("./evaluator-step-handler", () => ({ handleEvaluatorStep: vi.fn(async () => {}) }));
vi.mock("../terminal/pty-host", () => ({
  getPtyHost: () => ({ isAlive: (id: string) => mocks.alive.has(id), kill: vi.fn() }),
}));
vi.mock("./pipeline-helpers", () => ({
  broadcastPipelineStatus: vi.fn(),
  captureGitDiff: vi.fn(async () => ""),
  captureTree: vi.fn(async () => "tree"),
  readScrollbackSummary: vi.fn(async () => ""),
  now: () => Math.floor(Date.now() / 1000),
  checkGitSync: vi.fn(),
}));

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}

function lastAgentId(db: Database.Database, runId: string): string {
  const run = getPipelineRun(db, runId);
  const agentId = run?.stepResults.at(-1)?.agentId;
  if (!agentId) throw new Error("no agent spawned for run");
  return agentId;
}

async function completeCurrentStep(
  db: Database.Database,
  runId: string,
  exitCode: number,
): Promise<void> {
  const cb = mocks.completionCallbacks.get(lastAgentId(db, runId));
  if (!cb) throw new Error("no completion callback registered");
  cb(exitCode);
  await settle();
}

describe("PipelineExecutor", () => {
  let db: Database.Database;
  let executor: PipelineExecutor;
  let projectId: string;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  function makeTemplate(steps: PipelineStepDef[]): string {
    return createPipelineTemplate(db, { projectId, name: "tpl", description: "", steps }).id;
  }

  function step(overrides: Partial<PipelineStepDef> = {}): PipelineStepDef {
    return {
      label: "step",
      cliType: "claude-code",
      role: "implement",
      promptTemplate: "do {{task}}",
      ...overrides,
    };
  }

  beforeEach(() => {
    db = new Database(":memory:");
    runMigrations(db);
    projectId = createProject(db, {
      name: "proj",
      path: `/tmp/exegol-test-${Math.random()}`,
      gitRemote: null,
      defaultBranch: "main",
    }).id;
    executor = new PipelineExecutor();
    mocks.completionCallbacks.clear();
    mocks.manager.spawn.mockClear();
    mocks.manager.stop.mockClear();
    warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warnSpy.mockRestore();
  });

  it("holds baseline failures without spawning an agent or inventing a resume baseline", async () => {
    vi.mocked(captureTree).mockRejectedValueOnce(new Error("Git unavailable"));
    const run = await executor.startRun(db, makeTemplate([step()]), projectId, "task", 5, false);
    expect(run.status).toBe("paused");
    expect(run.baseRevision).toBeNull();
    expect(mocks.manager.spawn).not.toHaveBeenCalled();
    await expect(executor.resumeRun(db, run.id)).rejects.toThrow("no Git baseline");
  });

  it("pauses before creating an agent when a step snapshot fails", async () => {
    vi.mocked(captureTree)
      .mockResolvedValueOnce("tree")
      .mockRejectedValueOnce(new Error("index error"));
    const run = await executor.startRun(db, makeTemplate([step()]), projectId, "task", 5, false);
    expect(run.status).toBe("paused");
    expect(run.baseRevision).toBeTruthy();
    expect(run.stepResults).toEqual([]);
    expect(mocks.manager.spawn).not.toHaveBeenCalled();
    expect(db.prepare("SELECT COUNT(*) AS count FROM agents").get()).toMatchObject({ count: 0 });
  });

  it("persists run and step baselines and uses the step baseline on completion", async () => {
    const run = await executor.startRun(db, makeTemplate([step()]), projectId, "task", 5, false);
    expect(run.baseRevision).toBe(`refs/exegol/pipelines/${run.id}/base`);
    expect(run.evidencePath).toBeTruthy();
    const stepBase = run.stepResults[0]?.baseRevision;
    expect(stepBase).toBeTruthy();
    await completeCurrentStep(db, run.id, 0);
    expect(captureGitDiff).toHaveBeenCalledWith(run.evidencePath, stepBase);
  });

  it("runs the valid path: pending → running → step advance → completed", async () => {
    const templateId = makeTemplate([step({ label: "one" }), step({ label: "two" })]);

    const run = await executor.startRun(db, templateId, projectId, "task", 5, false);
    expect(run.status).toBe("running");
    expect(run.currentStepIndex).toBe(0);
    expect(mocks.manager.spawn).toHaveBeenCalledTimes(1);

    await completeCurrentStep(db, run.id, 0);
    let fresh = getPipelineRun(db, run.id);
    expect(fresh?.status).toBe("running");
    expect(fresh?.currentStepIndex).toBe(1);
    expect(mocks.manager.spawn).toHaveBeenCalledTimes(2);

    await completeCurrentStep(db, run.id, 0);
    fresh = getPipelineRun(db, run.id);
    expect(fresh?.status).toBe("completed");
    expect(fresh?.completedAt).not.toBeNull();
    expect(fresh?.stepResults.map((r) => r.status)).toEqual(["completed", "completed"]);
  });

  it("rejects invalid transitions with a warning instead of throwing", async () => {
    const templateId = makeTemplate([step()]);
    const run = await executor.startRun(db, templateId, projectId, "task", 5, false);
    await completeCurrentStep(db, run.id, 0);
    expect(getPipelineRun(db, run.id)?.status).toBe("completed");

    warnSpy.mockClear();
    await expect(executor.cancelRun(db, run.id)).resolves.toBeUndefined();
    expect(getPipelineRun(db, run.id)?.status).toBe("completed");
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("Invalid state transition: completed → cancelled"),
    );

    warnSpy.mockClear();
    executor.pauseRun(db, run.id);
    expect(getPipelineRun(db, run.id)?.status).toBe("completed");
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("Invalid state transition: completed → paused"),
    );
  });

  it("pauses a running step (stopping its agent) and resumes from the same index", async () => {
    const templateId = makeTemplate([step()]);
    const run = await executor.startRun(db, templateId, projectId, "task", 5, false);
    const agentId = lastAgentId(db, run.id);

    await executor.pauseRun(db, run.id, "manual");
    expect(getPipelineRun(db, run.id)?.status).toBe("paused");
    expect(mocks.manager.stop).toHaveBeenCalledWith(db, agentId);

    await executor.resumeRun(db, run.id);
    const fresh = getPipelineRun(db, run.id);
    expect(fresh?.status).toBe("running");
    expect(fresh?.currentStepIndex).toBe(0);
    expect(mocks.manager.spawn).toHaveBeenCalledTimes(2);
  });

  describe("an agent that does not stop", () => {
    /** As `AgentManager.stop`: it resolves after its wait, with the agent alive or not */
    async function startAlive(steps = [step()]) {
      const run = await executor.startRun(db, makeTemplate(steps), projectId, "task", 5, false);
      const agentId = lastAgentId(db, run.id);
      mocks.alive.add(agentId);
      return { id: run.id, agentId, status: () => getPipelineRun(db, run.id)?.status };
    }
    const exit = async (agentId: string, code: number) => {
      mocks.alive.delete(agentId);
      mocks.completionCallbacks.get(agentId)?.(code);
      await settle();
    };
    afterEach(() => mocks.alive.clear());

    it("shows the run as running, and a second Pause reaches it", async () => {
      const run = await startAlive();
      executor.pauseRun(db, run.id);
      await settle();
      expect(run.status()).toBe("running");
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("did not stop"), {
        runId: run.id,
        agentId: run.agentId,
      });

      mocks.manager.stop.mockImplementationOnce(() => exit(run.agentId, 0));
      executor.pauseRun(db, run.id);
      await settle();
      expect(run.status()).toBe("paused");
    });

    it("pauses when it goes later, instead of taking that exit as the step's result", async () => {
      const run = await startAlive([step(), step()]);
      executor.pauseRun(db, run.id);
      await settle();
      await exit(run.agentId, 0);
      expect(run.status()).toBe("paused");
      expect(mocks.manager.spawn).toHaveBeenCalledTimes(1);

      // Interrupted, not done: Resume runs the same step again
      db.prepare("UPDATE agents SET status = 'completed' WHERE id = ?").run(run.agentId);
      await executor.resumeRun(db, run.id);
      expect(getPipelineRun(db, run.id)?.currentStepIndex).toBe(0);
      expect(mocks.manager.spawn).toHaveBeenCalledTimes(2);
    });

    it("is not cancelled after a restart either, when nobody tracks it", async () => {
      const run = await startAlive();
      db.prepare("UPDATE pipeline_runs SET status = 'paused' WHERE id = ?").run(run.id);
      const restarted = new PipelineExecutor();
      await expect(restarted.cancelRun(db, run.id)).rejects.toThrow("did not stop");
      expect(run.status()).toBe("paused");

      // Resumed, it goes on: its end is the step's result again
      await restarted.resumeRun(db, run.id);
      await exit(run.agentId, 0);
      expect(run.status()).toBe("completed");
    });

    it("is not cancelled, and keeps its worktree", async () => {
      const run = await startAlive();
      await expect(executor.cancelRun(db, run.id)).rejects.toThrow("did not stop");
      expect(run.status()).toBe("running");
      expect(getPipelineRun(db, run.id)?.stepResults[0]?.status).toBe("running");
    });

    it("an exit while cancelling does not start the next step", async () => {
      const run = await startAlive([step(), step()]);
      mocks.manager.stop.mockImplementationOnce(() => exit(run.agentId, 0));
      await executor.cancelRun(db, run.id);
      await settle();
      expect(run.status()).toBe("cancelled");
      expect(mocks.manager.spawn).toHaveBeenCalledTimes(1);
    });

    it("resume waits for it to go, then runs the step again", async () => {
      const run = await startAlive();
      let gone = () => {};
      mocks.manager.stop.mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            gone = () => void exit(run.agentId, 143).then(resolve);
          }),
      );
      executor.pauseRun(db, run.id);
      const resumed = executor.resumeRun(db, run.id);
      await settle();
      expect(mocks.manager.spawn).toHaveBeenCalledTimes(1);
      gone();
      await resumed;
      expect(run.status()).toBe("running");
      expect(mocks.manager.spawn).toHaveBeenCalledTimes(2);
    });
  });

  it("a Pause and a Resume while a step's result is read start the next step once", async () => {
    const templateId = makeTemplate([step(), step(), step()]);
    const run = await executor.startRun(db, templateId, projectId, "task", 5, false);
    const agentId = lastAgentId(db, run.id);
    db.prepare("UPDATE agents SET status = 'completed' WHERE id = ?").run(agentId);
    mocks.completionCallbacks.get(agentId)?.(0);
    executor.pauseRun(db, run.id);
    await executor.resumeRun(db, run.id);
    await settle();
    expect(getPipelineRun(db, run.id)?.currentStepIndex).toBe(1);
    expect(mocks.manager.spawn).toHaveBeenCalledTimes(2);
  });

  it("a Pause before the step's agent starts keeps it from starting", async () => {
    const templateId = makeTemplate([step(), step()]);
    const run = await executor.startRun(db, templateId, projectId, "task", 5, false);
    const reading = executor.advanceStep(db, run.id, 1);
    executor.pauseRun(db, run.id);
    await reading;
    expect(getPipelineRun(db, run.id)?.status).toBe("paused");
    expect(mocks.manager.spawn).toHaveBeenCalledTimes(1);
  });

  describe("a Pause while the step's agent is starting", () => {
    /** Starts a run whose first agent is still coming up, pauses it, and lets the spawn end */
    async function pauseStarting(end: (agentId: string) => void) {
      let release = () => {};
      mocks.manager.spawn.mockImplementationOnce(
        () =>
          new Promise<void>((resolve, reject) => {
            release = () => {
              try {
                resolve(end(agentId));
              } catch (err) {
                reject(err);
              }
            };
          }),
      );
      const started = executor.startRun(db, makeTemplate([step()]), projectId, "task", 5, false);
      await settle();
      const { id } = db.prepare("SELECT id FROM pipeline_runs").get() as { id: string };
      const agentId = lastAgentId(db, id);
      const paused = executor.pauseRun(db, id);
      await settle();
      expect(mocks.manager.stop).not.toHaveBeenCalled();
      const resumed = executor.resumeRun(db, id);
      release();
      await Promise.all([started, paused, resumed]);
      await settle();
      return { id, agentId };
    }

    it("stops it once it is up, and Resume starts one agent", async () => {
      mocks.manager.stop.mockImplementationOnce(async () => mocks.alive.clear());
      const run = await pauseStarting((agentId) => void mocks.alive.add(agentId));
      expect(mocks.manager.stop.mock.calls).toEqual([[db, run.agentId]]);
      expect(getPipelineRun(db, run.id)?.status).toBe("running");
      expect(mocks.manager.spawn).toHaveBeenCalledTimes(2);
    });

    it("a spawn that fails then is not the resumed step's result", async () => {
      const errors = vi.spyOn(logger, "error").mockImplementation(() => {});
      const run = await pauseStarting(() => {
        throw new Error("no PTY");
      });
      errors.mockRestore();
      expect(getPipelineRun(db, run.id)?.status).toBe("running");
      expect(lastAgentId(db, run.id)).not.toBe(run.agentId);
      expect(mocks.manager.spawn).toHaveBeenCalledTimes(2);
    });
  });

  it("drops the judgement of a gate that was paused and resumed meanwhile", async () => {
    const gates: (() => boolean)[] = [];
    vi.mocked(handleEvaluatorStep).mockImplementation(async (...args) => {
      gates.push(args[7]);
    });
    const gate = step({ evaluator: { acceptanceCriteria: "ok" } as PipelineStepDef["evaluator"] });
    const run = await executor.startRun(db, makeTemplate([gate]), projectId, "task", 5, false);
    expect(gates[0]?.()).toBe(true);
    executor.pauseRun(db, run.id);
    expect(gates[0]?.()).toBe(false);
    await executor.resumeRun(db, run.id);
    expect(gates.map((mine) => mine())).toEqual([false, true]);
  });

  it("a Pause while a step's result is read stops there, and Resume takes it up", async () => {
    const templateId = makeTemplate([step(), step()]);
    const run = await executor.startRun(db, templateId, projectId, "task", 5, false);
    const agentId = lastAgentId(db, run.id);
    db.prepare("UPDATE agents SET status = 'completed' WHERE id = ?").run(agentId);
    mocks.completionCallbacks.get(agentId)?.(0);
    executor.pauseRun(db, run.id);
    await settle();
    expect(getPipelineRun(db, run.id)?.status).toBe("paused");
    expect(mocks.manager.spawn).toHaveBeenCalledTimes(1);

    await executor.resumeRun(db, run.id);
    await settle();
    expect(getPipelineRun(db, run.id)?.currentStepIndex).toBe(1);
    expect(mocks.manager.spawn).toHaveBeenCalledTimes(2);
  });

  it("after a restart, resume re-attaches to the step's live agent instead of spawning another", async () => {
    const templateId = makeTemplate([step()]);
    const run = await executor.startRun(db, templateId, projectId, "task", 5, false);
    const agentId = lastAgentId(db, run.id);
    // What startup recovery does: the run is paused, the agent is still alive
    db.prepare("UPDATE pipeline_runs SET status = 'paused' WHERE id = ?").run(run.id);
    mocks.completionCallbacks.clear();
    mocks.alive.add(agentId);

    await executor.resumeRun(db, run.id);
    expect(getPipelineRun(db, run.id)?.status).toBe("running");
    expect(mocks.manager.spawn).toHaveBeenCalledTimes(1);
    expect(mocks.completionCallbacks.has(agentId)).toBe(true);
    mocks.alive.clear();
  });

  it("after a restart, resume judges a step whose agent finished while the app was closed", async () => {
    const templateId = makeTemplate([step()]);
    const run = await executor.startRun(db, templateId, projectId, "task", 5, false);
    const agentId = lastAgentId(db, run.id);
    db.prepare("UPDATE pipeline_runs SET status = 'paused' WHERE id = ?").run(run.id);
    db.prepare("UPDATE agents SET status = 'completed' WHERE id = ?").run(agentId);
    mocks.completionCallbacks.clear();

    await executor.resumeRun(db, run.id);
    // The finished step is not run again
    expect(mocks.manager.spawn).toHaveBeenCalledTimes(1);
    expect(getPipelineRun(db, run.id)?.status).not.toBe("paused");
  });

  it("refuses to resume a run that is not paused", async () => {
    const templateId = makeTemplate([step()]);
    const run = await executor.startRun(db, templateId, projectId, "task", 5, false);
    await expect(executor.resumeRun(db, run.id)).rejects.toThrow("is not paused");
  });

  it("cancels a running pipeline, skips in-flight steps, and ignores late agent exits", async () => {
    const templateId = makeTemplate([step(), step()]);
    const run = await executor.startRun(db, templateId, projectId, "task", 5, false);
    const agentId = lastAgentId(db, run.id);

    await executor.cancelRun(db, run.id);
    let fresh = getPipelineRun(db, run.id);
    expect(fresh?.status).toBe("cancelled");
    expect(fresh?.stepResults[0]?.status).toBe("skipped");
    expect(mocks.manager.stop).toHaveBeenCalledWith(db, agentId);

    // Late PTY exit after cancel must not advance or resurrect the run.
    mocks.completionCallbacks.get(agentId)?.(0);
    await settle();
    fresh = getPipelineRun(db, run.id);
    expect(fresh?.status).toBe("cancelled");
    expect(mocks.manager.spawn).toHaveBeenCalledTimes(1);
  });

  it("loops back on failure and pauses when max iterations is reached", async () => {
    const templateId = makeTemplate([
      step({ label: "implement" }),
      step({ label: "review", loopBackTo: 0 }),
    ]);
    const run = await executor.startRun(db, templateId, projectId, "task", 2, false);

    await completeCurrentStep(db, run.id, 0); // implement ok → review
    await completeCurrentStep(db, run.id, 1); // review fails → loop back (iteration 1)
    let fresh = getPipelineRun(db, run.id);
    expect(fresh?.status).toBe("running");
    expect(fresh?.currentStepIndex).toBe(0);
    expect(fresh?.iterationCount).toBe(1);

    await completeCurrentStep(db, run.id, 0); // implement ok → review
    await completeCurrentStep(db, run.id, 1); // review fails → max iterations hit
    fresh = getPipelineRun(db, run.id);
    expect(fresh?.status).toBe("paused");
    expect(fresh?.iterationCount).toBe(2);
    expect(mocks.manager.spawn).toHaveBeenCalledTimes(4);
  });

  it("pauses a failed step that has no loop-back and no allowFailure", async () => {
    const templateId = makeTemplate([step({ label: "only" })]);
    const run = await executor.startRun(db, templateId, projectId, "task", 5, false);

    await completeCurrentStep(db, run.id, 1);
    const fresh = getPipelineRun(db, run.id);
    expect(fresh?.status).toBe("paused");
    expect(fresh?.stepResults[0]?.status).toBe("failed");
    expect(fresh?.stepResults[0]?.exitCode).toBe(1);
  });

  it("continues past a failed step marked allowFailure", async () => {
    const templateId = makeTemplate([step({ label: "flaky", allowFailure: true }), step()]);
    const run = await executor.startRun(db, templateId, projectId, "task", 5, false);

    await completeCurrentStep(db, run.id, 1);
    let fresh = getPipelineRun(db, run.id);
    expect(fresh?.status).toBe("running");
    expect(fresh?.currentStepIndex).toBe(1);

    await completeCurrentStep(db, run.id, 0);
    fresh = getPipelineRun(db, run.id);
    expect(fresh?.status).toBe("completed");
    expect(fresh?.stepResults.map((r) => r.status)).toEqual(["failed", "completed"]);
  });

  it("marks the step failed and pauses when the agent spawn itself throws", async () => {
    mocks.manager.spawn.mockRejectedValueOnce(new Error("no pty"));
    const templateId = makeTemplate([step()]);

    const run = await executor.startRun(db, templateId, projectId, "task", 5, false);
    await settle();

    const fresh = getPipelineRun(db, run.id);
    expect(fresh?.status).toBe("paused");
    expect(fresh?.stepResults[0]?.status).toBe("failed");
  });
});
