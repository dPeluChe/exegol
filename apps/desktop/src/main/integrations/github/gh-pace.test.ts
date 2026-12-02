import { describe, expect, it } from "vitest";
import { callKind, kindsLine, paceOf } from "./gh-pace";

const NOW = 1_000_000_000;
const reset = NOW / 1000 + 600;
const limits = (core: number, graphql: number) => ({
  core: { used: core, limit: 5000, reset },
  graphql: { used: graphql, limit: 5000, reset },
});

describe("paceOf", () => {
  it.each([
    ["no reading yet", null, "normal"],
    ["little used", limits(140, 126), "normal"],
    ["one limit past 80%", limits(100, 4100), "slow"],
    ["one past 95%", limits(4800, 10), "paused"],
  ] as const)("%s", (_, read, pace) => {
    expect(paceOf(read, NOW)).toBe(pace);
  });

  it("forgets a limit once its reset time passed", () => {
    expect(paceOf(limits(5000, 5000), NOW + 601_000)).toBe("normal");
  });
});

describe("callKind and kindsLine", () => {
  it("names a call by its subcommand, never a repo or number", () => {
    expect(callKind(["pr", "view", "--json", "state"])).toBe("pr view");
    expect(callKind(["api", "graphql", "-f", "query=x"])).toBe("api graphql");
    expect(callKind(["api", "repos/o/r/pulls/3/comments"])).toBe("api repos");
    expect(callKind(["issue", "close", "12"])).toBe("issue close");
    expect(callKind(["api", "private-org/x"])).toBe("api");
    expect(callKind(["secret", "pr"])).toBe("other");
  });

  it("lists the busiest kinds first", () => {
    expect(kindsLine(["pr view", "api graphql", "pr view"])).toBe("pr view 2, api graphql 1");
  });
});
