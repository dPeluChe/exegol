import { LIVE_STATUSES } from "@exegol/shared";
import { cn } from "@exegol/ui";
import {
  ChevronDown,
  Copy,
  ExternalLink,
  GitBranch,
  Github,
  GitPullRequest,
  PanelRight,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePanePolling, usePaneProject } from "../../contexts/ProjectScope";
import { useFittedMenu } from "../../hooks/use-fitted-menu";
import { usePrWatch } from "../../hooks/use-pr-watch";
import { useGitHubOverview } from "../../hooks/use-trpc-github";
import { branchPr, CI_LABEL } from "../../lib/branch-menu";
import { openInBrowser } from "../../lib/open-in-browser";
import type { QuietAgent } from "../common/QuietControls";

const CI_DOT = {
  failing: "bg-error",
  pending: "bg-warning",
  passing: "bg-success",
  none: "bg-text-muted/40",
} as const;

interface BranchMenuProps {
  agent: QuietAgent | null;
  /** Null on a detached HEAD: the chip still holds the dirty count and Watch PR */
  branchName: string | null;
  dirtyCount: number;
  repoUrl?: string | null;
  /** Open a URL in a browser pane next to this terminal */
  onOpenInPane?: (url: string) => void;
}

/** The session's git and GitHub in one chip: branch, uncommitted files and the branch's PR with its
 *  CI; the menu holds Watch PR and the repo's page. The PR comes from the project's PR list */
export function BranchMenu({
  agent,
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
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuStyle = useFittedMenu(menuRef, anchor);
  useEffect(() => {
    if (anchor) menuRef.current?.focus();
  }, [anchor]);
  const close = (refocus = false) => {
    setAnchor(null);
    if (refocus) triggerRef.current?.focus();
  };
  const run = (fn: () => void) => () => {
    fn();
    close();
  };
  const label = branchName ?? "no branch";

  const title = [
    branchName ? `Branch: ${branchName}` : "Detached HEAD",
    dirtyCount > 0 && `${dirtyCount} uncommitted file${dirtyCount === 1 ? "" : "s"}`,
    pr && `PR #${pr.number}: ${CI_LABEL[pr.ci]}`,
    watch.on && watch.title,
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={!!anchor}
        onKeyDown={(e) => e.key === "Escape" && anchor && close()}
        onClick={(e) => {
          e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          setAnchor(anchor ? null : { x: rect.left, y: rect.bottom + 4 });
        }}
        className={cn(
          "flex min-w-0 shrink items-center gap-1 rounded px-1 text-[9px] hover:bg-white/10",
          watch.alert ? "text-error" : "text-text-secondary hover:text-text-primary",
          anchor && "bg-white/10",
        )}
        title={title}
      >
        <GitBranch
          className={cn("h-2.5 w-2.5 shrink-0", watch.on ? "text-accent" : "text-accent/80")}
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
              aria-label="Branch and GitHub"
              tabIndex={-1}
              onKeyDown={(e) => {
                if (e.key !== "Escape") return;
                e.stopPropagation();
                close(true);
              }}
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              className="fixed z-[101] w-72 rounded-lg border border-border bg-bg-secondary py-1 text-xs shadow-2xl outline-none"
              style={menuStyle}
            >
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
            </div>
          </>,
          document.body,
        )}
    </>
  );
}

function Row({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-3 py-1.5 text-text-secondary">
      <span className="flex w-3 shrink-0 justify-center">{icon}</span>
      {children}
    </div>
  );
}

function IconButton({
  title,
  onClick,
  children,
}: {
  title: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-text-muted hover:bg-white/10 hover:text-text-primary"
    >
      {children}
    </button>
  );
}

function MenuItem({
  icon,
  onClick,
  children,
}: {
  icon: ReactNode;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-text-secondary hover:bg-white/5 hover:text-text-primary"
    >
      <span className="flex w-3 shrink-0 justify-center">{icon}</span>
      {children}
    </button>
  );
}
