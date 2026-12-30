import {
  type CliInstallCopy,
  type CliInstallInfo,
  type CliUpdateStatus,
  cliRestartNeeded,
  LIVE_STATUSES,
  type Project,
} from "@exegol/shared";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { sessionWhere } from "../lib/agent-label";
import { queryClient } from "../lib/query-client";
import { markSuspended, suspendAgent } from "../lib/session-quiet";
import { runCommandBeside, runCommandInNewTab } from "../lib/spawn-shell";
import { trpcInvoke, trpcMutate } from "../lib/trpc-client";
import {
  type AgentState,
  findAgentPane,
  isLiveAgent,
  isWorking,
  showProject,
  useAgentStore,
} from "../stores/agents";
import { useAppStore } from "../stores/app";
import {
  restartOrder,
  restartSlice,
  UPDATE_MAX_MS,
  updateGaveUp,
  useCliRestartStore,
} from "../stores/cli-restarts";
import { useCliSelfUpdateStore } from "../stores/cli-self-updates";
import { toastError, useToastStore } from "../stores/toasts";
import { selectFocusedAgentId, useWorkspaceStore } from "../stores/workspace";
import { useLatest } from "./use-latest";
import { useMountEffect } from "./use-mount-effect";
import { useEnabledProviders } from "./use-providers";
import { markResuming, useResumeAgent } from "./use-resume-agent";

const CHECK_MS = 10 * 60 * 1000;
/** While an update runs in a tab: how soon its new version is noticed (a --version per CLI,
 *  cached by the binary's mtime; the newest-release part stays cached in main) */
const AWAIT_MS = 15_000;

/** Installed and newest version of each CLI with a live session (main caches the network part) */
export function useCliUpdates(): Map<string, CliUpdateStatus> {
  const awaiting = useCliRestartStore((s) => Object.values(s.pending).includes("update"));
  // A string: every card and toolbar re-renders only when the set of live CLIs changes
  const cliKey = useAgentStore((s) =>
    [
      ...new Set(
        Object.values(s.agents)
          .filter(isLiveAgent)
          .map((a) => a.cliType),
      ),
    ]
      .sort()
      .join(","),
  );
  const cliTypes = useMemo(() => (cliKey ? cliKey.split(",") : []), [cliKey]);
  const { data } = useQuery({
    queryKey: ["cliUpdates", cliTypes],
    queryFn: () => trpcInvoke<CliUpdateStatus[]>("doctor.cliUpdates", { cliTypes }),
    enabled: cliTypes.length > 0,
    refetchInterval: awaiting ? AWAIT_MS : CHECK_MS,
    // An update started before switching apps restarts its sessions without waiting for focus
    refetchIntervalInBackground: awaiting,
    staleTime: CHECK_MS / 2,
  });
  return useMemo(() => new Map((data ?? []).map((s) => [s.cliType, s])), [data]);
}

/** One CLI's update: its command and the sessions to restart onto it */
export interface CliUpdateRun {
  command: string;
  agentIds: string[];
}

/** Run the update commands in one visible shell and restart these sessions once the new version
 *  is installed and each is free. `;` so one failed update does not skip the others. From a
 *  session's toolbar (`sourceId`) the shell is beside it, or its own shell when its CLI was typed
 *  there and exited; else a new tab. A command already installing only gains these sessions */
export async function updateAndRestart(
  projectId: string,
  runs: CliUpdateRun[],
  sourceId?: string,
): Promise<void> {
  const agents = useAgentStore.getState().agents;
  const restarts = useCliRestartStore.getState();
  const fresh: CliUpdateRun[] = [];
  for (const run of runs) {
    // A CLI typed in a shell restarts by Continue there: Suspend + Resume would replace the shell
    const ids = run.agentIds.filter((id) => !agents[id]?.launchedInShell);
    const busy = installRunning(run.command, agents);
    if (!busy) {
      fresh.push({ command: run.command, agentIds: ids });
      continue;
    }
    const joining = ids.filter((id) => !busy.agentIds.has(id));
    for (const id of joining) {
      busy.agentIds.add(id);
      restarts.request(id, "update");
    }
    restarts.watchUpdate(joining, busy.shellId);
  }
  showProject(projectId);
  if (fresh.length === 0) {
    useToastStore.getState().addToast({
      type: "info",
      title: "That update is already running in a terminal: its sessions restart once it is done",
    });
    return;
  }
  const commands = [...new Set(fresh.map((r) => r.command))];
  const install: Install = {
    shellId: null,
    ownShell: false,
    since: Date.now(),
    agentIds: new Set(fresh.flatMap((r) => r.agentIds)),
  };
  // Taken before the shell exists: a second click while it spawns finds it busy
  for (const c of commands) installs.set(c, install);
  for (const id of install.agentIds) restarts.request(id, "update");
  restarts.watchUpdate([...install.agentIds], null);
  const cmd = commands.join(" ; ");
  const source = sourceId ? agents[sourceId] : undefined;
  if (source?.launchedInShell && source.status === "idle") {
    install.shellId = source.id;
    install.ownShell = true;
    restarts.watchUpdate([...install.agentIds], source.id);
    window.api.terminal.write(source.id, `${cmd}\n`);
    return;
  }
  const at = source?.projectId === projectId ? findAgentPane(source.id, projectId) : null;
  install.shellId = await (at
    ? runCommandBeside(projectId, at.tabId, at.paneId, cmd)
    : runCommandInNewTab(projectId, cmd)
  ).catch((err: unknown) => {
    for (const c of commands) installs.delete(c);
    throw err;
  });
  // Sessions that joined while it spawned are in the set too
  restarts.watchUpdate([...install.agentIds], install.shellId);
}

interface Install {
  /** null while the shell spawns */
  shellId: string | null;
  /** The session's own shell (its CLI was typed there): it outlives the install */
  ownShell: boolean;
  since: number;
  agentIds: Set<string>;
}

/** Update command to its running install: one per CLI whichever path asks, the notice or any
 *  session's toolbar. In memory: a reload drops it with the pending restarts it serves */
const installs = new Map<string, Install>();

/** Busy while its shell spawns or lives: a slow download or a password prompt can take any
 *  time. A typed CLI's own shell outlives the install, so that one counts the restarts' 10 min */
export function installRunning(
  cmd: string,
  agents: Record<string, AgentState>,
  now = Date.now(),
): Install | null {
  const install = installs.get(cmd);
  if (!install) return null;
  const shell = install.shellId ? agents[install.shellId] : undefined;
  const live = install.shellId === null || (!!shell && LIVE_STATUSES.has(shell.status));
  if (live && (!install.ownShell || now - install.since < UPDATE_MAX_MS)) return install;
  installs.delete(cmd);
  return null;
}

function focusedSessionId(): string | null {
  const projectId = useAppStore.getState().activeProjectId;
  return selectFocusedAgentId(useWorkspaceStore.getState(), projectId) ?? null;
}

/** A restart happens away from the session, often in another project: its toast says where */
function sessionAndProject(a: AgentState): string {
  return sessionWhere(a, queryClient.getQueryData<Project[]>(["projects"]) ?? []);
}

/** Sessions already said to be waiting for their turn to end: one toast per request */
const toldWaiting = new Set<string>();

/** Restart the requested sessions once each is free: stop it quietly and resume the same
 *  conversation in its pane (the Suspend + Resume path). Mounted once, in App */
export function useCliRestarts(): void {
  const pending = useCliRestartStore((s) => s.pending);
  const updates = useCliRestartStore((s) => s.updates);
  // A narrow slice: AppEffects no longer re-renders on every status push
  const agents = useAgentStore(useShallow((s) => restartSlice(s.agents, pending, updates)));
  const statuses = useCliUpdates();
  const { resume, resumableCliTypes } = useResumeAgent();
  // While an update is awaited, look again now and then: its give-up time passes with no event
  const [now, setNow] = useState(Date.now);
  const awaiting = Object.values(pending).includes("update");
  useEffect(() => {
    if (!awaiting) return;
    const timer = window.setInterval(() => setNow(Date.now()), AWAIT_MS);
    return () => window.clearInterval(timer);
  }, [awaiting]);

  useEffect(() => {
    for (const id of toldWaiting) if (!(id in pending)) toldWaiting.delete(id);
    if (Object.keys(pending).length === 0) return;
    const restarts = useCliRestartStore.getState();
    const ids = restartOrder(
      Object.keys(pending),
      (id) => agents[id]?.projectId,
      focusedSessionId(),
      useAppStore.getState().activeProjectId,
    );
    for (const id of ids) {
      const agent = agents[id];
      if (!agent) {
        restarts.cancel(id);
        continue;
      }
      const when = pending[id];
      if (when === "update" && !cliRestartNeeded(agent, statuses.get(agent.cliType))) {
        const run = updates[id];
        const shell = run?.shellId ? agents[run.shellId] : undefined;
        const shellLive = !!shell && LIVE_STATUSES.has(shell.status);
        if (run?.shellId && run.shellEndedAt === undefined && !shellLive) {
          restarts.shellEnded(id, Date.now());
          void queryClient.invalidateQueries({ queryKey: ["cliUpdates"] });
        } else if (updateGaveUp(run, now)) {
          restarts.cancel(id);
          useToastStore.getState().addToast({
            type: "info",
            title: `${sessionAndProject(agent)}: update finished without a newer version, restart cancelled`,
            agentId: agent.id,
          });
        }
        continue;
      }
      // Suspended meanwhile (idle suspend), busy again, or no conversation to continue: leave it
      if (
        when === "idle" &&
        (isWorking(agent) ||
          !LIVE_STATUSES.has(agent.status) ||
          !resumableCliTypes.has(agent.cliType))
      ) {
        restarts.cancel(id);
        continue;
      }
      if (isWorking(agent) && when !== "now") {
        if (!toldWaiting.has(id)) {
          toldWaiting.add(id);
          useToastStore.getState().addToast({
            type: "info",
            title: `${sessionAndProject(agent)} is mid-turn: it restarts when free`,
            agentId: agent.id,
          });
        }
        continue;
      }
      restarts.cancel(id);
      const pane = findAgentPane(agent.id, agent.projectId)?.paneId;
      // Said out loud: it happens away from the click (after the turn), or nothing seemed to.
      // An idle restart is unasked and off screen: main's log line is its trace
      if (when !== "idle") {
        useToastStore.getState().addToast({
          type: "info",
          title: `Restarting ${sessionAndProject(agent)}`,
          agentId: agent.id,
        });
      }
      // Held from the suspend on: the ended pane must not offer to replace it meanwhile
      markResuming([agent.id], true);
      void (async () => {
        if (when === "idle") {
          // Main rechecks at the stop itself: the person may have come back since its push
          markSuspended(agent.id, true, "update");
          if (!(await trpcMutate<boolean>("agents.idleRestartSuspend", { id: agent.id }))) {
            markSuspended(agent.id, false);
            return;
          }
        } else if (LIVE_STATUSES.has(agent.status))
          await suspendAgent(
            agent.id,
            cliRestartNeeded(agent, statuses.get(agent.cliType)) ? "update" : "restart",
          );
        await resume(agent, pane);
      })()
        .catch(toastError(`${sessionAndProject(agent)} did not restart`))
        .finally(() => markResuming([agent.id], false));
    }
  }, [pending, updates, agents, statuses, resume, resumableCliTypes, now]);
}

/** The Commander asked for a session on the newer CLI: the same restart as the toolbar's. Main's
 *  idle sweep asks for the quiet one */
export function useCommanderRestarts(): void {
  useMountEffect(() => {
    const offCommander = window.api.onCommanderRestart(({ agentId }) =>
      useCliRestartStore.getState().request(agentId),
    );
    const offIdle = window.api.onCliIdleRestart(({ agentId }) => {
      const restarts = useCliRestartStore.getState();
      if (!(agentId in restarts.pending)) restarts.request(agentId, "idle");
    });
    return () => {
      offCommander();
      offIdle();
    };
  });
}

/** Every copy of each installed CLI on PATH (first = the one that runs): Settings > CLIs and the
 *  launcher's duplicate badge. One `which -a` per CLI, versions cached in main */
export function useCliInstalls(): Map<string, CliInstallCopy[]> {
  const { data } = useQuery({
    queryKey: ["cliInstalls"],
    queryFn: () => trpcInvoke<CliInstallInfo[]>("doctor.cliInstalls"),
    staleTime: 5 * 60 * 1000,
  });
  return useMemo(() => new Map((data ?? []).map((i) => [i.cliType, i.copies])), [data]);
}

/** "Codex updated to 0.162.1": what an ended session says when its CLI updated itself */
export const selfUpdateTitle = (cliName: string, to: string) => `${cliName} updated to ${to}`;

/** A CLI updated itself and exited (codex: "Please restart Codex"): mark the session as updated
 *  (its pane offers Restart session instead of a plain end) and offer the restart in a toast.
 *  An ended session is never restarted by itself, so it is one click. Mounted once, in App */
export function useCliSelfUpdates(): void {
  const providers = useEnabledProviders();
  const { resume } = useResumeAgent();
  const latest = useLatest({ providers, resume });

  useMountEffect(() =>
    window.api.onCliSelfUpdated((update) => {
      useCliSelfUpdateStore.getState().add(update);
      // The installed version moved: the notice, the toolbar and Settings read it again
      void queryClient.invalidateQueries({ queryKey: ["cliUpdates"] });
      void queryClient.invalidateQueries({ queryKey: ["cliInstalls"] });
      const agent = useAgentStore.getState().agents[update.agentId];
      if (!agent) return;
      const name = latest.current.providers.find((p) => p.id === update.cliType)?.name;
      useToastStore.getState().addToast({
        type: "success",
        title: selfUpdateTitle(name ?? update.cliType, update.to),
        body: `${agent.alias ?? update.cliType} ended to finish the update`,
        agentId: agent.id,
        durationMs: 15_000,
        action: {
          label: "Restart session",
          run: () => {
            const pane = findAgentPane(agent.id, agent.projectId)?.paneId;
            latest.current
              .resume(agent, pane)
              .catch(toastError(`${sessionAndProject(agent)} did not restart`));
          },
        },
      });
    }),
  );
}
