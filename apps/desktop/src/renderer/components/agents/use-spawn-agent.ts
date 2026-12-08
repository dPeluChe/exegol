import { type Agent, type AgentCliType, MODEL_LAUNCH } from "@exegol/shared";
import { useCallback, useState } from "react";
import { setPaneIn } from "../../hooks/use-resume-agent";
import { focusNewPane } from "../../lib/pane-focus";
import { switchSection } from "../../lib/switch-section";
import { trpcMutate } from "../../lib/trpc-client";
import { toAgentState, useAgentStore } from "../../stores/agents";
import { useTerminalStore } from "../../stores/terminals";
import { toastError } from "../../stores/toasts";
import { useWatchStore } from "../../stores/watch";
import {
  findFirstPaneId,
  getFocusedOrFirstPaneId,
  getProjectState,
  useWorkspaceStore,
} from "../../stores/workspace";
import type { SpawnForm } from "./use-spawn-form";

function resumeInput({ localSessionId, useWorktree, session }: SpawnForm) {
  if (localSessionId && !useWorktree) {
    return { resumeSession: true, resumeLocalSessionId: localSessionId };
  }
  // Hidden while isolated: a new worktree has no session to continue
  if (session === "last") return useWorktree ? {} : { resumeSession: true };
  if (session) return { resumeSession: true, resumeFromAgentId: session.agentId };
  return {};
}

function spawnInput(projectId: string, c: SpawnForm, resumeFolder?: string, keepName?: string) {
  return {
    projectId,
    cliType: c.providerId as AgentCliType,
    taskDescription: c.task.trim(),
    useWorktree: c.useWorktree,
    branchName: c.useWorktree && c.branchName ? c.branchName : undefined,
    accessMode: c.accessMode,
    skillNames: c.selectedSkills.size > 0 ? Array.from(c.selectedSkills) : undefined,
    yolo: c.yoloFlag && c.yolo !== null ? c.yolo : undefined,
    baseBranch: c.useWorktree && c.baseBranch ? c.baseBranch : undefined,
    model: MODEL_LAUNCH[c.providerId] && c.model.trim() ? c.model.trim() : undefined,
    modelRoles: Object.keys(c.modelRoles).length > 0 ? c.modelRoles : undefined,
    // A resumed session keeps the name it has (the form shows it instead of the field)
    name:
      (!c.session && !c.localSessionId && c.name.trim()) ||
      (c.session && c.session !== "last" ? undefined : keepName) ||
      undefined,
    cwdOverride: startFolder(c) ?? (c.session ? resumeFolder : undefined),
    ...resumeInput(c),
  };
}

/** The launcher's folder; a past session resumes where it ran (main reads its folder) */
export function startFolder(
  c: Pick<SpawnForm, "folder" | "useWorktree" | "session" | "localSessionId">,
): string | undefined {
  if (!c.folder || c.useWorktree) return undefined;
  const pastSession = c.session && c.session !== "last" && !c.localSessionId;
  return pastSession ? undefined : c.folder;
}

/** The Exegol session a resume continues: a past session picked by id, or Claude's own session
 *  picked by name (matched by its session id) */
export function resumedAgentId(form: Pick<SpawnForm, "session" | "localSessionId">): string | null {
  if (form.session && form.session !== "last") return form.session.agentId;
  if (!form.localSessionId) return null;
  const match = Object.values(useAgentStore.getState().agents).find(
    (a) => a.claudeSessionId === form.localSessionId,
  );
  return match?.id ?? null;
}

// T95: Reuse focused empty pane, otherwise create a new tab. Returns the pane it landed in
function placeInWorkspace(agentId: string, targetPaneId: string | undefined): string | null {
  const store = useWorkspaceStore.getState();
  const freshPw = getProjectState();
  const activeTab = freshPw.tabs.find((t) => t.id === freshPw.activeTabId);
  const focusedId = activeTab ? getFocusedOrFirstPaneId(activeTab) : null;
  let paneId = targetPaneId ?? null;
  if (!paneId && focusedId && freshPw.panes[focusedId]?.type === "empty") paneId = focusedId;
  if (!paneId) {
    const newTabId = store.addTab();
    const newTab = getProjectState().tabs.find((t) => t.id === newTabId);
    paneId = newTab ? findFirstPaneId(newTab.layout) : null;
  }
  if (paneId) store.updatePane(paneId, { type: "terminal", agentId });
  return paneId;
}

/** The pane of `projectId` that still shows `replacing` takes the new session; one that moved on
 *  during the spawn is left alone, and the session opens in a new tab only in the project shown */
function takePane(projectId: string, paneId: string, replacing: string, agentId: string) {
  const pane = useWorkspaceStore.getState().projectWorkspaces[projectId]?.panes[paneId];
  if (pane?.agentId === replacing && setPaneIn(projectId, paneId, { type: "terminal", agentId }))
    return paneId;
  return useWorkspaceStore.getState()._activeProjectId === projectId
    ? placeInWorkspace(agentId, undefined)
    : null;
}

/** Spawns the agent, registers it in the stores and shows it in a pane. */
export function useSpawnAgent({
  projectId,
  targetPaneId,
  onClose,
  onSpawned,
  resumeFolder,
  replacing,
  keepName,
}: {
  projectId: string;
  targetPaneId?: string;
  /** Where a resumed session starts instead of the folder it last ran in */
  resumeFolder?: string;
  /** The session the target pane must still show for the new one to take it */
  replacing?: string;
  /** The name a session replacing a terminal carries on (a resumed one keeps its own) */
  keepName?: string;
  onClose: () => void;
  onSpawned?: (agentId: string) => void;
}) {
  const [spawning, setSpawning] = useState(false);
  const addAgent = useAgentStore((s) => s.addAgent);
  const createTerminal = useTerminalStore((s) => s.createTerminal);
  const setFocusedAgent = useAgentStore((s) => s.setFocusedAgent);

  const spawn = useCallback(
    async (form: SpawnForm) => {
      setSpawning(true);
      try {
        const agent = await trpcMutate<Agent>(
          "agents.spawn",
          spawnInput(projectId, form, resumeFolder, keepName),
        );
        addAgent(
          toAgentState(agent, {
            activityLevel: "busy",
            branchName: agent.branchName ?? (form.useWorktree ? form.branchName : null),
          }),
        );
        createTerminal(agent.id);
        // A pinned session resumed from here keeps its Dashboard card (and its font)
        // (a replacement moves it once the new session is up, `handOverWhenUp`)
        const replaced = replacing ? null : resumedAgentId(form);
        if (replaced) useWatchStore.getState().replaceAgent(replaced, agent.id);
        setFocusedAgent(agent.id);
        // Switch to Agents section
        switchSection("agents");
        const paneId =
          replacing && targetPaneId
            ? takePane(projectId, targetPaneId, replacing, agent.id)
            : placeInWorkspace(agent.id, targetPaneId);
        if (paneId) focusNewPane(paneId);
        onSpawned?.(agent.id);
        onClose();
      } catch (err) {
        console.error("[SpawnAgentModal] Spawn failed:", err);
        toastError("The agent did not start")(err);
      } finally {
        setSpawning(false);
      }
    },
    [
      projectId,
      addAgent,
      createTerminal,
      setFocusedAgent,
      onClose,
      onSpawned,
      targetPaneId,
      resumeFolder,
      replacing,
      keepName,
    ],
  );

  return { spawning, spawn };
}
