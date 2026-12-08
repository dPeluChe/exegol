import { type AgentAccessMode, type IsolationMode, LIVE_STATUSES } from "@exegol/shared";
import { cn } from "@exegol/ui";
import {
  AlertCircle,
  Bot,
  ExternalLink,
  FolderTree,
  Github,
  Loader2,
  MessageSquare,
  Play,
  TerminalSquare,
  X,
} from "lucide-react";
import { relaunchState } from "../../lib/launch-here";
import { openInBrowser } from "../../lib/open-in-browser";
import { trpcMutate } from "../../lib/trpc-client";
import { AccessModeBadge } from "../common/AccessModeBadge";
import { ChipLabel } from "../common/ChipLabel";
import { McpStatusIndicator } from "../common/McpStatusIndicator";
import { type QuietAgent, QuietControls } from "../common/QuietControls";
import { SessionAlias } from "../common/SessionAlias";
import { WatchToggle } from "../common/WatchToggle";
import { PaneDragHandle } from "../workspace/PaneDragHandle";
import { BranchMenu } from "./BranchMenu";
import { CliUpdateControl } from "./CliUpdateControl";
import { FollowUpControl } from "./FollowUpControl";
import { ISOLATION_LABEL } from "./isolation-label";
import { MainSessionControl } from "./MainSessionControl";

interface TerminalToolbarProps {
  /** The workspace pane showing it: a grip before the name drags it to another tab */
  paneId?: string;
  /** T160: live agent identity for the session-name chip (omit for shells). */
  agent?: QuietAgent | null;
  accessMode?: AgentAccessMode | null;
  isolationMode?: IsolationMode | null;
  branchName?: string | null;
  /** Uncommitted files in the working tree (0 hides the chip) */
  dirtyCount?: number;
  viewMode: "terminal" | "chat";
  onToggleView: () => void;
  /** T128: a localhost URL seen in the output */
  preview?: { previewUrl: string | null; openPreview: () => void; dismissPreview: () => void };
  /** The repo's web page (origin remote) */
  repoUrl?: string | null;
  /** Open a URL in a browser pane next to this terminal */
  onOpenRepo?: (url: string) => void;
  /** Files panel beside the terminal */
  filesOpen?: boolean;
  onToggleFiles?: () => void;
  /** Opens the launcher over this terminal (a plain shell, or a CLI typed in one) */
  onLaunchHere?: () => void;
}

export function TerminalToolbar({
  paneId,
  agent,
  accessMode,
  isolationMode,
  branchName,
  dirtyCount = 0,
  viewMode,
  onToggleView,
  preview,
  repoUrl,
  onOpenRepo,
  filesOpen,
  onToggleFiles,
  onLaunchHere,
}: TerminalToolbarProps) {
  return (
    // The pane's hover actions (float, split, close) sit over the right edge: a pane's toolbar
    // keeps that strip free and clips, and under 56rem its chips show only their icons
    <div
      className={cn(
        "@container/toolbar flex min-w-0 shrink-0 items-center gap-2 overflow-hidden border-b border-border/40 px-2 py-0.5",
        paneId && "pr-46",
      )}
    >
      {paneId && <PaneDragHandle paneId={paneId} className="-mr-1 h-4 w-3.5 shrink-0" />}
      {agent && agent.cliType !== "shell" && (
        <SessionControls agent={agent} onLaunchHere={onLaunchHere} />
      )}
      {agent?.cliType === "shell" && onLaunchHere && (
        <button
          type="button"
          onClick={onLaunchHere}
          className="flex shrink-0 items-center gap-1 text-[9px] text-text-muted transition-colors hover:text-text-primary"
          title="Launch an agent in this pane, in this terminal's folder, connected to Exegol (the terminal closes)"
        >
          <Bot className="h-2.5 w-2.5" />
          <ChipLabel>Launch agent</ChipLabel>
        </button>
      )}
      {agent && agent.cliType !== "shell" && (
        <McpStatusIndicator agentId={agent.id} accessMode={accessMode} />
      )}
      {branchName ||
      dirtyCount > 0 ||
      agent?.prWatch ||
      // A git session's last turn stays reachable on a detached HEAD, ended or not
      (isolationMode && agent && agent.cliType !== "shell") ? (
        <BranchMenu
          agent={agent ?? null}
          isolation={isolationMode ?? null}
          branchName={branchName ?? null}
          dirtyCount={dirtyCount}
          repoUrl={repoUrl}
          onOpenInPane={onOpenRepo}
        />
      ) : (
        <>
          {isolationMode && <IsolationModeBadge mode={isolationMode} branchName={branchName} />}
          {repoUrl && <RepoLink url={repoUrl} onOpenInPane={onOpenRepo} />}
        </>
      )}
      {onToggleFiles && (
        <button
          type="button"
          onClick={onToggleFiles}
          className={cn(
            "flex shrink-0 items-center gap-1 text-[9px] transition-colors hover:text-text-primary",
            filesOpen ? "text-accent" : "text-text-muted",
          )}
          title={
            filesOpen
              ? "Hide files"
              : "Project files beside the terminal (drag one in to type its path)"
          }
        >
          <FolderTree className="h-2.5 w-2.5" />
          <ChipLabel>Files</ChipLabel>
        </button>
      )}
      {accessMode && accessMode !== "write" && <AccessModeBadge mode={accessMode} />}
      <TerminalViewToggle viewMode={viewMode} onToggle={onToggleView} />
      {preview?.previewUrl && (
        <PreviewUrlChip
          url={preview.previewUrl}
          onOpen={preview.openPreview}
          onDismiss={preview.dismissPreview}
        />
      )}
    </div>
  );
}

// ─── T128: localhost preview chip ───────────────────────────────────────────

function PreviewUrlChip({
  url,
  onOpen,
  onDismiss,
}: {
  url: string;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="ml-auto flex items-center gap-1 rounded bg-accent/10 px-1.5 py-0.5">
      <button
        type="button"
        onClick={onOpen}
        className="flex items-center gap-1 text-[10px] font-medium text-accent hover:underline"
        title={`Open ${url} in a browser pane`}
      >
        <ExternalLink className="h-3 w-3" />
        Open preview
      </button>
      <span className="max-w-40 truncate text-[9px] text-text-muted">{url}</span>
      <button
        type="button"
        onClick={onDismiss}
        className="flex h-3.5 w-3.5 items-center justify-center rounded text-text-muted hover:text-text-secondary"
        title="Dismiss"
      >
        <X className="h-2.5 w-2.5" />
      </button>
    </div>
  );
}

// ─── T105: Isolation status badge ───────────────────────────────────────────

function IsolationModeBadge({
  mode,
  branchName,
}: {
  mode: IsolationMode;
  branchName?: string | null;
}) {
  // Defensive: a future migration or manual DB edit could put a value here
  // that the renderer doesn't know about. Fall back to "project-root" tone
  // rather than crashing the whole terminal pane.
  const config = ISOLATION_LABEL[mode] ?? ISOLATION_LABEL["project-root"];
  const Icon = config.icon;
  const tooltip = branchName ? `${config.tooltip} (branch: ${branchName})` : config.tooltip;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide",
        config.className,
      )}
      title={tooltip}
    >
      <Icon className="h-2.5 w-2.5" />
      <ChipLabel>{config.label}</ChipLabel>
    </span>
  );
}

// ─── Repo web page: a pane beside the terminal, or the system browser ───────

function RepoLink({ url, onOpenInPane }: { url: string; onOpenInPane?: (url: string) => void }) {
  const btn =
    "flex items-center gap-1 text-[9px] text-text-muted transition-colors hover:text-text-primary";
  return (
    <span className="flex shrink-0 items-center gap-1">
      {onOpenInPane && (
        <button
          type="button"
          onClick={() => onOpenInPane(url)}
          className={btn}
          title={`Open ${url} in a browser pane (its login is kept)`}
        >
          <Github className="h-3 w-3" />
        </button>
      )}
      {/* The system browser: that is where the user is signed in */}
      <button
        type="button"
        onClick={() => openInBrowser(url)}
        className={btn}
        title={`Open ${url} in your browser`}
      >
        <ExternalLink className="h-2.5 w-2.5" />
      </button>
    </span>
  );
}

// ─── Terminal/Chat view toggle button ───────────────────────────────────────

export function TerminalViewToggle({
  viewMode,
  onToggle,
  className,
}: {
  viewMode: "terminal" | "chat";
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={cn(
        "flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-text-muted transition-colors hover:bg-white/10 hover:text-text-secondary",
        className,
      )}
      title={viewMode === "terminal" ? "Switch to chat view" : "Switch to terminal view"}
    >
      {viewMode === "terminal" ? (
        <>
          <MessageSquare className="h-3 w-3" />
          <ChipLabel>Chat</ChipLabel>
        </>
      ) : (
        <>
          <TerminalSquare className="h-3 w-3" />
          <ChipLabel>Terminal</ChipLabel>
        </>
      )}
    </button>
  );
}

// ─── Loading overlay shown until first PTY data arrives ─────────────────────

export function LiveStartOverlay({
  cliType,
  reconnecting = false,
  timedOut,
  onDismiss,
  onOpenTerminal,
}: {
  cliType?: string;
  /** Startup reattach still on its way to this session */
  reconnecting?: boolean;
  timedOut: boolean;
  onDismiss: () => void;
  /** T155 (verify session): convert the dead pane into a plain shell so the
   *  user can act (check the CLI, rerun by hand) without leaving the window. */
  onOpenTerminal?: () => void;
}) {
  return (
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-bg-primary transition-opacity">
      {timedOut ? (
        <>
          <AlertCircle className="h-5 w-5 text-text-muted" />
          <span className="text-[11px] text-text-muted">Failed to start</span>
          <div className="flex items-center gap-2">
            {onOpenTerminal && (
              <button
                type="button"
                onClick={onOpenTerminal}
                className="rounded border border-border px-3 py-1 text-[11px] text-text-secondary hover:bg-white/10 hover:text-text-primary"
              >
                Open Terminal
              </button>
            )}
            <button
              type="button"
              onClick={onDismiss}
              className="rounded px-3 py-1 text-[11px] text-error hover:bg-error/10"
            >
              Dismiss
            </button>
          </div>
        </>
      ) : (
        <>
          <Loader2 className="h-5 w-5 animate-spin text-accent" />
          <span className="text-[11px] text-text-muted">
            {reconnecting ? "Reconnecting" : "Starting"} {cliType ?? "agent"}...
          </span>
        </>
      )}
    </div>
  );
}

/** The session's own controls: its name, Watch, Mute/Suspend/Main while live, and Continue once a
 *  CLI typed in the terminal exited back to the shell prompt */
function SessionControls({
  agent,
  onLaunchHere,
}: {
  agent: QuietAgent;
  onLaunchHere?: () => void;
}) {
  const relaunch = onLaunchHere ? relaunchState(agent) : "none";
  return (
    <>
      <SessionAlias agent={agent} textClassName="text-[10px]" />
      <WatchToggle agentId={agent.id} className="py-0 text-[9px]" />
      <FollowUpControl agentId={agent.id} />
      {LIVE_STATUSES.has(agent.status) && (
        <>
          <QuietControls agent={agent} className="py-0 text-[9px]" />
          <MainSessionControl agentId={agent.id} />
          <CliUpdateControl agentId={agent.id} />
        </>
      )}
      {agent.launchedInShell && agent.status === "idle" && (
        <button
          type="button"
          onClick={() =>
            trpcMutate("agents.continueInShell", { id: agent.id }).catch((err) =>
              console.error("[Terminal] Continue in shell failed:", err),
            )
          }
          className="flex shrink-0 items-center gap-1 text-[9px] text-accent hover:text-text-primary"
          title="Its CLI exited to the shell prompt: start it again here, continuing the last conversation"
        >
          <Play className="h-2.5 w-2.5" />
          Continue
        </button>
      )}
      {relaunch !== "none" && (
        <button
          type="button"
          disabled={relaunch === "exit-first"}
          onClick={onLaunchHere}
          className="flex shrink-0 items-center gap-1 rounded border border-amber-500/40 px-1 text-[9px] text-amber-300 hover:text-text-primary disabled:opacity-60"
          title={
            relaunch === "ready"
              ? "Typed in the terminal, it runs without Exegol's MCP, hooks or its own identity: relaunch it here from the launcher, continuing its conversation"
              : "Typed in the terminal, it runs without Exegol's MCP, hooks or its own identity. Exit it first, then relaunch it here connected"
          }
        >
          <Bot className="h-2.5 w-2.5" />
          <ChipLabel>{relaunch === "ready" ? "Relaunch connected" : "Not connected"}</ChipLabel>
        </button>
      )}
    </>
  );
}
