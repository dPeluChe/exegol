import type { GitHubPr } from "@exegol/shared";
import { describe, expect, it } from "vitest";
import { branchPr } from "./branch-menu";

const pr = (number: number, branch: string, folder = ""): GitHubPr => ({
  number,
  title: "t",
  url: `u/${number}`,
  branch,
  draft: false,
  ci: "none",
  repo: { name: `o/${folder || "root"}`, folder },
});

describe("branchPr", () => {
  const prs = [pr(1, "fix/a"), pr(2, "fix/b", "api"), pr(3, "fix/b", "web")];

  it("finds the open PR of the session's branch, preferring its repo", () => {
    expect(branchPr(prs, "fix/a")?.number).toBe(1);
    expect(branchPr(prs, "fix/b", "web")?.number).toBe(3);
    expect(branchPr(prs, "fix/b")?.number).toBe(2);
  });

  it("is null with no branch, no list or no PR", () => {
    expect(branchPr(prs, null)).toBeNull();
    expect(branchPr(undefined, "fix/a")).toBeNull();
    expect(branchPr(prs, "main")).toBeNull();
  });
});
