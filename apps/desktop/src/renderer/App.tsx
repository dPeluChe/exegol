import { TooltipProvider } from "@exegol/ui";
import { lazy, Suspense } from "react";
import { Panel, PanelGroup } from "react-resizable-panels";
import { LoadingSpinner } from "./components/common";
import { CloseConfirmHost } from "./components/common/CloseConfirmHost";
import { LinkMenuHost } from "./components/common/LinkMenuHost";
import { PanelDivider } from "./components/common/PanelDivider";
import { RestartTerminalsHost } from "./components/common/RestartTerminalsDialog";
import { SidecarHealthBanner } from "./components/common/SidecarHealthBanner";
import { ToastStack } from "./components/common/ToastStack";
import { UpdateBanner } from "./components/common/UpdateBanner";
import { DictationOverlay } from "./components/dictation/DictationOverlay";
import { CaptureDialog } from "./components/layout/CaptureDialog";
import { CliUpdatesNotice } from "./components/layout/CliUpdatesNotice";
import { WhatsNewAfterUpdate } from "./components/layout/ReleaseNotesDialog";
import { RepoCommandsReview } from "./components/layout/RepoCommandsReview";
import { Sidebar } from "./components/layout/Sidebar";
import { SidebarRail } from "./components/layout/SidebarRail";
import { StatusBar } from "./components/layout/StatusBar";
import { TitleBar } from "./components/layout/TitleBar";
import { TerminalFileWindow } from "./components/terminal/TerminalFileWindow";
import { PaneSwitcher } from "./components/workspace/PaneSwitcher";
import { loadChatMarkdown } from "./components/workspace/sections/ChatMarkdown";
import { WorkspaceView } from "./components/workspace/WorkspaceView";
import { ProjectProvider } from "./contexts/ProjectContext";
import { useActiveViewSync } from "./hooks/use-active-view-sync";
import { useAutoSelectProject } from "./hooks/use-auto-select-project";
import { useCliRestarts, useCliSelfUpdates, useCommanderRestarts } from "./hooks/use-cli-updates";
import { useCommanderAlerts } from "./hooks/use-commander-alerts";
import { useDeepLink } from "./hooks/use-deeplink";
import { useDictation } from "./hooks/use-dictation";
import { useFleetSync } from "./hooks/use-fleet-sync";
import { useFloatingPaneSync } from "./hooks/use-floating-pane-sync";
import { useGenUiSignals } from "./hooks/use-gen-ui-signals";
import { useHotkeys } from "./hooks/use-hotkeys";
import { useIdleSuspend } from "./hooks/use-idle-suspend";
import { useInboxSync } from "./hooks/use-inbox";
import { useMountEffect } from "./hooks/use-mount-effect";
import { useNotesSync } from "./hooks/use-notes";
import { usePanelessAgentSweep } from "./hooks/use-paneless-agent-sweep";
import { usePreloadTerminalFont } from "./hooks/use-preload-terminal-font";
import { useAutoResumeLost, useRelaunchMissedResume } from "./hooks/use-resume-agent";
import { useSettingsSync } from "./hooks/use-settings-sync";
import { useStopClosedViews } from "./hooks/use-stop-closed-views";
import { useTheme } from "./hooks/use-theme";
import { useToastEvents } from "./hooks/use-toast-events";
import { useProjectsSync } from "./hooks/use-trpc";
import { useUpdateStatusSync } from "./hooks/use-update-status";
import { useWatchFollow } from "./hooks/use-watch-follow";
import { useWorktreesHeavy } from "./hooks/use-worktrees-heavy";
import { PerfRegion, startPerfMonitor } from "./lib/perf-monitor";
import { useAppStore } from "./stores/app";

// Lazy: rarely-used surfaces are not needed on first paint.
// ProjectList: only when there are no projects or user clicks "Add project".
// CommandPalette: only opens on ⌘K.
// Settings live in their own BrowserWindow (T120) — not lazy-loaded here.
const ProjectList = lazy(() =>
  import("./components/projects/ProjectList").then((m) => ({ default: m.ProjectList })),
);
const CommandPalette = lazy(() =>
  import("./components/CommandPalette").then((m) => ({ default: m.CommandPalette })),
);
// WelcomeTour: once after onboarding, or when reopened from the command palette.
const WelcomeTour = lazy(() =>
  import("./components/onboarding/WelcomeTour").then((m) => ({ default: m.WelcomeTour })),
);
// OnboardingWizard: only rendered for first-run users with zero projects (T148).
const OnboardingWizard = lazy(() =>
  import("./components/onboarding/OnboardingWizard").then((m) => ({
    default: m.OnboardingWizard,
  })),
);

/** App-wide hooks, rendered last (their effects run after the tree's), so an agents push no longer
 *  re-renders App */
function AppEffects() {
  useHotkeys();
  useDictation();
  useToastEvents();
  useTheme();
  useAutoSelectProject();
  useDeepLink();
  useFloatingPaneSync();
  usePanelessAgentSweep();
  useSettingsSync();
  usePreloadTerminalFont();
  useUpdateStatusSync();
  useAutoResumeLost();
  useRelaunchMissedResume();
  useCliRestarts();
  useInboxSync();
  useNotesSync();
  useProjectsSync();
  useCommanderRestarts();
  useCommanderAlerts();
  useGenUiSignals();
  useCliSelfUpdates();
  useFleetSync();
  useActiveViewSync();
  useIdleSuspend();
  useWorktreesHeavy();
  useMountEffect(() => {
    const timer = setTimeout(loadChatMarkdown, 5_000);
    return () => clearTimeout(timer);
  });
  useWatchFollow();
  useStopClosedViews();
  useMountEffect(startPerfMonitor);
  return null;
}

export default function App() {
  const activeView = useAppStore((s) => s.activeView);
  const sidebarCollapsed = useAppStore((s) => s.sidebarCollapsed);
  const activeProjectId = useAppStore((s) => s.activeProjectId);
  // Projects opens over the workspace (as the Dashboard does): its panes stay mounted and sized
  const showWorkspace = activeView !== "projects" || activeProjectId !== null;

  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex h-screen w-screen flex-col bg-bg-primary">
        <PerfRegion id="titlebar">
          <TitleBar />
        </PerfRegion>
        <WhatsNewAfterUpdate />
        <CliUpdatesNotice />
        <CloseConfirmHost />
        <RestartTerminalsHost />
        <UpdateBanner />
        <SidecarHealthBanner />

        <div className="relative flex-1 overflow-hidden">
          {showWorkspace && (
            <div className="flex h-full">
              {/* Collapsed = icon rail, not gone */}
              {sidebarCollapsed && (
                <PerfRegion id="sidebar">
                  <SidebarRail />
                </PerfRegion>
              )}
              <PanelGroup
                direction="horizontal"
                autoSaveId="exegol-layout"
                className="min-w-0 flex-1"
              >
                {!sidebarCollapsed && (
                  <>
                    <Panel id="sidebar" order={1} defaultSize={20} minSize={10} maxSize={40}>
                      <PerfRegion id="sidebar">
                        <Sidebar />
                      </PerfRegion>
                    </Panel>
                    <PanelDivider />
                  </>
                )}
                <Panel id="main" order={2} defaultSize={80}>
                  {/* Same element for workspace and dashboard: switching keeps every pane mounted */}
                  <ProjectProvider>
                    <WorkspaceView />
                  </ProjectProvider>
                </Panel>
              </PanelGroup>
            </div>
          )}
          {activeView === "projects" && (
            <div className={showWorkspace ? "absolute inset-0 z-20 bg-bg-primary" : "h-full"}>
              <Suspense fallback={<LoadingSpinner className="h-full" />}>
                <ProjectList />
              </Suspense>
            </div>
          )}
        </div>

        <PerfRegion id="statusbar">
          <StatusBar />
        </PerfRegion>
        <ToastStack />
        <PaneSwitcher />
        <TerminalFileWindow />
        <LinkMenuHost />
        <CaptureDialog />
        <RepoCommandsReview />
        <DictationOverlay />
        <Suspense fallback={null}>
          <CommandPalette />
        </Suspense>
        <Suspense fallback={null}>
          <OnboardingWizard />
        </Suspense>
        <Suspense fallback={null}>
          <WelcomeTour />
        </Suspense>
        <AppEffects />
      </div>
    </TooltipProvider>
  );
}
