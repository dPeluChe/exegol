import type { IsolationMode } from "@exegol/shared";
import { AlertTriangle, GitBranch, Shield, ShieldAlert } from "lucide-react";

/** T105: where a session works, as the toolbar and the branch menu say it */
export const ISOLATION_LABEL: Record<
  IsolationMode,
  { label: string; className: string; icon: typeof Shield; tooltip: string }
> = {
  isolated: {
    label: "Worktree",
    className: "bg-green-500/20 text-green-400",
    icon: Shield,
    tooltip: "Running in a dedicated git worktree — changes are isolated from project root.",
  },
  pipeline: {
    label: "Pipeline WT",
    className: "bg-green-500/20 text-green-300",
    icon: GitBranch,
    tooltip: "Running in the pipeline's shared worktree.",
  },
  "project-root": {
    label: "Repo root",
    className: "bg-yellow-500/20 text-yellow-400",
    icon: AlertTriangle,
    tooltip:
      "Running directly in the repo's main checkout — edits touch your working tree (no worktree isolation).",
  },
  fallback: {
    label: "Fallback",
    className: "bg-red-500/20 text-red-400",
    icon: ShieldAlert,
    tooltip: "Worktree creation failed — agent silently fell back to project root. Check logs.",
  },
};

/** Repo root and a failed worktree edit the person's own checkout: the chip says it */
export const isolationWarns = (mode: IsolationMode | null | undefined): boolean =>
  mode === "project-root" || mode === "fallback";
