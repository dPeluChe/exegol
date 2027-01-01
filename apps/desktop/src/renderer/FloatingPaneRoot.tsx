import { lazy, Suspense } from "react";
import { LoadingSpinner } from "./components/common";
import { LinkMenuHost } from "./components/common/LinkMenuHost";
import { ToastStack } from "./components/common/ToastStack";
import { FloatingBrowser } from "./FloatingBrowser";
import { FloatingChat } from "./FloatingChat";
import { FloatingGenUi } from "./FloatingGenUi";
import { useSettingsSync } from "./hooks/use-settings-sync";
import { useTheme } from "./hooks/use-theme";
import { useWindowCloseKeys } from "./hooks/use-window-close-keys";
import { COMMANDER_CHAT_PANE } from "./lib/floating-chat";

// Lazy — only the terminal case needs xterm.js, no reason to pull it for browser floats
const TerminalInstance = lazy(() =>
  import("./components/terminal/TerminalInstance").then((m) => ({ default: m.TerminalInstance })),
);

/**
 * Parameters passed to the floating window via query string.
 * See `apps/desktop/src/main/windows/floating.ts#buildUrl`.
 */
type FloatingType = "terminal" | "browser" | "chat" | "ui";

interface FloatingParams {
  paneId: string;
  type: FloatingType;
  title: string;
  agentId?: string;
  url?: string;
  projectId?: string;
  /** The device size its pane showed the page at, "WxH" */
  viewport?: string;
}

function parseParams(): FloatingParams | null {
  const p = new URLSearchParams(window.location.search);
  const paneId = p.get("floatingPane");
  const type = p.get("floatingType") as FloatingType | null;
  if (!paneId || !type) return null;
  return {
    paneId,
    type,
    title: p.get("floatingTitle") ?? "Floating",
    agentId: p.get("floatingAgentId") ?? undefined,
    url: p.get("floatingUrl") ?? undefined,
    projectId: p.get("floatingProjectId") ?? undefined,
    viewport: p.get("floatingViewport") ?? undefined,
  };
}

/** Top-level component for a floating pane window (minimal chrome + content). */
const closeFloating = () => window.api.floating.selfClose();

export function FloatingPaneRoot() {
  useTheme();
  useSettingsSync();
  useWindowCloseKeys(closeFloating);
  const params = parseParams();

  if (!params) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-bg-primary">
        <p className="text-xs text-text-muted">Missing floating pane parameters</p>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col bg-bg-primary">
      {/* An agent's UI draws its own header: which project asks, the sessions, the drag area */}
      {params.type !== "ui" && <FloatingTitleBar title={params.title} type={params.type} />}
      <div className="flex-1 overflow-hidden">
        {params.type === "terminal" && params.agentId && (
          <Suspense fallback={<LoadingSpinner label="Loading terminal..." className="h-full" />}>
            <TerminalInstance agentId={params.agentId} />
          </Suspense>
        )}
        {params.type === "browser" && params.url && (
          <FloatingBrowser
            paneId={params.paneId}
            url={params.url}
            projectId={params.projectId}
            initialSizeKey={params.viewport}
          />
        )}
        {params.type === "chat" && params.agentId && (
          <FloatingChat
            agentId={params.agentId}
            title={params.title}
            speak={params.paneId === COMMANDER_CHAT_PANE}
          />
        )}
        {params.type === "ui" && <FloatingGenUi />}
      </div>
      <ToastStack />
      <LinkMenuHost />
    </div>
  );
}

function FloatingTitleBar({ title, type }: { title: string; type: FloatingType }) {
  const toggleDevTools = () => window.api.floating.selfToggleDevTools();
  return (
    <div
      className="flex h-7 shrink-0 items-center border-b border-border bg-bg-secondary pl-[72px] pr-1"
      style={{ WebkitAppRegion: "drag" } as React.CSSProperties}
    >
      <div className="flex-1 truncate text-[10px] font-medium text-text-secondary">{title}</div>
      <div
        className="flex items-center gap-0.5"
        style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties}
      >
        {type === "browser" && (
          <button
            type="button"
            onClick={toggleDevTools}
            className="flex h-5 items-center justify-center rounded px-1.5 text-[9px] text-text-muted hover:bg-white/10 hover:text-text-primary"
            title="Toggle DevTools"
          >
            Inspect
          </button>
        )}
        <button
          type="button"
          onClick={closeFloating}
          className="flex h-5 w-5 items-center justify-center rounded text-text-muted hover:bg-red-400/80 hover:text-white"
          title="Close floating pane"
        >
          ×
        </button>
      </div>
    </div>
  );
}
