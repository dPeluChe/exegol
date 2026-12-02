import { currentBranch, detectGhCli, isDefaultBranch } from "../../integrations/github/gh";
import { ghPace, runGh } from "../../integrations/github/gh-gateway";
import { execFileAsync } from "../../lib/exec-file";
import { AsyncLruCache } from "../../lib/lru-cache";
import { forgetGitStatus, readGitStatus } from "./git-status";

interface GitState {
  branch: string;
  hasUpstream: boolean;
  ahead: number;
  behind: number;
  dirtyStaged: number;
  dirtyUnstaged: number;
  conflicts: number;
  pr: {
    state: "none" | "open" | "merged" | "closed";
    url?: string;
    mergeable?: boolean;
    mergeStateStatus?: string;
  };
  ghInstalled: boolean;
  /** The repo's default branch: nothing to open a PR from there */
  defaultBranch: string;
}

const NO_PR: GitState["pr"] = { state: "none" };
/** `gh pr view` goes to the network: the git polls share one read per minute per folder, a failure
 *  (null: offline, no GitHub remote) included, else every 15 s poll asked again. A commit or push
 *  changes the key (branch, ahead, upstream) and reads it again at once */
const prCache = new AsyncLruCache<string, GitState["pr"] | null>(64, 60_000);

/** While GitHub polls are paused the git pane keeps its last answer; with none it asks once */
function readPrPaced(key: string, cwd: string): Promise<GitState["pr"]> {
  // Only an answer outlives its minute while paused, never a failure
  const kept = ghPace() === "paused" ? prCache.peek(key)?.value : undefined;
  if (kept) return Promise.resolve(kept);
  return prCache
    .getOrCompute(key, () => readPrState(cwd).catch(() => null))
    .then(
      (pr) => pr ?? NO_PR,
      () => NO_PR,
    );
}

/** After Exegol creates or merges a PR: the next read asks GitHub */
export function forgetPrState(cwd: string): void {
  prCache.invalidateWhere((k) => k.startsWith(`${cwd}|`));
}

/** SmartGitAction, the status bar widget and a second Git pane on one folder share a read for 2 s */
const stateReads = new AsyncLruCache<string, GitState>(16, 2_000);

/** After a git write through Exegol (via `invalidateProjectDiff`): status and state run git again */
export function forgetGitState(): void {
  stateReads.invalidateWhere(() => true);
  forgetGitStatus();
}

export function buildGitState(cwd: string, defaultBranch = "main"): Promise<GitState> {
  return stateReads.getOrCompute(`${cwd}|${defaultBranch}`, () => readGitState(cwd, defaultBranch));
}

async function readPrState(cwd: string): Promise<GitState["pr"]> {
  try {
    const stdout = await runGh(["pr", "view", "--json", "state,url,mergeable,mergeStateStatus"], {
      cwd,
      timeout: 5000,
      use: "poll",
    });
    const parsed = JSON.parse(stdout) as {
      state: string;
      url: string;
      mergeable: string;
      mergeStateStatus: string;
    };
    return {
      state: (parsed.state?.toLowerCase() as GitState["pr"]["state"]) ?? "none",
      url: parsed.url,
      mergeable: parsed.mergeable === "MERGEABLE",
      mergeStateStatus: parsed.mergeStateStatus,
    };
  } catch (err) {
    // No PR for this branch is an answer; anything else (offline, auth) is asked again next time
    if (String((err as { stderr?: string }).stderr ?? "").includes("no pull requests found")) {
      return NO_PR;
    }
    throw err;
  }
}

async function readGitState(cwd: string, defaultBranch: string): Promise<GitState> {
  const branch = (await currentBranch(cwd)) ?? "unknown";

  // Upstream + ahead/behind
  let hasUpstream = false;
  let ahead = 0;
  let behind = 0;
  try {
    const { stdout: trackingRaw } = await execFileAsync(
      "git",
      ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"],
      { cwd },
    );
    if (trackingRaw.trim()) {
      hasUpstream = true;
      const { stdout: counts } = await execFileAsync(
        "git",
        ["rev-list", "--left-right", "--count", "HEAD...@{u}"],
        { cwd },
      );
      const [a, b] = counts.trim().split(/\s+/);
      ahead = Number.parseInt(a ?? "0", 10) || 0;
      behind = Number.parseInt(b ?? "0", 10) || 0;
    }
  } catch {
    /* no upstream configured yet */
  }

  // Status: dirty counts + conflicts
  let dirtyStaged = 0;
  let dirtyUnstaged = 0;
  let conflicts = 0;
  try {
    for (const file of await readGitStatus(cwd)) {
      if (file.status === "U") conflicts++;
      else if (file.staged) dirtyStaged++;
      else dirtyUnstaged++;
    }
  } catch {
    /* ignore */
  }

  // GitHub PR state (optional; only if gh is installed)
  const ghInstalled = await detectGhCli();
  const pr =
    ghInstalled && branch !== "unknown" && !isDefaultBranch(branch, defaultBranch)
      ? await readPrPaced(`${cwd}|${branch}:${ahead}:${hasUpstream}`, cwd)
      : NO_PR;

  return {
    branch,
    defaultBranch,
    hasUpstream,
    ahead,
    behind,
    dirtyStaged,
    dirtyUnstaged,
    conflicts,
    pr,
    ghInstalled,
  };
}
