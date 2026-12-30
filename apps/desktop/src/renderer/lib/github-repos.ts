import type {
  GitHubOpenIssue,
  GitHubOverview,
  GitHubPr,
  GitHubRepoRef,
  GitHubRepoStatus,
  GitHubUnavailable,
} from "@exegol/shared";
import { pathBase } from "@exegol/shared";
import { formatTimeAgoLong } from "./format";

export const UNAVAILABLE_TEXT: Record<GitHubUnavailable, { label: string; title: string }> = {
  "no-gh": { label: "No gh", title: "GitHub CLI (gh) is not installed" },
  "not-logged-in": { label: "Log in", title: "Not logged in: run gh auth login" },
  "no-remote": { label: "No remote", title: "No GitHub remote in this project" },
  unreachable: { label: "Offline", title: "GitHub did not answer" },
};

/** With several repos the time is the oldest's: a background poll asks a few at a time */
export function checkedAgo(overview: Pick<GitHubOverview, "checkedAt" | "repos"> | undefined) {
  if (!overview?.checkedAt) return "Not checked yet";
  const ago = formatTimeAgoLong(Math.floor(overview.checkedAt / 1000));
  const n = overview.repos.length;
  return n > 1 ? `${n} repos, oldest checked ${ago}` : `Checked ${ago}`;
}

/** Why a refresh fell short, or null when every repo answered */
export function notRefreshedText(overview: GitHubOverview): string | null {
  const why = overview.unavailable ?? overview.notRefreshed?.why;
  if (!why) return null;
  const { title } = UNAVAILABLE_TEXT[why];
  const [failed, all] = [overview.notRefreshed?.repos ?? 0, overview.repos.length];
  return all > 1 && failed > 0 ? `${title} (${failed} of ${all} repos)` : title;
}

export const sameRepo = (a: GitHubRepoRef, b: GitHubRepoRef) =>
  a.folder === b.folder && a.name === b.name;

export type RepoGroup = { repo: GitHubRepoStatus; prs: GitHubPr[]; issues: GitHubOpenIssue[] };

const failingIn = (g: RepoGroup) => g.prs.filter((p) => p.ci === "failing").length;

/** Repos with open items, most urgent first. A filter on a repo keeps all of it, else the items
 *  whose title or number match */
export function groupByRepo(overview: GitHubOverview, filter: string): RepoGroup[] {
  const q = filter.trim().toLowerCase();
  const hit = (text: string) => text.toLowerCase().includes(q);
  const groups = overview.repos.map((repo): RepoGroup => {
    const mine = <T extends GitHubPr | GitHubOpenIssue>(items: T[]) =>
      items.filter((i) => sameRepo(i.repo, repo));
    const prs = mine(overview.prs);
    const issues = mine(overview.issues);
    if (!q || hit(repo.name) || hit(repo.folder)) return { repo, prs, issues };
    const matches = (i: GitHubPr | GitHubOpenIssue) => hit(i.title) || hit(`#${i.number}`);
    return { repo, prs: prs.filter(matches), issues: issues.filter(matches) };
  });
  return groups
    .filter((g) => g.prs.length + g.issues.length > 0)
    .sort(
      (a, b) =>
        failingIn(b) - failingIn(a) ||
        b.prs.length - a.prs.length ||
        b.issues.length - a.issues.length,
    );
}

/** Sessions working in the repo first, otherwise in the order given */
export function sessionsInRepoFirst<T extends { id: string }>(
  sessions: T[],
  inRepo: readonly string[],
): T[] {
  const inside = (s: T) => inRepo.includes(s.id);
  return [...sessions.filter(inside), ...sessions.filter((s) => !inside(s))];
}

/** Sessions in the repo a thread came from, by the name its messages carry */
export function sessionsOfNamedRepo(repos: GitHubRepoStatus[], name: string | null): string[] {
  if (!name) return [];
  return repos
    .filter((r) => pathBase(r.name) === name || pathBase(r.folder) === name)
    .flatMap((r) => r.sessionIds);
}

/** The repos left out of a list, for its last line */
export function reposNotShown(repos: GitHubRepoStatus[]) {
  return {
    failed: repos.filter((r) => r.status === "failed"),
    pending: repos.filter((r) => r.status === "pending").length,
  };
}
