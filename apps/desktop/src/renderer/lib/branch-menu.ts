import type { GitHubPr } from "@exegol/shared";

/** The open PR of a session's branch, from the project's PR list (no gh call of its own). A repo
 *  folder narrows it when the project holds several repos with that branch name */
export function branchPr(
  prs: readonly GitHubPr[] | undefined,
  branch: string | null | undefined,
  folder?: string | null,
): GitHubPr | null {
  if (!prs || !branch) return null;
  const same = prs.filter((p) => p.branch === branch);
  return same.find((p) => folder != null && p.repo.folder === folder) ?? same[0] ?? null;
}

export const CI_LABEL: Record<GitHubPr["ci"], string> = {
  failing: "CI failing",
  pending: "CI running",
  passing: "CI passing",
  none: "No checks",
};
