import { type IsolationMode, LIVE_STATUSES, type TurnChanges } from "@exegol/shared";
import { cn } from "@exegol/ui";
import {
  ChevronDown,
  Copy,
  ExternalLink,
  FileDiff,
  GitBranch,
  Github,
  GitPullRequest,
  PanelRight,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePanePolling, usePaneProject } from "../../contexts/ProjectScope";
import { useBranchDiffCount, useBranchDiffPatch } from "../../hooks/use-branch-diff";
import { useFittedMenu } from "../../hooks/use-fitted-menu";
import { usePrWatch } from "../../hooks/use-pr-watch";
import { useGitHubOverview } from "../../hooks/use-trpc-github";
import { useLatestTurn } from "../../hooks/use-trpc-scoring";
import { branchPr, CI_LABEL } from "../../lib/branch-menu";
import { placeDropPanel } from "../../lib/fit-menu";
import { openInBrowser } from "../../lib/open-in-browser";
import { plural } from "../../lib/plural";
import type { QuietAgent } from "../common/QuietControls";
import { IconButton, MenuItem, Row } from "./branch-menu-parts";
import { ISOLATION_LABEL, isolationWarns } from "./isolation-label";
import { DiffPanel, TurnDiffPanel, UndoTurnConfirm } from "./TurnChanges";

type View = "menu" | "turn" | "branch";

const DIFF_WIDTH = 720;

const CI_DOT = {
  failing: "bg-error",
  pending: "bg-warning",
  passing: "bg-success",
  none: "bg-text-muted/40",
} as const;

interface BranchMenuProps {
  agent: QuietAgent | null;
  /** Worktree or the repo's own checkout: a checkout the person also uses tints the chip */
  isolation: IsolationMode | null;
  /** Null on a detached HEAD: the chip still holds the dirty count and Watch PR */
  branchName: string | null;
  dirtyCount: number;
  repoUrl?: string | null;
  /** Open a URL in a browser pane next to this terminal */
  onOpenInPane?: (url: string) => void;
}

/** The session's git and GitHub in one chip: where it works, branch, uncommitted files, the
 *  branch's PR with its CI and what the last turn changed; the menu holds Watch PR, the turn's
 *  diff and the repo's page. The PR comes from the project's PR list */
export function BranchMenu({
  agent,
  isolation,
  branchName,
  dirtyCount,
  repoUrl,
  onOpenInPane,
}: BranchMenuProps) {
  const { projectId } = usePaneProject();
  const polling = usePanePolling();
  const { data } = useGitHubOverview(polling ? projectId : null);
  const pr = branchPr(data?.prs, branchName, repoUrl);
  const agentSession = agent && agent.cliType !== "shell" ? agent : null;
  const watch = usePrWatch(agentSession);
  // A watch left on stays reachable to turn off, live or not
  const showWatch = !!agentSession && (LIVE_STATUSES.has(agentSession.status) || watch.on);
  // Main keeps an ended session's turns for a while: its diff and Undo stay here
  const { data: turnData } = useLatestTurn(agentSession?.id ?? null);
  const turn = turnData?.turn ?? null;
  const [anchor, setAnchor] = useState<{ x: number; y: number; top: number } | null>(null);
  const [view, setView] = useState<View>("menu");
  const [placeOpen, setPlaceOpen] = useState(false);
  const diffTarget = { projectId, agentId: agentSession?.id, prBase: pr?.base };
  const branch = useBranchDiffCount(diffTarget, !!anchor);
  const patch = useBranchDiffPatch(diffTarget, !!anchor && view === "branch");
  const branchFiles = branch.data?.problem ? null : (branch.data?.files ?? null);
  const [undoing, setUndoing] = useState<TurnChanges | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const menuStyle = useFittedMenu(menuRef, anchor);
  useEffect(() => {
    if (anchor) menuRef.current?.focus();
  }, [anchor]);
  const openAt = (el: HTMLElement, next: View) => {
    const rect = el.getBoundingClientRect();
    setView(next);
    opener.current = el;
    setAnchor({ x: rect.left, y: rect.bottom + 4, top: rect.top });
  };
  const close = (refocus = false) => {
    setAnchor(null);
    if (refocus) (opener.current ?? triggerRef.current)?.focus();
  };
  const run = (fn: () => void) => () => {
    fn();
    close();
  };
  const label = branchName ?? "no branch";
  const place = isolation ? (ISOLATION_LABEL[isolation] ?? ISOLATION_LABEL["project-root"]) : null;
  const warns = isolationWarns(isolation);
  const PlaceIcon = warns && place ? place.icon : GitBranch;
  const diffStyle =
    anchor && view !== "menu"
      ? placeDropPanel({ left: anchor.x, top: anchor.top, bottom: anchor.y - 4 }, DIFF_WIDTH, {
          width: window.innerWidth,
          height: window.innerHeight,
        })
      : null;

  const title = [
    place?.tooltip,
    branchName ? `Branch: ${branchName}` : "Detached HEAD",
    dirtyCount > 0 && `${dirtyCount} uncommitted file${dirtyCount === 1 ? "" : "s"}`,
    pr && `PR #${pr.number}: ${CI_LABEL[pr.ci]}`,
    watch.on && watch.title,
    turn && `Last turn changed ${turn.files.length} file${turn.files.length === 1 ? "" : "s"}`,
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={!!anchor && view !== "turn"}
        onKeyDown={(e) => e.key === "Escape" && anchor && close()}
        onClick={(e) => {
          e.stopPropagation();
          openAt(e.currentTarget, "menu");
        }}
        className={cn(
          "flex min-w-0 shrink items-center gap-1 rounded px-1 text-[9px] hover:bg-white/10",
          watch.alert ? "text-error" : "text-text-secondary hover:text-text-primary",
          warns && place?.className,
          anchor && view !== "turn" && "bg-white/10",
        )}
        title={title}
      >
        <PlaceIcon
          className={cn(
            "h-2.5 w-2.5 shrink-0",
            warns ? "" : watch.on ? "text-accent" : "text-accent/80",
          )}
        />
        <span className="max-w-36 truncate">{label}</span>
        {pr && (
          <span className="flex shrink-0 items-center gap-0.5 tabular-nums">
            #{pr.number}
            <span className={cn("h-1.5 w-1.5 rounded-full", CI_DOT[pr.ci])} aria-hidden />
          </span>
        )}
        {dirtyCount > 0 && (
          <span className="shrink-0 rounded bg-yellow-500/15 px-0.5 tabular-nums text-yellow-400">
            ±{dirtyCount}
          </span>
        )}
        <ChevronDown className="h-2.5 w-2.5 shrink-0 text-text-muted" />
      </button>
      {turn && (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={!!anchor && view === "turn"}
          onClick={(e) => {
            e.stopPropagation();
            openAt(e.currentTarget, "turn");
          }}
          className={cn(
            "-ml-1.5 flex shrink-0 items-center gap-0.5 rounded px-1 text-[9px] tabular-nums text-accent hover:bg-accent/20",
            anchor && view === "turn" ? "bg-accent/20" : "bg-accent/10",
          )}
          title={`What turn ${turn.turnIndex} changed`}
        >
          <FileDiff className="h-2.5 w-2.5" />
          {turn.files.length}
        </button>
      )}
      <UndoTurnConfirm turn={undoing} onOpenChange={(o) => !o && setUndoing(null)} />
      {anchor &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-[100]"
              onClick={() => close()}
              onKeyDown={() => {}}
              role="none"
            />
            {/* React events bubble through the portal to the pane: none of these clicks is the pane's */}
            <div
              ref={menuRef}
              role="dialog"
              aria-label={
                view === "turn"
                  ? "Last turn's changes"
                  : view === "branch"
                    ? "Branch changes"
                    : "Branch and GitHub"
              }
              tabIndex={-1}
              onKeyDown={(e) => {
                if (e.key !== "Escape") return;
                e.stopPropagation();
                close(true);
              }}
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              className={cn(
                "fixed z-[101] rounded-lg border border-border bg-bg-secondary text-xs shadow-2xl outline-none",
                view === "menu" ? "w-72 py-1" : "flex flex-col",
              )}
              style={diffStyle ?? menuStyle}
            >
              {view === "branch" ? (
                <DiffPanel
                  title={`This branch vs ${patch.data?.base ?? "its base"}${
                    patch.data?.files ? `: ${plural(patch.data.files, "file")}` : ""
                  }`}
                  rawDiff={patch.data?.diff}
                  isLoading={patch.isLoading}
                  error={patch.error}
                  empty={patch.data?.problem ?? "Nothing over the base yet"}
                  onClose={() => close(true)}
                  footer={
                    <p className="text-[10px] text-text-muted">
                      Commits since the fork point plus uncommitted edits; new files not yet added
                      to git are not counted.
                    </p>
                  }
                />
              ) : view === "turn" && turn ? (
                <TurnDiffPanel
                  turn={turn}
                  busy={!!turnData?.inTurn}
                  onClose={() => close(true)}
                  onUndo={() => {
                    setUndoing(turn);
                    close();
                  }}
                />
              ) : (
                <>
                  {place && (
                    <button
                      type="button"
                      aria-expanded={placeOpen}
                      onClick={() => setPlaceOpen(!placeOpen)}
                      className="flex w-full items-start gap-2 px-3 py-1.5 text-left hover:bg-white/5"
                    >
                      <place.icon
                        className={cn(
                          "mt-0.5 h-3 w-3 shrink-0",
                          warns ? "text-yellow-400" : "text-green-400",
                        )}
                      />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="text-text-primary">{place.label}</span>
                        {placeOpen && (
                          <span className="text-[10px] text-text-muted">{place.tooltip}</span>
                        )}
                      </span>
                      <ChevronDown
                        className={cn(
                          "mt-0.5 h-3 w-3 shrink-0 text-text-muted transition-transform",
                          placeOpen && "rotate-180",
                        )}
                      />
                    </button>
                  )}
                  <Row icon={<GitBranch className="h-3 w-3 text-accent/80" />}>
                    <span className="min-w-0 flex-1 truncate" title={label}>
                      {label}
                    </span>
                    {dirtyCount > 0 && (
                      <span className="text-[10px] tabular-nums text-yellow-400">
                        ±{dirtyCount} uncommitted
                      </span>
                    )}
                    {branchName && (
                      <IconButton
                        title="Copy the branch name"
                        onClick={run(() => void navigator.clipboard.writeText(branchName))}
                      >
                        <Copy className="h-3 w-3" />
                      </IconButton>
                    )}
                  </Row>
                  {pr ? (
                    <Row icon={<span className={cn("h-2 w-2 rounded-full", CI_DOT[pr.ci])} />}>
                      <span className="min-w-0 flex-1 truncate" title={pr.title}>
                        PR #{pr.number} · {CI_LABEL[pr.ci]}
                        {pr.draft && " · draft"}
                      </span>
                      {onOpenInPane && (
                        <IconButton
                          title="Open the PR in a browser pane"
                          onClick={run(() => onOpenInPane(pr.url))}
                        >
                          <PanelRight className="h-3 w-3" />
                        </IconButton>
                      )}
                      <IconButton
                        title="Open the PR in your browser"
                        onClick={run(() => openInBrowser(pr.url))}
                      >
                        <ExternalLink className="h-3 w-3" />
                      </IconButton>
                    </Row>
                  ) : (
                    <Row icon={<GitPullRequest className="h-3 w-3 text-text-muted" />}>
                      <span className="text-text-muted">
                        {!branchName
                          ? "No branch: no PR to show"
                          : !data
                            ? "Checking GitHub…"
                            : data.unavailable
                              ? "GitHub not reachable from here"
                              : "No open PR found for this branch"}
                      </span>
                    </Row>
                  )}
                  <MenuItem
                    icon={<FileDiff className="h-3 w-3 text-accent" />}
                    onClick={() => {
                      setView("branch");
                      menuRef.current?.focus();
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      Changes vs {branch.data?.base ?? "base"}
                    </span>
                    <span className="shrink-0 text-[10px] tabular-nums text-text-muted">
                      {branch.isLoading
                        ? "…"
                        : branch.data?.problem
                          ? "?"
                          : branchFiles !== null
                            ? plural(branchFiles, "file")
                            : ""}
                    </span>
                  </MenuItem>
                  {turn && (
                    <MenuItem
                      icon={<FileDiff className="h-3 w-3 text-accent" />}
                      onClick={() => {
                        setView("turn");
                        // The row unmounts with the menu: the panel's box keeps Escape
                        menuRef.current?.focus();
                      }}
                    >
                      Last turn: {turn.files.length} file{turn.files.length === 1 ? "" : "s"}{" "}
                      changed
                    </MenuItem>
                  )}
                  {showWatch && (
                    <button
                      type="button"
                      aria-pressed={watch.on}
                      onClick={watch.toggle}
                      title={watch.title}
                      className="flex w-full items-start gap-2 px-3 py-1.5 text-left hover:bg-white/5"
                    >
                      <input
                        type="checkbox"
                        readOnly
                        checked={watch.on}
                        tabIndex={-1}
                        className="mt-0.5 accent-[var(--color-accent)]"
                      />
                      <span className="flex min-w-0 flex-col">
                        <span className={cn(watch.alert ? "text-error" : "text-text-primary")}>
                          {watch.on ? `Watching ${watch.label}` : "Watch PR"}
                        </span>
                        <span className="text-[10px] text-text-muted">
                          Failing checks, reviews and conflicts reach this session at its next turn
                        </span>
                      </span>
                    </button>
                  )}
                  {repoUrl && (
                    <>
                      <div className="my-1 border-t border-border/60" />
                      {onOpenInPane && (
                        <MenuItem
                          icon={<Github className="h-3 w-3" />}
                          onClick={run(() => onOpenInPane(repoUrl))}
                        >
                          Open repo in a pane
                        </MenuItem>
                      )}
                      <MenuItem
                        icon={<ExternalLink className="h-3 w-3" />}
                        onClick={run(() => openInBrowser(repoUrl))}
                      >
                        Open repo in your browser
                      </MenuItem>
                    </>
                  )}
                </>
              )}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
