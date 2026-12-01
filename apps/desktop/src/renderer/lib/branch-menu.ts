import type { GitHubPr } from "@exegol/shared";

/** owner/name of a GitHub web URL, lower case; null for anything else */
export function repoNameOf(url: string | null | undefined): string | null {
  const m = url?.match(/^https?:\/\/(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?$/i);
  return m ? `${m[1]}/${m[2]}`.toLowerCase() : null;
}

/** The open PR of a session's branch, from the project's PR list (no gh call of its own). Two repos
 *  of a project can share a branch name: without the session's repo, only an unambiguous match */
export function branchPr(
  prs: readonly GitHubPr[] | undefined,
  branch: string | null | undefined,
  repoUrl?: string | null,
): GitHubPr | null {
  if (!prs || !branch) return null;
  const same = prs.filter((p) => p.branch === branch);
  const repo = repoNameOf(repoUrl);
  if (repo) return same.find((p) => p.repo.name.toLowerCase() === repo) ?? null;
  return new Set(same.map((p) => p.repo.name)).size === 1 ? (same[0] ?? null) : null;
}

export const CI_LABEL: Record<GitHubPr["ci"], string> = {
  failing: "CI failing",
  pending: "CI running",
  passing: "CI passing",
  none: "No checks",
};
