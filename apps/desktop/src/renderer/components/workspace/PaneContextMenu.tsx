import { LIVE_STATUSES, RUNNING_STATUSES } from "@exegol/shared";
import {
  ArrowDownToLine,
  ArrowUpToLine,
  Camera,
  Clipboard,
  ClipboardPaste,
  Columns,
  Equal,
  Eraser,
  Globe,
  MoveRight,
  OctagonX,
  Pencil,
  PictureInPicture2,
  RefreshCw,
  RotateCcw,
  Rows,
  Send,
  Smartphone,
  TerminalSquare,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { useSimulatorAvailable } from "../../hooks/use-simulator";
import { interruptTerminal, kickTerminal } from "../../lib/dispatch-refit";
import { appKeys, editKeys } from "../../lib/keymap";
import { movePane, paneMoveTargets } from "../../lib/move-pane";
import { isShellish, restartTerminal } from "../../lib/split-terminal";
import { useAgentStore } from "../../stores/agents";
import { useCliRestartStore } from "../../stores/cli-restarts";
import type { PaneType } from "../../stores/workspace";
import { ContextMenu, type MenuItem, MenuItemsPage, type MenuSection } from "../common/ContextMenu";
import { SendSelectionMenu } from "../terminal/SendToList";
import { selectionSourceFor } from "../terminal/use-send-to";

interface PaneContextMenuProps {
  tabId: string;
  paneId: string;
  paneType: PaneType;
  agentId?: string;
  isSplitPane: boolean;
  /** macOS with Xcode: offers Split with Simulator */
  simulator?: boolean;
  onSplit: (direction: "horizontal" | "vertical", newType?: PaneType) => void;
  /** A shell beside this pane, in the folder it works in (lib/split-terminal) */
  onSplitTerminal: () => void;
  onEqualize: () => void;
  onClose: () => void;
  /** Only wired for terminal/browser panes — undefined hides the menu entry */
  onFloat?: () => void;
  onScrollTop?: () => void;
  onScrollBottom?: () => void;
  /** Browser panes: save the page as an image */
  onScreenshot?: () => void;
  children: React.ReactNode;
}

type MenuActions = Omit<PaneContextMenuProps, "children">;

const present = (items: (MenuItem | false | undefined)[]): MenuItem[] =>
  items.filter((item): item is MenuItem => Boolean(item));

function clipboardSection(paneId: string, selection: string): MenuItem[] {
  const source = selectionSourceFor(paneId);
  const status = source && useAgentStore.getState().agents[source.agentId]?.status;
  return present([
    selection.length > 0 && {
      label: "Copy",
      icon: Clipboard,
      shortcut: source ? appKeys("Cmd+C") : editKeys("Cmd+C"),
      action: () => void navigator.clipboard.writeText(selection).catch(() => {}),
    },
    source?.paste !== undefined &&
      status !== undefined &&
      RUNNING_STATUSES.has(status) && {
        label: "Paste",
        icon: ClipboardPaste,
        shortcut: appKeys("Cmd+V"),
        action: () =>
          void navigator.clipboard
            .readText()
            .then((text) => text && source.paste?.(text))
            .catch(() => {}),
      },
  ]);
}

function terminalActionsSection({
  agentId,
  paneId,
  onScrollTop,
  onScrollBottom,
}: MenuActions): MenuItem[] {
  const items = present([
    onScrollTop && { label: "Scroll to Top", icon: ArrowUpToLine, action: onScrollTop },
    onScrollBottom && { label: "Scroll to Bottom", icon: ArrowDownToLine, action: onScrollBottom },
  ]);
  // T155 (verify session): manual repaint escape hatch — refit + SIGWINCH
  // jiggle for alt-screen TUIs that come back black after a reload.
  if (agentId) {
    // T160: alias = the agent_send addressing name; the SessionAlias chip in
    // the toolbar listens for this event and enters edit mode.
    items.push({
      label: "Rename Session",
      icon: Pencil,
      action: () =>
        window.dispatchEvent(new CustomEvent("exegol:rename-session", { detail: { agentId } })),
    });
    items.push({
      label: "Clear Terminal",
      icon: Eraser,
      action: () =>
        window.dispatchEvent(new CustomEvent("exegol:clear-terminal", { detail: { agentId } })),
    });
    items.push({
      label: "Refresh Terminal",
      icon: RefreshCw,
      action: () => kickTerminal(agentId),
    });
    items.push({
      label: "Send Interrupt",
      icon: OctagonX,
      shortcut: "Ctrl+C",
      action: () => interruptTerminal(agentId),
    });
    // A plain terminal, or a row the store no longer has: an agent session has Suspend and Resume
    const agent = useAgentStore.getState().agents[agentId];
    if (!agent || isShellish(agent)) {
      items.push({
        label: "Restart Terminal",
        icon: RotateCcw,
        action: () => void restartTerminal(paneId),
      });
    } else if (
      LIVE_STATUSES.has(agent.status) &&
      !agent.launchedInShell &&
      // A restart already waiting (an update included) keeps its own terms: its chip answers it
      !useCliRestartStore.getState().pending[agentId]
    ) {
      // Suspend + Resume in this pane, after its turn if it is working (stores/cli-restarts)
      items.push({
        label: "Restart Session",
        icon: RotateCcw,
        action: () => useCliRestartStore.getState().request(agentId),
      });
    }
  }
  return items;
}

function browserSection({ onScreenshot }: MenuActions): MenuItem[] {
  return present([
    onScreenshot && { label: "Save Screenshot...", icon: Camera, action: onScreenshot },
  ]);
}

/** One entry: the tabs it can move to open as a page of the menu */
function moveSection({ paneId }: MenuActions): MenuItem[] {
  const targets = paneMoveTargets(paneId).map((target) => ({
    id: `move:${target.tabId}`,
    label: target.tabId === "new" ? "New Tab" : target.label,
    icon: MoveRight,
    action: () => movePane(paneId, target.tabId),
  }));
  if (targets.length === 0) return [];
  return [
    {
      label: "Move to Tab",
      icon: MoveRight,
      action: () => {},
      page: ({ back, done }) => (
        <MenuItemsPage title="Move to Tab" items={targets} back={back} done={done} />
      ),
    },
  ];
}

function splitSection({
  isSplitPane,
  simulator,
  onSplit,
  onSplitTerminal,
  onFloat,
  onEqualize,
}: MenuActions): MenuItem[] {
  return [
    {
      label: "Split Horizontally",
      icon: Columns,
      shortcut: "⌘D",
      action: () => onSplit("horizontal"),
    },
    { label: "Split Vertically", icon: Rows, shortcut: "⌘⇧D", action: () => onSplit("vertical") },
    { label: "Split with Browser", icon: Globe, action: () => onSplit("horizontal", "browser") },
    { label: "Split with Terminal", icon: TerminalSquare, shortcut: "⌘Y", action: onSplitTerminal },
    ...(simulator
      ? [
          {
            label: "Split with Simulator",
            icon: Smartphone,
            action: () => onSplit("horizontal", "simulator"),
          },
        ]
      : []),
    ...(onFloat ? [{ label: "Float to Window", icon: PictureInPicture2, action: onFloat }] : []),
    ...(isSplitPane ? [{ label: "Equalize Splits", icon: Equal, action: onEqualize }] : []),
  ];
}

function buildMenuSections(
  actions: MenuActions,
  selection: string,
  sendPage?: MenuItem["page"],
): MenuSection[] {
  const isTerminal = actions.paneType === "terminal";
  const send: MenuItem[] = sendPage
    ? [{ label: "Send selection to", icon: Send, action: () => {}, page: sendPage }]
    : [];
  const candidates = [
    ...(isTerminal
      ? [[...send, ...clipboardSection(actions.paneId, selection)], terminalActionsSection(actions)]
      : []),
    browserSection(actions),
    splitSection(actions),
    moveSection(actions),
  ];
  return [
    ...candidates.filter((items) => items.length > 0).map((items) => ({ items })),
    {
      items: [
        {
          label: `Close ${isTerminal ? "Terminal" : "Pane"}`,
          icon: Trash2,
          action: actions.onClose,
          danger: true,
        },
      ],
    },
  ];
}

export function PaneContextMenu({ children, ...actions }: PaneContextMenuProps) {
  const simulator = useSimulatorAvailable();
  // The selection when the menu opened: a TUI repaint or mouse report can clear it before a pick
  const [openedWith, setOpenedWith] = useState("");
  const readSelection = () =>
    actions.paneType === "terminal"
      ? (selectionSourceFor(actions.paneId)?.getSelection() ?? "")
      : "";

  const sendPage = (): MenuItem["page"] => {
    const live = actions.paneType === "terminal" ? selectionSourceFor(actions.paneId) : undefined;
    if (!live || !openedWith) return undefined;
    const source = { ...live, getSelection: () => live.getSelection() || openedWith };
    return ({ back, done }) => <SendSelectionMenu source={source} onBack={back} onDone={done} />;
  };

  // Built on open only: the move list reads the tabs and sessions of that moment
  return (
    <ContextMenu
      onOpen={() => setOpenedWith(readSelection())}
      sections={() => buildMenuSections({ ...actions, simulator }, openedWith, sendPage())}
    >
      {children}
    </ContextMenu>
  );
}
