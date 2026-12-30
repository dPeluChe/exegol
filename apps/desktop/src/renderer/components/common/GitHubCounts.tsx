import type { GitHubOverview, GitHubRepoRef } from "@exegol/shared";
import { CircleDot, GitPullRequest } from "lucide-react";
import { CountTip, shownCount } from "./CountTip";

const plural = (n: number, word: string) => `${n} open ${word}${n === 1 ? "" : "s"}`;

type Item = { repo: GitHubRepoRef; number: number; title: string };

/** One line per item, its repo named when a project has several */
function itemLines(items: Item[]): string[] {
  const several = new Set(items.map((i) => i.repo.folder || i.repo.name)).size > 1;
  return items.map(
    (i) => `${several ? `${i.repo.folder || i.repo.name} ` : ""}#${i.number} ${i.title}`,
  );
}

const TONE = "flex shrink-0 items-center gap-0.5 text-[9px] tabular-nums";

/** GitHub's own marks: the pull request glyph for PRs, the circled dot for issues */
export function GitHubCounts({
  prs,
  issues,
}: {
  prs: Pick<GitHubOverview["prs"][number], "ci" | "repo" | "number" | "title">[];
  issues: Pick<GitHubOverview["issues"][number], "repo" | "number" | "title">[];
}) {
  const failing = prs.filter((pr) => pr.ci === "failing").length;
  return (
    <>
      {prs.length > 0 && (
        <CountTip
          label={`${plural(prs.length, "PR")}${failing > 0 ? `, ${failing} with CI failing` : ""}`}
          lines={itemLines(prs)}
          className={`${TONE} ${failing > 0 ? "text-error" : "text-text-muted"}`}
        >
          {shownCount(prs.length)}
          <GitPullRequest className="h-2.5 w-2.5" aria-hidden="true" />
        </CountTip>
      )}
      {issues.length > 0 && (
        <CountTip
          label={plural(issues.length, "issue")}
          lines={itemLines(issues)}
          className={`${TONE} text-text-muted`}
        >
          {shownCount(issues.length)}
          <CircleDot className="h-2.5 w-2.5" aria-hidden="true" />
        </CountTip>
      )}
    </>
  );
}
