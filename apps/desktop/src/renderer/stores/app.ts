import { create } from "zustand";
import { persist } from "zustand/middleware";
import { ALL_THREADS } from "../lib/colab-channels";
import type { ProjectsFilter } from "../lib/project-filter";
import type { WorkspaceSection } from "../lib/workspace-sections";

/** "dashboard" is the cross-project view: no project is selected while it shows. */
type ActiveView = "projects" | "workspace" | "dashboard";

export const SIDEBAR_VIEWS = ["agents", "projects", "attention"] as const;
export type SidebarView = (typeof SIDEBAR_VIEWS)[number];

export const isSidebarView = (value: unknown): value is SidebarView =>
  SIDEBAR_VIEWS.includes(value as SidebarView);

interface AppStore {
  /** Current main view */
  activeView: ActiveView;
  setActiveView: (view: ActiveView) => void;
  openDashboard: () => void;

  /** The workspace section (Agents, a Project or Monitor tab); back to Agents on leaving the
   *  dashboard. In memory: a reload starts on Agents */
  workspaceSection: WorkspaceSection;
  setWorkspaceSection: (section: WorkspaceSection) => void;

  /** Currently selected project */
  activeProjectId: string | null;
  setActiveProject: (id: string | null) => void;

  /** The view Projects was opened over (it keeps the project and the workspace mounted): Back /
   *  Esc returns there; null after a reload, then Back returns to the workspace of the project */
  projectsFrom: Exclude<ActiveView, "projects"> | null;
  openProjects: () => void;
  closeProjects: () => void;

  /** When Company was last left (ms): "Done since you left" counts from here */
  companySeenAt: number;
  setCompanySeenAt: (at: number) => void;

  /** The Dashboard tab last open; null until one is picked */
  dashboardMode: DashboardMode | null;
  setDashboardMode: (mode: DashboardMode) => void;
  /** Colabs tab narrowed to one project, from a Company badge. In memory */
  inboxProject: string | null;
  openInbox: (projectId: string | null) => void;
  /** The Colabs tab: its list ("all", "personal" or a colab id) and what shows beside it. In
   *  memory */
  colabsView: ColabsView;
  /** A channel, on its overview or on a panel */
  showColabs: (channel: string, panel?: ColabsPanel) => void;
  /** A panel beside the channel shown */
  setColabsPanel: (panel: ColabsPanel) => void;
  /** The Colabs tab on a new colab that starts with this project (the Inbox menu) */
  openNewColab: (projectId: string) => void;
  colabsHelpHidden: boolean;
  setColabsHelpHidden: (hidden: boolean) => void;
  /** The session Company shows, a pick or the default on screen when it was left, and how; held
   *  here, off persist, so leaving the view keeps them */
  companyPickedId: string | null;
  setCompanyPickedId: (id: string | null) => void;
  companyView: CompanyView;
  setCompanyView: (view: CompanyView) => void;
  /** Which side of Company the session panel sits on */
  companySessionSide: CompanySide;
  toggleCompanySessionSide: () => void;
  /** Company chat text, px */
  companyChatFont: number;
  stepCompanyChatFont: (delta: number) => void;
  /** Width of the session panel per view, percent of Company */
  companySessionSizes: Record<CompanyView, number>;
  setCompanySessionSize: (view: CompanyView, percent: number) => void;

  /** Sidebar collapse state */
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;

  /** The top bar's inbox menu, also Cmd+Shift+I */
  inboxMenuOpen: boolean;
  setInboxMenuOpen: (open: boolean) => void;

  /** Add Project dialog, opened from the Projects view or Cmd+Shift+A there */
  addProjectOpen: boolean;
  setAddProjectOpen: (open: boolean) => void;

  /** Command palette open state */
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;

  /** Footer reads Claude's plan usage with Claude Code's own login: only once the user asks */
  claudePlanUsage: boolean;
  setClaudePlanUsage: (on: boolean) => void;

  /** Sidebar Projects order: by Cmd+n, then live, then name; or the order dragged by hand */
  projectsOrder: "auto" | "manual";
  setProjectsOrder: (order: "auto" | "manual") => void;
  /** Sidebar Projects filter (lib/project-filter.ts) */
  projectsFilter: ProjectsFilter;
  setProjectsFilter: (filter: ProjectsFilter) => void;

  /** The sidebar's view: live agents, projects or the Needs attention list */
  sidebarView: SidebarView;
  setSidebarView: (view: SidebarView) => void;
  /** The rail's view buttons: expand the sidebar on that view */
  openSidebarView: (view: SidebarView) => void;
  /** Cmd+Shift+B: the next view, expanding the sidebar */
  cycleSidebarView: () => void;

  /** Agents view: only the busy sessions */
  sidebarActiveOnly: boolean;
  setSidebarActiveOnly: (on: boolean) => void;

  /** Sidebar order of the live project cards (sets the Cmd+2..9 project order), by project id */
  liveProjectOrder: string[];
  setLiveProjectOrder: (order: string[]) => void;

  /** T148: first-run onboarding wizard completed (or skipped) */
  onboardingComplete: boolean;
  setOnboardingComplete: (complete: boolean) => void;

  /** Welcome tour shown after onboarding: seen or skipped */
  welcomeTourSeen: boolean;
  setWelcomeTourSeen: (seen: boolean) => void;
}

/** The v3 tab-group order (`projectId:tabId`) as a project order: a project's first tab wins */
export function projectOrderFromTabKeys(keys: string[]): string[] {
  return [...new Set(keys.map((k) => k.split(":")[0] ?? k))];
}

/**
 * v2 (T120): a persisted 'settings' view would rehydrate sidebarless. v3: the welcome tour.
 * v4: the sidebar orders projects, not tabs. v5: one sidebar view selector, no Projects split
 */
export type DashboardMode = "commander" | "company" | "combined" | "colabs" | "watching" | "all";
/** Chat text is laid out in Tailwind's px sizes: this scales the whole of it */
export const DEFAULT_CHAT_FONT = 12;
const MIN_CHAT_FONT = 10;
const MAX_CHAT_FONT = 20;
export type CompanyView = "chat" | "terminal";
export type CompanySide = "left" | "right";

/** A thread, the settings of the channel's colab, a new colab, or a new thread in the channel */
export type ColabsPanel =
  | { kind: "thread"; id: string }
  | { kind: "settings" }
  | { kind: "newColab"; firstMember?: string }
  | { kind: "newThread" }
  | null;

export interface ColabsView {
  channel: string;
  panel: ColabsPanel;
}

const ALL_COLABS: ColabsView = { channel: ALL_THREADS, panel: null };

const DASHBOARD = { activeView: "dashboard", projectsFrom: null } as const;

export function migrateAppStore(persisted: unknown, fromVersion: number): AppStore {
  if (!persisted || typeof persisted !== "object") return persisted as AppStore;
  const state = persisted as {
    activeView?: string;
    activeProjectId?: string | null;
    sidebarCollapsed?: boolean;
    onboardingComplete?: boolean;
    welcomeTourSeen?: boolean;
    liveTabOrder?: unknown;
    liveProjectOrder?: string[];
    sidebarAgentsView?: unknown;
    sidebarProjectsHeight?: unknown;
    sidebarView?: SidebarView;
  };
  if (fromVersion < 4) {
    const keys = Array.isArray(state.liveTabOrder) ? state.liveTabOrder : [];
    state.liveProjectOrder = projectOrderFromTabKeys(
      keys.filter((k): k is string => typeof k === "string"),
    );
    delete state.liveTabOrder;
  }
  if (fromVersion < 5) {
    state.sidebarView = isSidebarView(state.sidebarAgentsView) ? state.sidebarAgentsView : "agents";
    delete state.sidebarAgentsView;
    delete state.sidebarProjectsHeight;
  }
  if (fromVersion < 2 && state.activeView === "settings") {
    state.activeView = state.activeProjectId ? "workspace" : "projects";
  }
  // Users who finished onboarding before the tour existed are not new: skip it
  if (fromVersion < 3 && state.onboardingComplete) state.welcomeTourSeen = true;
  return state as unknown as AppStore;
}

/** Picking a project from the dashboard lands on its agents, not on whichever section was open
 *  before the dashboard */
const leaving = (s: AppStore, next: ActiveView): Partial<AppStore> =>
  s.activeView === "dashboard" && next !== "dashboard" ? { workspaceSection: "agents" } : {};

export const useAppStore = create<AppStore>()(
  persist(
    (set) => ({
      activeView: "projects",
      setActiveView: (view) => set((s) => ({ activeView: view, ...leaving(s, view) })),
      openDashboard: () => set(DASHBOARD),

      workspaceSection: "agents",
      setWorkspaceSection: (section) => set({ workspaceSection: section }),

      activeProjectId: null,
      setActiveProject: (id) =>
        set((s) => {
          const view = id ? "workspace" : "projects";
          return { activeProjectId: id, activeView: view, projectsFrom: null, ...leaving(s, view) };
        }),

      projectsFrom: null,
      openProjects: () =>
        set((s) =>
          s.activeView === "projects"
            ? {}
            : { activeView: "projects", projectsFrom: s.activeView, ...leaving(s, "projects") },
        ),
      closeProjects: () =>
        set((s) => {
          const to = s.projectsFrom ?? (s.activeProjectId ? "workspace" : null);
          return to ? { activeView: to, projectsFrom: null } : {};
        }),

      sidebarCollapsed: false,
      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),

      inboxMenuOpen: false,
      setInboxMenuOpen: (open) => set({ inboxMenuOpen: open }),

      addProjectOpen: false,
      setAddProjectOpen: (open) => set({ addProjectOpen: open }),

      commandPaletteOpen: false,
      setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),

      claudePlanUsage: false,
      setClaudePlanUsage: (on) => set({ claudePlanUsage: on }),

      projectsOrder: "auto",
      setProjectsOrder: (order) => set({ projectsOrder: order }),
      projectsFilter: "all",
      setProjectsFilter: (filter) => set({ projectsFilter: filter }),

      sidebarView: "agents",
      setSidebarView: (view) => set({ sidebarView: view }),
      openSidebarView: (view) => set({ sidebarView: view, sidebarCollapsed: false }),
      cycleSidebarView: () =>
        set((s) => ({
          sidebarView:
            SIDEBAR_VIEWS[(SIDEBAR_VIEWS.indexOf(s.sidebarView) + 1) % SIDEBAR_VIEWS.length] ??
            "agents",
          sidebarCollapsed: false,
        })),

      sidebarActiveOnly: false,
      setSidebarActiveOnly: (on) => set({ sidebarActiveOnly: on }),

      liveProjectOrder: [],
      setLiveProjectOrder: (order) => set({ liveProjectOrder: order }),

      onboardingComplete: false,
      setOnboardingComplete: (complete) => set({ onboardingComplete: complete }),

      companySeenAt: Date.now(),
      setCompanySeenAt: (at) => set({ companySeenAt: at }),
      dashboardMode: null,
      setDashboardMode: (mode) => set({ dashboardMode: mode }),
      inboxProject: null,
      openInbox: (projectId) =>
        set({ dashboardMode: "colabs", inboxProject: projectId, colabsView: ALL_COLABS }),
      colabsView: ALL_COLABS,
      showColabs: (channel, panel = null) => set({ colabsView: { channel, panel } }),
      setColabsPanel: (panel) => set((s) => ({ colabsView: { ...s.colabsView, panel } })),
      openNewColab: (projectId) =>
        set({
          ...DASHBOARD,
          dashboardMode: "colabs",
          inboxProject: null,
          inboxMenuOpen: false,
          colabsView: {
            channel: ALL_THREADS,
            panel: { kind: "newColab", firstMember: projectId },
          },
        }),
      colabsHelpHidden: false,
      setColabsHelpHidden: (hidden) => set({ colabsHelpHidden: hidden }),
      companyPickedId: null,
      setCompanyPickedId: (id) =>
        set((s) => (s.companyPickedId === id ? s : { companyPickedId: id })),
      companyView: "chat",
      setCompanyView: (view) => set({ companyView: view }),
      companySessionSide: "left",
      toggleCompanySessionSide: () =>
        set((s) => ({ companySessionSide: s.companySessionSide === "left" ? "right" : "left" })),
      companyChatFont: DEFAULT_CHAT_FONT,
      stepCompanyChatFont: (delta) =>
        set((s) => ({
          companyChatFont: Math.min(
            MAX_CHAT_FONT,
            Math.max(MIN_CHAT_FONT, s.companyChatFont + delta),
          ),
        })),
      companySessionSizes: { chat: 30, terminal: 55 },
      setCompanySessionSize: (view, percent) =>
        set((s) => ({ companySessionSizes: { ...s.companySessionSizes, [view]: percent } })),
      welcomeTourSeen: false,
      setWelcomeTourSeen: (seen) => set({ welcomeTourSeen: seen }),
    }),
    {
      name: "exegol-app-state",
      version: 5,
      migrate: migrateAppStore,
      partialize: (state) => ({
        activeProjectId: state.activeProjectId,
        activeView: state.activeView,
        sidebarCollapsed: state.sidebarCollapsed,
        onboardingComplete: state.onboardingComplete,
        welcomeTourSeen: state.welcomeTourSeen,
        liveProjectOrder: state.liveProjectOrder,
        sidebarView: state.sidebarView,
        sidebarActiveOnly: state.sidebarActiveOnly,
        projectsOrder: state.projectsOrder,
        projectsFilter: state.projectsFilter,
        claudePlanUsage: state.claudePlanUsage,
        companySeenAt: state.companySeenAt,
        dashboardMode: state.dashboardMode,
        colabsHelpHidden: state.colabsHelpHidden,
        companySessionSide: state.companySessionSide,
        companySessionSizes: state.companySessionSizes,
        companyChatFont: state.companyChatFont,
      }),
    },
  ),
);
