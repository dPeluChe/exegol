import { paneZoomKey, type ZoomAction } from "@exegol/shared";
import { useEffect } from "react";
import { focusAddressBar } from "../lib/address-bar";
import { closeActivePane, reopenClosed } from "../lib/close-target";
import { appChord, chordKey, IS_MAC, windowKey } from "../lib/keymap";
import { goToShortcut } from "../lib/live-tabs";
import { cyclePane, focusActivePane, focusDashboard, paneRoot } from "../lib/pane-focus";
import { openRestartTerminals } from "../lib/restart-terminals";
import { addTabAndFocus, splitActivePane, terminalForActivePane } from "../lib/split-terminal";
import { jumpToAgent, sortAttentionItems, useAgentStore } from "../stores/agents";
import { useAppStore } from "../stores/app";
import { getActivePaneId, getProjectState, useWorkspaceStore } from "../stores/workspace";

export function useHotkeys() {
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const setActiveView = useAppStore((s) => s.setActiveView);

  // Rule 4: external system sync — global keyboard event listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Cmd on macOS, Ctrl+Shift elsewhere (lib/keymap): Ctrl alone belongs to the terminal.
      // Below, "Cmd" and "Shift" read as that chord and its variant
      const chord = appChord(e);
      if (!chord) return;
      const key = chordKey(e);

      // Cmd+B: toggle the sidebar; Cmd+Shift+B: its next view
      if (key === "b") {
        e.preventDefault();
        if (chord.shift) useAppStore.getState().cycleSidebarView();
        else toggleSidebar();
        return;
      }

      // Cmd+Shift+T: reopen the last closed tab or pane; Cmd+T: new workspace tab
      if (key === "t") {
        e.preventDefault();
        if (chord.shift) void reopenClosed();
        else addTabAndFocus();
        return;
      }

      // Cmd+= / Cmd+- / Cmd+0 on a focused browser pane zoom its page; elsewhere Cmd+0 is a
      // project and the app menu zooms Exegol. A focused page gets them from main (onZoomKey)
      const zoom = paneZoomKey(
        {
          meta: e.metaKey,
          control: e.ctrlKey,
          shift: e.shiftKey,
          alt: e.altKey,
          code: e.code,
          key: e.key,
        },
        IS_MAC,
      );
      const zoomPane = zoom ? focusedBrowserPaneId() : null;
      if (zoom && zoomPane) {
        e.preventDefault();
        zoomBrowserPane(zoomPane, zoom);
        return;
      }

      // Off macOS (no menu bar): Exegol's zoom and Quit (lib/keymap windowKey)
      const winKey = windowKey(e);
      if (winKey) {
        e.preventDefault();
        if (winKey === "quit") window.api.app.quit();
        else window.api.app.zoom(winKey);
        return;
      }

      // Cmd+L / Cmd+R on a focused browser pane: its address bar / its page (macOS gets them
      // through the app menu, which also fires while the page itself has the focus). Off macOS
      // Cmd+R with no browser pane reloads the window, as the macOS menu does
      if (key === "l" && focusBrowserAddress()) {
        e.preventDefault();
        return;
      }
      if (key === "r" && (!IS_MAC || focusedBrowserPaneId())) {
        e.preventDefault();
        reloadFocusedBrowserOrWindow();
        return;
      }

      // Cmd+W: Close focused pane (or tab if last pane) + stop terminal agents
      if (key === "w") {
        e.preventDefault();
        void closeActivePane();
        return;
      }

      // Cmd+,: Open Settings (separate BrowserWindow, T120)
      if (key === ",") {
        e.preventDefault();
        window.api.settings.open();
        return;
      }

      // Cmd+K or Cmd+Shift+P: Toggle Command Palette (Ctrl+Shift+P too, where the chord is Ctrl+Shift)
      if (key === "k" || (key === "p" && (chord.shift || !IS_MAC))) {
        e.preventDefault();
        const app = useAppStore.getState();
        app.setCommandPaletteOpen(!app.commandPaletteOpen);
        return;
      }

      // Cmd+Shift+I: the active project's inbox
      if (chord.shift && key === "i") {
        e.preventDefault();
        const app = useAppStore.getState();
        app.setInboxMenuOpen(!app.inboxMenuOpen);
        return;
      }

      // Cmd+Shift+A: the Projects view, and from there Add Project
      if (chord.shift && key === "a") {
        e.preventDefault();
        const app = useAppStore.getState();
        if (app.activeView === "projects") app.setAddProjectOpen(true);
        else app.openProjects();
        return;
      }

      // Cmd+Shift+D: Split vertical
      if (chord.shift && key === "d") {
        e.preventDefault();
        splitActivePane("vertical");
        return;
      }

      // Cmd+D: Split horizontal
      if (key === "d") {
        e.preventDefault();
        splitActivePane("horizontal");
        return;
      }

      // Cmd+Y: a shell beside the focused pane, in its folder (in it when it is an empty launcher)
      if (key === "y" && !chord.shift) {
        e.preventDefault();
        void terminalForActivePane();
        return;
      }

      // Cmd+Shift+N: Parallel spawn dialog (T65)
      if (chord.shift && key === "n") {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("exegol:spawn-parallel"));
        return;
      }

      // Cmd+N: New Agent (open spawn dialog)
      if (key === "n") {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("exegol:spawn-agent"));
        return;
      }

      // ── Workspace tab navigation (T42) ────────────────────────────────

      // Cmd+Shift+]: Next workspace tab
      if (chord.shift && key === "]") {
        e.preventDefault();
        navigateWorkspaceTab("next");
        return;
      }

      // Cmd+Shift+[: Previous workspace tab
      if (chord.shift && key === "[") {
        e.preventDefault();
        navigateWorkspaceTab("prev");
        return;
      }

      // Cmd+J: Jump to the next agent needing attention (T141)
      if (key === "j") {
        e.preventDefault();
        jumpToNextAttention();
        return;
      }

      // Cmd+/ (Cmd+?): Show keyboard shortcuts overlay
      if (key === "/") {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("exegol:show-shortcuts"));
        return;
      }

      const digit = /^[0-9]$/.test(key) ? key : undefined;

      // Cmd+1: Dashboard; Cmd+2-9, 0: a project, as it was left (lib/live-tabs)
      if (digit && !chord.alt && !chord.shift) {
        e.preventDefault();
        if (digit === "1") {
          useAppStore.getState().openDashboard();
          focusDashboard();
          return;
        }
        const flash = goToShortcut(digit);
        if (flash) {
          focusActivePane();
          window.dispatchEvent(new CustomEvent("exegol:live-tab-flash", { detail: flash }));
        }
        return;
      }

      // Cmd+Option+1-9: workspace tab of the current project by position
      if (digit && digit !== "0" && chord.alt) {
        e.preventDefault();
        const ws = useWorkspaceStore.getState();
        const index = Number(digit) - 1;
        const tab = getProjectState().tabs[index];
        if (tab) {
          ws.setActiveTab(tab.id);
          if (useAppStore.getState().activeView !== "workspace") {
            setActiveView("workspace");
          }
          focusActivePane();
        }
        return;
      }

      // Cmd+] / Cmd+[: next or previous pane of this tab (plain Tab belongs to the terminal:
      // shell completion, Claude). chordKey reads e.code: the bracket keys move on other layouts
      if (!chord.shift && (key === "]" || key === "[")) {
        e.preventDefault();
        cyclePane(key === "]" ? "next" : "prev");
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    const unsubZoom = window.api.browser.onZoomKey(({ paneId, action }) =>
      zoomBrowserPane(paneId, action),
    );

    // Also listen for menu-driven actions from the macOS app menu. The
    // menu routes Cmd+W to "menu:close-pane" so the OS default "Close
    // Window" never fires.
    const unsubMenu = window.api.onMenuAction((action) => {
      if (action === "new-tab") {
        addTabAndFocus();
      } else if (action === "close-pane") {
        void closeActivePane();
      } else if (action === "reload") {
        reloadFocusedBrowserOrWindow();
      } else if (action === "focus-location") {
        focusBrowserAddress();
      } else if (action === "open-dashboard") {
        useAppStore.getState().openDashboard();
      } else if (action === "report-bug") {
        window.dispatchEvent(new CustomEvent("exegol:report-bug"));
      } else if (action === "restart-terminals") {
        openRestartTerminals();
      }
    });

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      unsubMenu();
      unsubZoom();
    };
  }, [toggleSidebar, setActiveView]);
}

/** The browser pane on screen with focus, if that is what has it */
function focusedBrowserPaneId(): string | null {
  const paneId = getActivePaneId();
  const pane = paneId ? getProjectState().panes[paneId] : undefined;
  return useAppStore.getState().activeView === "workspace" && pane?.type === "browser"
    ? pane.id
    : null;
}

function zoomBrowserPane(paneId: string, action: ZoomAction): void {
  window.dispatchEvent(new CustomEvent("exegol:zoom-pane", { detail: { paneId, action } }));
}

function focusBrowserAddress(): boolean {
  const paneId = focusedBrowserPaneId();
  const root = paneId && paneRoot(paneId);
  return !!root && focusAddressBar(root);
}

/** Cmd+R: the page of the browser pane on screen with focus, else the window as before */
function reloadFocusedBrowserOrWindow(): void {
  const paneId = focusedBrowserPaneId();
  if (paneId) {
    window.dispatchEvent(new CustomEvent("exegol:reload-pane", { detail: { paneId } }));
    return;
  }
  window.location.reload();
}

/**
 * Jump to the next unread attention item (T141), cycling past the currently
 * focused agent so repeated presses walk the queue. Falls back to any item
 * (including already-read/pinned) if nothing is unread.
 */
function jumpToNextAttention(): void {
  const { attentionItems, focusedAgentId } = useAgentStore.getState();
  const queue = sortAttentionItems(Object.values(attentionItems));
  if (queue.length === 0) return;

  const unread = queue.filter((i) => !i.read);
  const pool = unread.length > 0 ? unread : queue;
  const currentIndex = pool.findIndex((i) => i.agentId === focusedAgentId);
  const next = pool[(currentIndex + 1) % pool.length];
  if (next) jumpToAgent(next.agentId, next.projectId);
}

/** Cycle through workspace tabs (next/prev) */
function navigateWorkspaceTab(direction: "next" | "prev"): void {
  const { setActiveTab } = useWorkspaceStore.getState();
  const { tabs, activeTabId } = getProjectState();
  if (tabs.length <= 1) return;
  const currentIndex = tabs.findIndex((t) => t.id === activeTabId);
  const nextIndex =
    direction === "next"
      ? (currentIndex + 1) % tabs.length
      : (currentIndex - 1 + tabs.length) % tabs.length;
  const nextTab = tabs[nextIndex];
  if (nextTab) {
    setActiveTab(nextTab.id);
    focusActivePane();
  }
}
