import type { GitHubPr } from "@exegol/shared";
import { describe, expect, it } from "vitest";
import { branchPr, repoNameOf } from "./branch-menu";

const pr = (number: number, branch: string, repo = "o/root"): GitHubPr => ({
  number,
  title: "t",
  url: `u/${number}`,
  branch,
  draft: false,
  ci: "none",
  repo: { name: repo, folder: repo === "o/root" ? "" : repo },
});

describe("branchPr", () => {
  const prs = [pr(1, "fix/a"), pr(2, "fix/b", "o/api"), pr(3, "fix/b", "O/Web")];

  it("finds the PR of the session's branch in the session's own repo", () => {
    expect(branchPr(prs, "fix/b", "https://github.com/o/web")?.number).toBe(3);
    expect(branchPr(prs, "fix/a", "https://github.com/o/root.git")?.number).toBe(1);
  });

  it("never borrows another repo's PR for the same branch name", () => {
    expect(branchPr(prs, "fix/b", "https://github.com/o/cli")).toBeNull();
    expect(branchPr(prs, "fix/b")).toBeNull();
    expect(branchPr(prs, "fix/a")?.number).toBe(1);
  });

  it("is null with no branch, no list or no PR", () => {
    expect(branchPr(prs, null)).toBeNull();
    expect(branchPr(undefined, "fix/a")).toBeNull();
    expect(branchPr(prs, "main")).toBeNull();
  });
});

describe("repoNameOf", () => {
  it("reads owner/name from a GitHub web URL only", () => {
    expect(repoNameOf("https://github.com/dPeluChe/exegol")).toBe("dpeluche/exegol");
    expect(repoNameOf("https://gitlab.com/a/b")).toBeNull();
    expect(repoNameOf(null)).toBeNull();
  });
});
