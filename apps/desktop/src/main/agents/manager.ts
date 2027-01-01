import {
  type Agent,
  type AgentCreate,
  appliedModelRoles,
  samePath,
  YOLO_FLAGS,
} from "@exegol/shared";
import type Database from "libsql";
import { COMMANDER_DIR } from "../commander/dir";
import {
  activateAgent,
  agentPtySize,
  getAgent,
  getProject,
  insertActivity,
  setAgentCliVersion,
  setAgentModel,
  setAgentModelRoles,
  setAgentYolo,
  stopAgent,
} from "../db/queries";
import { forgetLocalSessions, lastLocalSession } from "../history";
import { getScrollbackPath } from "../ipc/procedures/scrollback";
import { broadcast } from "../lib/event-bus";
import { logger } from "../lib/logger";
import { runSetupIfNeeded } from "../lifecycle/loader";
import { chosenClaudeServers } from "../mcp/claude-servers";
import { installedCliVersion } from "../system/cli-versions";
import { getPtyHost } from "../terminal/pty-host";
import { setupAgentCwd } from "./agent-cwd-setup";
import { noteDraftInput } from "./agent-message-queue";
import type { OutputProcessor } from "./agent-output-processor";
import { createSpawnCallbacks } from "./agent-session-callbacks";
import { dispatchAgentFileEvent } from "./agent-signals";
import { buildPtyInvocation } from "./agent-spawn-flow";
import { cleanupWorktree, type WorktreeRecord } from "./agent-worktree-ops";
import { inheritClaudeTrust, trustOwnFolder } from "./claude-trust";
import { noteEnterForName } from "./cli-name";
import { applyLaunchModel } from "./launch-model";
import {
  type BlindResume,
  noteAgentInput,
  noteBlindResume,
  takeMissedResume,
} from "./missed-resume";
import { opencodeArgs } from "./opencode-launch";
import { attachOutputPipeline } from "./output-pipeline";
import { runPreflight } from "./preflight";
import {
  type ReattachResult,
  reattachSidecarAgents as reattachSidecarAgentsImpl,
} from "./reattach-sidecar-agents";
import { liveSessionIds, recoverLostSessionId } from "./recover-lost-session";
import { getProviderRegistry } from "./registry";
import { scrollbackTail } from "./scrollback-buffer";
import type { SessionMaps } from "./session-maps";
import { resolveCommand, shellPathReady } from "./shell-path";
import { startShellPromotion } from "./shell-promotion";
import {
  type AgentContext,
  broadcastAgentStatus,
  coreRust,
  DEFAULT_PTY_COLS,
  DEFAULT_PTY_ROWS,
} from "./spawn-env";
import { stripAnsi } from "./status-parser";

// ─── AgentManager Singleton ───────────────────────────────────────────────

let instance: AgentManager | null = null;

export function getAgentManager(): AgentManager {
  if (!instance) {
    instance = new AgentManager();
  }
  return instance;
}

const STOP_TIMEOUT_MS = 5_000;
/** Enough of a failed resume's output to read the CLI's "no session" line */
const RESUME_TAIL_CHARS = 4096;

/** The renderer relaunches it fresh in the same pane (Re-launch keeps model, YOLO, access mode) */
function reportMissedResume(agent: Agent, kind: BlindResume): void {
  logger.info(
    `[AgentManager] ${agent.cliType} had no session to continue (${kind}); started a new one`,
  );
  broadcast("agent:resume-missed", {
    agentId: agent.id,
    projectId: agent.projectId,
    cliType: agent.cliType,
    byId: kind === "id",
  });
}

export class AgentManager {
  private outputProcessors: Map<string, OutputProcessor> = new Map();
  private worktrees: Map<string, WorktreeRecord> = new Map();
  private completionCallbacks: Map<string, (exitCode: number) => void> = new Map();
  private initialSnapshots: Map<string, { headSha: string; cwd: string; projectId: string }> =
    new Map();
  /** Track scrollback text for scoring (status parsing produces clean text) */
  private scrollbackBuffers: Map<string, string[]> = new Map();
  private scrollbackSizes: Map<string, number> = new Map();
  private static readonly MAX_SCROLLBACK_BYTES = 1024 * 1024; // 1MB for scoring buffer
  /** Title-based status trackers (T56: detect agent state from terminal title) */
  private titleTrackers: Map<string, (data: string) => void> = new Map();
  /** Register a one-shot or persistent data callback for an agent (pipeline idle monitoring) */
  private dataCallbacks: Map<string, (data: string) => void> = new Map();
  /** Agents whose Claude session ID has already been stored (T101). */
  private sessionIdsCaptured: Set<string> = new Set();
  private stopRequested: Set<string> = new Set();
  private contexts: Map<string, AgentContext> = new Map();

  /** T123: NotifyHandler file events (Claude Code hooks) → signal pipeline. */
  handleAgentFileEvent(
    db: Database.Database,
    event: { type: string; agentId: string; sessionId?: string; cwd?: string },
  ): void {
    dispatchAgentFileEvent(db, this.getSessionMaps(), event);
  }

  private getSessionMaps(): SessionMaps {
    return {
      outputProcessors: this.outputProcessors,
      titleTrackers: this.titleTrackers,
      scrollbackBuffers: this.scrollbackBuffers,
      scrollbackSizes: this.scrollbackSizes,
      completionCallbacks: this.completionCallbacks,
      initialSnapshots: this.initialSnapshots,
      dataCallbacks: this.dataCallbacks,
      sessionIdsCaptured: this.sessionIdsCaptured,
      stopRequested: this.stopRequested,
      contexts: this.contexts,
    };
  }

  async spawn(db: Database.Database, agent: Agent, config: AgentCreate): Promise<void> {
    const registry = getProviderRegistry();
    const cliConfig = registry.resolveCliConfig(agent.cliType);
    if (!cliConfig) {
      throw new Error(`No CLI configuration found for agent type: ${agent.cliType}`);
    }
    await shellPathReady();
    // A CLI that renamed its binary (kilocode → kilo): launch whichever this machine has
    cliConfig.command = resolveCommand(cliConfig.command);

    // T161: per-launch YOLO override. Undefined keeps the provider's configured
    // args; an explicit value wins for THIS session only, so "just this once,
    // skip the prompts" doesn't mean editing settings and remembering to undo it.
    // A resume or re-launch keeps the choice the session was launched with
    const resumed = config.resumeFromAgentId ? getAgent(db, config.resumeFromAgentId) : null;
    const yolo = config.yolo ?? resumed?.yolo ?? undefined;
    const yoloFlag = YOLO_FLAGS[agent.cliType];
    if (yoloFlag && yolo !== undefined) {
      const has = cliConfig.args.includes(yoloFlag);
      if (yolo && !has) cliConfig.args = [...cliConfig.args, yoloFlag];
      else if (!yolo && has) cliConfig.args = cliConfig.args.filter((a) => a !== yoloFlag);
      setAgentYolo(db, agent.id, yolo);
    }
    // The version this session runs: a newer one on disk later means "restart to update"
    if (agent.cliType !== "shell") {
      void installedCliVersion(agent.cliType)
        .then((v) => v && setAgentCliVersion(db, agent.id, v))
        .catch(() => {});
    }
    if (agent.cliType === "opencode") {
      const version = await installedCliVersion("opencode").catch(() => null);
      cliConfig.args = opencodeArgs(cliConfig.args, version);
      if (!cliConfig.args.includes("--standalone")) {
        logger.warn(
          `[Spawn] ${agent.id} opencode ${version ?? "version unknown"} without --standalone: its MCP identity may be another session's`,
        );
      }
    }
    // Like YOLO, a resume or re-launch keeps the model the session was launched with
    const model = config.model ?? resumed?.model;
    const modelRoles = config.modelRoles ?? resumed?.modelRoles;
    Object.assign(
      cliConfig,
      applyLaunchModel(cliConfig, agent.cliType, model, agent.id, modelRoles ?? null),
    );
    if (model) setAgentModel(db, agent.id, model);
    const applied = appliedModelRoles(agent.cliType, modelRoles, model ?? "");
    if (Object.keys(applied).length > 0) setAgentModelRoles(db, agent.id, applied);

    const project = getProject(db, agent.projectId);
    if (!project) {
      throw new Error(`Project ${agent.projectId} not found`);
    }

    const preflight = await runPreflight({
      cliType: agent.cliType,
      command: cliConfig.command,
      projectPath: project.path,
      useWorktree: config.useWorktree,
      worktreeRepo: config.worktreeRepo,
      coreRustLoaded: !!coreRust,
    });
    for (const w of preflight.warnings) {
      logger.warn(`[Preflight] ${w.code}: ${w.message}`);
    }
    if (!preflight.ok) {
      const msg = preflight.errors.map((e) => e.message).join("; ");
      throw new Error(`Preflight failed: ${msg}`);
    }

    runSetupIfNeeded(project.path).catch((err) =>
      logger.warn("[Lifecycle] setup did not run:", err),
    );

    const { cwd, ready } = setupAgentCwd(
      db,
      agent,
      config,
      project,
      this.worktrees,
      this.initialSnapshots,
    );
    await ready;
    if (agent.cliType === "claude-code") {
      // The Commander's folder is Exegol's own: its trust gate would take the first message's Enter
      if (samePath(project.path, COMMANDER_DIR)) await trustOwnFolder(cwd);
      else await inheritClaudeTrust(cwd, project.path);
    }

    // A known session id makes the store check moot; it only guards the generic resume flag
    const knownSession = config.resumeLocalSessionId
      ? true
      : config.resumeSession
        ? await recoverLostSessionId(db, config.resumeFromAgentId ?? agent.id, cwd)
        : false;
    const last =
      config.resumeSession && !knownSession
        ? await lastLocalSession(
            agent.cliType,
            cwd,
            liveSessionIds(db, agent.projectId, agent.cliType),
          )
        : undefined;
    const strictServers =
      agent.cliType === "claude-code"
        ? await chosenClaudeServers(agent.id, project.mcpServers, [cwd, project.path])
        : null;
    const { shell, args, env, stdinCommand, submit, enableMarker, isPlainShell, blindResume } =
      buildPtyInvocation(
        db,
        agent,
        config,
        cwd,
        registry,
        cliConfig,
        project.path,
        last,
        strictServers,
      );

    if (!isPlainShell) attachOutputPipeline(this.getSessionMaps(), agent);

    const ptyHost = getPtyHost();
    const scrollbackPath = isPlainShell ? undefined : getScrollbackPath(agent.id);

    const callbacks = createSpawnCallbacks(
      db,
      agent,
      this.getSessionMaps(),
      (db2, agentId) => cleanupWorktree(db2, agentId, this.worktrees),
      AgentManager.MAX_SCROLLBACK_BYTES,
    );
    if (blindResume) noteBlindResume(agent.id, blindResume);
    const onExit = callbacks.onExit;
    callbacks.onExit = (exitCode: number) => {
      const missed = takeMissedResume(agent.id, {
        exitCode,
        stopRequested: this.stopRequested.has(agent.id),
        cliType: agent.cliType,
        tail: stripAnsi(scrollbackTail(this.scrollbackBuffers.get(agent.id), RESUME_TAIL_CHARS)),
      });
      onExit(exitCode);
      // The session it ran (or failed to find) changed this folder's list
      forgetLocalSessions(agent.cliType, cwd);
      if (missed) reportMissedResume(agent, missed);
    };

    // A resume lands in its source's pane: start at that grid, not redraw from 120x30
    const size = (config.resumeFromAgentId && agentPtySize(db, config.resumeFromAgentId)) || {
      cols: DEFAULT_PTY_COLS,
      rows: DEFAULT_PTY_ROWS,
    };
    const { pid } = await ptyHost.createSession(
      agent.id,
      { shell, args, cwd, cols: size.cols, rows: size.rows, env },
      callbacks,
      { scrollbackPath, shellReadyGating: enableMarker, smallRingBuffer: isPlainShell },
    );

    activateAgent(db, agent.id, pid, size);

    if (stdinCommand) {
      if (enableMarker) {
        // PtyHost queues pre-ready writes and flushes them on the shell-ready
        // marker (or its timeout) — no blind delay racing shell startup.
        ptyHost.write(agent.id, `${stdinCommand}${submit}`);
      } else {
        setTimeout(() => {
          ptyHost.write(agent.id, `${stdinCommand}${submit}`);
        }, 500);
      }
    }

    broadcastAgentStatus({
      agentId: agent.id,
      projectId: agent.projectId,
      status: "running",
      currentStep: null,
      cliType: agent.cliType,
      timestamp: Date.now(),
    });

    try {
      insertActivity(db, {
        type: "agent_spawned",
        entityType: "agent",
        entityId: agent.id,
        projectId: agent.projectId,
        description: `${agent.cliType} agent spawned: ${agent.taskDescription.slice(0, 80)}`,
      });
    } catch (err) {
      logger.warn("[AgentManager] Failed to log activity:", err);
    }
  }

  /**
   * Reattach to agents that survived in the sidecar after app restart.
   * Rebuilds output processors + callbacks so they continue working as if
   * freshly spawned. Returns a detailed result with alive/dead/failed sets
   * so the caller can mark dead/failed agents as crashed.
   */
  async reattachSidecarAgents(
    db: Database.Database,
    sidecarSessionIds: string[],
  ): Promise<ReattachResult> {
    return reattachSidecarAgentsImpl(
      db,
      sidecarSessionIds,
      this.getSessionMaps(),
      this.worktrees,
      AgentManager.MAX_SCROLLBACK_BYTES,
    );
  }

  async stop(db: Database.Database, agentId: string): Promise<void> {
    const ptyHost = getPtyHost();
    if (ptyHost.isAlive(agentId)) {
      this.stopRequested.add(agentId);
      ptyHost.kill(agentId);
      await ptyHost.waitForExit(agentId, STOP_TIMEOUT_MS);
      // onExit consumes the mark; if the exit never came, a later natural
      // exit must not be recorded as this Stop
      this.stopRequested.delete(agentId);
    } else {
      stopAgent(db, agentId, "stopped");
      cleanupWorktree(db, agentId, this.worktrees);
      try {
        const stoppedAgent = getAgent(db, agentId);
        if (stoppedAgent) {
          // No exit will report it: every window learns of the stop (and of a suspend) here
          broadcastAgentStatus({
            agentId,
            projectId: stoppedAgent.projectId,
            status: "stopped",
            currentStep: null,
            cliType: stoppedAgent.cliType,
            timestamp: Date.now(),
          });
          insertActivity(db, {
            type: "agent_stopped",
            entityType: "agent",
            entityId: agentId,
            projectId: stoppedAgent.projectId,
            description: `${stoppedAgent.cliType} agent stopped manually`,
          });
        }
      } catch (err) {
        logger.warn("[AgentManager] Failed to log activity:", err);
      }
    }
  }

  /** A CLI typed in a plain terminal promotes that session to the agent (shell-promotion.ts) */
  startShellPromotion(db: Database.Database, appHidden?: () => boolean): () => void {
    return startShellPromotion(db, this.getSessionMaps(), appHidden);
  }

  listRunning(): string[] {
    return getPtyHost().listSessions();
  }

  write(agentId: string, data: string): void {
    noteAgentInput(agentId, data);
    // Shells take no messages, so their keys never hold anything
    const cliType = this.contexts.get(agentId)?.cliType;
    if (cliType !== "shell") noteDraftInput(agentId, data);
    if (cliType && data.includes("\r")) noteEnterForName({ id: agentId, cliType });
    getPtyHost().write(agentId, data);
  }

  resize(agentId: string, cols: number, rows: number): void {
    getPtyHost().resize(agentId, cols, rows);
  }

  /** A pipeline or the queue waits on this agent's exit */
  hasCompletionCallback(agentId: string): boolean {
    return this.completionCallbacks.has(agentId);
  }

  onAgentComplete(agentId: string, callback: (exitCode: number) => void): void {
    this.completionCallbacks.set(agentId, callback);
  }

  onAgentData(agentId: string, callback: (data: string) => void): () => void {
    this.dataCallbacks.set(agentId, callback);
    return () => this.dataCallbacks.delete(agentId);
  }

  /** Get PID from PtyHost session (for process metrics) */
  getPid(agentId: string): number | null {
    return getPtyHost().getPid(agentId);
  }
}
