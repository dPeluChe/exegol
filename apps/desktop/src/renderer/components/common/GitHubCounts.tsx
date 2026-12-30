import type { GitHubOverview, GitHubRepoRef } from "@exegol/shared";
import { cn } from "@exegol/ui";
import { CircleDot, GitPullRequest } from "lucide-react";
import { useRefreshGitHubOverview } from "../../hooks/use-trpc-github";
import { checkedAgo } from "../../lib/github-repos";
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

/** Its own component, so the age is the one at the time the tooltip opens */
function RefreshHint({ checkedAt }: { checkedAt: number | undefined }) {
  return <p className="mt-1 text-text-muted">{checkedAgo(checkedAt)}. Click to refresh</p>;
}

/** GitHub's own marks: the pull request glyph for PRs, the circled dot for issues. A click asks
 *  GitHub again; the button for it is in the top bar's GitHub menu */
export function GitHubCounts({
  projectId,
  overview,
}: {
  projectId: string;
  overview: GitHubOverview | undefined;
}) {
  const refresh = useRefreshGitHubOverview(projectId);
  const prs = overview?.prs ?? [];
  const issues = overview?.issues ?? [];
  const tip = {
    footer: <RefreshHint checkedAt={overview?.checkedAt} />,
    onClick: () => {
      if (!refresh.isPending) refresh.mutate();
    },
  };
  const tone = cn(TONE, refresh.isPending && "animate-pulse");
  const failing = prs.filter((pr) => pr.ci === "failing").length;
  return (
    <>
      {prs.length > 0 && (
        <CountTip
          label={`${plural(prs.length, "PR")}${failing > 0 ? `, ${failing} with CI failing` : ""}`}
          lines={itemLines(prs)}
          className={cn(tone, failing > 0 ? "text-error" : "text-text-muted")}
          {...tip}
        >
          {shownCount(prs.length)}
          <GitPullRequest className="h-2.5 w-2.5" aria-hidden="true" />
        </CountTip>
      )}
      {issues.length > 0 && (
        <CountTip
          label={plural(issues.length, "issue")}
          lines={itemLines(issues)}
          className={cn(tone, "text-text-muted")}
          {...tip}
        >
          {shownCount(issues.length)}
          <CircleDot className="h-2.5 w-2.5" aria-hidden="true" />
        </CountTip>
      )}
    </>
  );
}
