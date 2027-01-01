import type {
  Agent,
  AgentCreate,
  DetectedIde,
  Project,
  ProjectCreate,
  Prompt,
  PromptCreate,
  PromptUpdate,
  RecentSession,
  Settings,
} from "@exegol/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { reportRendererError } from "../lib/report-error";
import { trpcInvoke, trpcMutate } from "../lib/trpc-client";
import { useNotificationPrefsStore } from "../stores/notification-prefs";
import { useShortcutStore } from "../stores/shortcuts";
import { useWorkspaceStore } from "../stores/workspace";
import { MAIN_SESSIONS_KEY } from "./use-main-sessions";
import { useMountEffect } from "./use-mount-effect";

// ─── Domain re-exports (barrel) ─────────────────────────────────────────────

export * from "./use-trpc-budgets";
export * from "./use-trpc-diff-comments";
export * from "./use-trpc-github";
export * from "./use-trpc-pipeline";
export * from "./use-trpc-project-groups";
export * from "./use-trpc-resources";
export * from "./use-trpc-scheduler";
export * from "./use-trpc-scoring";
export * from "./use-trpc-skills";
export * from "./use-trpc-tokens";

// ─── Projects ────────────────────────────────────────────────────────────────

export function useProjects() {
  return useQuery({
    queryKey: ["projects"],
    queryFn: () =>
      trpcInvoke<Project[]>("projects.list").catch((err) => {
        reportRendererError("projects.list", err);
        throw err;
      }),
  });
}

/** A project added outside the dialog (the Commander) shows at once */
export function useProjectsSync() {
  const queryClient = useQueryClient();
  useMountEffect(() =>
    window.api.onProjectsChanged(() => {
      void queryClient.invalidateQueries({ queryKey: ["projects"] });
      void queryClient.invalidateQueries({ queryKey: MAIN_SESSIONS_KEY });
    }),
  );
}

export function useProject(id: string | null) {
  return useQuery({
    queryKey: ["project", id],
    queryFn: () => trpcInvoke<Project>("projects.get", { id }),
    enabled: !!id,
  });
}

export function useCreateProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (
      data: ProjectCreate & {
        appearance?: { color: string | null; icon: string | null; iconImage: string | null };
        initGit?: boolean;
      },
    ) => trpcMutate<Project>("projects.create", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}

export function useDeleteProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => trpcMutate<void>("projects.delete", { id }),
    onSuccess: (_, id) => {
      // A removed project's Cmd+n would stay reserved and dead
      useShortcutStore.getState().assign(id, null);
      useNotificationPrefsStore.getState().setLevel(id, "all");
      // Its closed tabs cannot be reopened anywhere, and its hidden layer unmounts now
      useWorkspaceStore.setState((s) => ({
        recentlyClosed: s.recentlyClosed.filter((e) => e.projectId !== id),
        mountedProjects: s.mountedProjects.filter((p) => p !== id),
      }));
      queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
  });
}

export function useWorktrees(projectId: string, enabled = true) {
  return useQuery({
    queryKey: ["worktrees", projectId],
    queryFn: () =>
      trpcInvoke<import("@exegol/shared").Worktree[]>("projects.listWorktrees", { projectId }),
    enabled,
    staleTime: 30_000,
  });
}

/** Every worktree Exegol owns, across projects (Dashboard card, Settings > Storage) */
export function useAllWorktrees() {
  return useQuery({
    queryKey: ["allWorktrees"],
    queryFn: () =>
      trpcInvoke<import("@exegol/shared").FleetWorktree[]>("projects.listAllWorktrees"),
    staleTime: 15_000,
  });
}

// ─── Agents ──────────────────────────────────────────────────────────────────

export function useAgents(projectId: string | null) {
  return useQuery({
    queryKey: ["agents", projectId],
    queryFn: () => trpcInvoke<Agent[]>("agents.list", { projectId }),
    enabled: !!projectId,
    refetchInterval: 30_000, // Reduced: push events (T17) handle real-time updates
  });
}

export function useAgent(id: string | null) {
  return useQuery({
    queryKey: ["agent", id],
    queryFn: () => trpcInvoke<Agent | null>("agents.get", { id }),
    enabled: !!id,
    refetchInterval: 30_000, // Fallback only — push events (T17) handle real-time updates
    staleTime: 10_000,
    retry: (failureCount, error) => {
      // Don't retry if agent was deleted — prevents console spam from stale workspace panes
      if (error && typeof error === "object" && "code" in error && error.code === "NOT_FOUND")
        return false;
      return failureCount < 2;
    },
  });
}

export function useSpawnAgent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: AgentCreate) => trpcMutate<Agent>("agents.spawn", data),
    onSuccess: (agent) => {
      queryClient.invalidateQueries({ queryKey: ["agents", agent.projectId] });
    },
  });
}

export function useStopAgent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => trpcMutate<void>("agents.stop", { id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["agents"] });
    },
  });
}

// ─── Recent Sessions ─────────────────────────────────────────────────────────

export function useRecentSessions(limit = 10) {
  return useQuery({
    queryKey: ["recentSessions", limit],
    queryFn: () => trpcInvoke<RecentSession[]>("agents.recentSessions", { limit }),
    refetchInterval: 30_000,
  });
}

// ─── Open in IDE ─────────────────────────────────────────────────────────────

/** Every IDE Exegol knows, installed first (main caches the scan 10 min) */
export function useIdes() {
  return useQuery({
    queryKey: ["ide", "list"],
    queryFn: () => trpcInvoke<DetectedIde[]>("ide.list"),
    staleTime: 5 * 60_000,
  });
}

/** The IDE chosen in Edit project, null when it follows Settings */
export function useProjectIde(projectId: string) {
  return useQuery({
    queryKey: ["ide", "project", projectId],
    queryFn: () => trpcInvoke<string | null>("ide.projectIde", { projectId }),
  });
}

// ─── Settings ────────────────────────────────────────────────────────────────

export function useSettings<T = Settings>(select?: (settings: Settings) => T) {
  return useQuery({
    queryKey: ["settings"],
    queryFn: () => trpcInvoke<Settings>("settings.get"),
    select,
  });
}

export function useUpdateSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: Partial<Settings>) => trpcMutate<Settings>("settings.update", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["settings"] });
      // T120: settings live in their own window — fan out to peer windows so
      // their TanStack Query caches refetch (theme, terminal font, etc.).
      window.api.settings.broadcastChanged();
    },
  });
}

// ─── API Keys ───────────────────────────────────────────────────────────────

export function useApiKeys() {
  return useQuery({
    queryKey: ["apiKeys"],
    queryFn: () => trpcInvoke<Array<{ provider: string; hasKey: boolean }>>("apiKeys.list"),
  });
}

export function useKeystoreEncryptionAvailable() {
  return useQuery({
    queryKey: ["apiKeys", "encryptionAvailable"],
    queryFn: () => trpcInvoke<boolean>("apiKeys.encryptionAvailable"),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useSetApiKey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: { provider: string; key: string }) =>
      trpcMutate<{ success: boolean }>("apiKeys.set", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["apiKeys"] });
    },
  });
}

export function useDeleteApiKey() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: { provider: string }) =>
      trpcMutate<{ success: boolean }>("apiKeys.delete", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["apiKeys"] });
    },
  });
}

// ─── Files ──────────────────────────────────────────────────────────────────

/** `kind` decides the viewer; text keeps content/language */
export interface FileContent {
  kind: "text" | "image" | "pdf" | "binary" | "too-large";
  content: string;
  language: string;
  size: number;
  mime?: string;
  base64?: string;
  /** Text only: the edit base for the on-disk conflict check */
  mtimeMs?: number;
  /** Text only: not valid UTF-8 (shown as CP1252); never editable, a save would corrupt it */
  notUtf8?: boolean;
}

export function useFileContent(path: string | null) {
  return useQuery({
    queryKey: ["file", path],
    queryFn: () => trpcInvoke<FileContent>("files.readFile", { path }),
    enabled: !!path,
    // Previews carry base64 images/PDFs: keeping five minutes of them cached added up
    gcTime: 0,
  });
}

/** The Files HTML preview's URL: main picks the root it serves from and mints its token */
export function useFilePreviewUrl(path: string, scripts: boolean) {
  return useQuery({
    queryKey: ["filePreviewUrl", path, scripts],
    queryFn: () => trpcInvoke<{ url: string }>("files.previewUrl", { path, scripts }),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/** A file clicked in a terminal: main resolves the printed text, project files only */
export function useTerminalLinkFile(input: { agentId: string; text: string; cwd?: string }) {
  return useQuery({
    queryKey: ["terminalLinks", "read", input.agentId, input.cwd, input.text],
    queryFn: () => trpcInvoke<FileContent & { path: string }>("terminalLinks.read", input),
    gcTime: 0,
  });
}

export interface DirectoryEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modified: number;
}

export function useDirectoryListing(path: string | null) {
  return useQuery({
    queryKey: ["directory", path],
    queryFn: () => trpcInvoke<DirectoryEntry[]>("files.listDirectory", { path }),
    enabled: !!path,
  });
}

/** The native file dialog: null when cancelled */
export function pickFile(projectPath: string) {
  return trpcMutate<string | null>("files.pickFile", { projectPath });
}

export function useWriteFile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: { path: string; content: string; expectedMtimeMs?: number }) =>
      trpcMutate<{ success: boolean; mtimeMs: number }>("files.writeFile", params),
    onSuccess: ({ mtimeMs }, { path, content }) => {
      // Written content in the cache at once: the viewer drops its draft and must not flash the old text
      queryClient.setQueryData<FileContent>(["file", path], (prev) =>
        prev ? { ...prev, content, mtimeMs } : prev,
      );
      queryClient.invalidateQueries({ queryKey: ["file", path] });
    },
  });
}

// ─── Prompts ────────────────────────────────────────────────────────────────

export function usePrompts(projectId: string | null) {
  return useQuery({
    queryKey: ["prompts", projectId],
    queryFn: () => trpcInvoke<Prompt[]>("prompts.list", { projectId }),
    enabled: !!projectId,
  });
}

export function useCreatePrompt() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: PromptCreate) => trpcMutate<Prompt>("prompts.create", data),
    onSuccess: (prompt) => {
      queryClient.invalidateQueries({ queryKey: ["prompts", prompt.projectId] });
    },
  });
}

export function useUpdatePrompt() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: PromptUpdate & { id: string }) =>
      trpcMutate<{ success: boolean }>("prompts.update", data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["prompts"] });
    },
  });
}

export function useDeletePrompt() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => trpcMutate<{ success: boolean }>("prompts.delete", { id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["prompts"] });
    },
  });
}

export function useTogglePinPrompt() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => trpcMutate<{ success: boolean }>("prompts.togglePin", { id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["prompts"] });
    },
  });
}

// ─── Scrollback ──────────────────────────────────────────────────────────────

export function useScrollback(agentId: string | null) {
  return useQuery({
    queryKey: ["scrollback", agentId],
    queryFn: () => trpcInvoke<string | null>("scrollback.get", { agentId }),
    enabled: !!agentId,
  });
}

// ─── App Info ────────────────────────────────────────────────────────────────

export function useAppVersion() {
  return useQuery({
    queryKey: ["appVersion"],
    queryFn: () => window.api.app.getVersion(),
    staleTime: Infinity,
  });
}
