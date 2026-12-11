import type { DevServer, MetricsSnapshot, SessionProcesses } from "@exegol/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { trpcInvoke, trpcMutate } from "../lib/trpc-client";

// ─── Resources ──────────────────────────────────────────────────────────────

export interface SystemMetrics {
  cpu: { usage: number; cores: number; model: string };
  memory: { total: number; used: number; free: number; usagePercent: number };
  disk: { total: number; used: number; free: number; usagePercent: number };
  uptime: number;
  /** Of the machine's use: Exegol (app + sidecar) and the agent CLIs it runs */
  usage: {
    exegolCpu: number;
    exegolMemory: number;
    agentsCpu: number;
    agentsMemory: number;
    agentProcesses: number;
  } | null;
}

export interface ProjectMetrics {
  projectId: string;
  projectName: string;
  projectPath: string;
  diskUsage: number;
  worktreeCount: number;
}

export function useSystemMetrics() {
  return useQuery({
    queryKey: ["resources", "system"],
    queryFn: () => trpcInvoke<SystemMetrics>("resources.system"),
    refetchInterval: 60_000, // Fallback — push events deliver every 10s
    staleTime: 15_000,
  });
}

export function useMetricsHistory() {
  return useQuery({
    queryKey: ["resources", "history"],
    queryFn: () => trpcInvoke<MetricsSnapshot[]>("resources.history"),
    refetchInterval: 60_000,
    staleTime: 15_000,
  });
}

export function useProjectMetrics(
  projectId: string | null,
  projectPath: string | null,
  projectName: string | null,
) {
  return useQuery({
    queryKey: ["resources", "project", projectId],
    queryFn: () =>
      trpcInvoke<ProjectMetrics>("resources.project", { projectId, projectPath, projectName }),
    refetchInterval: 60_000, // Heavy: du, git worktree
    staleTime: 30_000,
    enabled: !!projectId && !!projectPath,
  });
}

// ─── PTY Ring Buffer Memory (T143) ─────────────────────────────────────────

export interface SidecarSessionMemory {
  id: string;
  capacityBytes: number;
  pendingBytes: number;
  evicted: boolean;
}

interface SidecarMemoryReport {
  sessions: SidecarSessionMemory[];
  totalCapacityBytes: number;
  globalCapBytes: number;
}

export function useSidecarMemory() {
  return useQuery({
    queryKey: ["resources", "sidecarMemory"],
    queryFn: () => trpcInvoke<SidecarMemoryReport | null>("resources.sidecarMemory"),
    refetchInterval: 15_000,
    staleTime: 10_000,
  });
}

export function useSessionProcesses() {
  return useQuery({
    queryKey: ["resources", "sessionProcesses"],
    queryFn: () => trpcInvoke<SessionProcesses[]>("resources.sessionProcesses"),
    refetchInterval: 15_000,
  });
}

// Module-level: an inline select builds a new Map on every render of each project card
const programsBySession = (list: { agentId: string; programs: string[] }[]) =>
  new Map(list.map((w) => [w.agentId, w.programs]));

/** Program names per session; the sidebar shows them only for sessions not in a turn */
export function useBackgroundWork() {
  return useQuery({
    queryKey: ["resources", "backgroundWork"],
    queryFn: () =>
      trpcInvoke<{ agentId: string; programs: string[] }[]>("resources.backgroundWork"),
    refetchInterval: 30_000,
    select: programsBySession,
  });
}

export function useDevServers() {
  return useQuery({
    queryKey: ["resources", "devServers"],
    queryFn: () => trpcInvoke<DevServer[]>("resources.devServers"),
    refetchInterval: 10_000,
    staleTime: 5_000,
  });
}

export function useKillDevServer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (pid: number) =>
      trpcMutate<{ stopped: boolean; forced: boolean }>("resources.killDevServer", { pid }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["resources", "devServers"] }),
  });
}
