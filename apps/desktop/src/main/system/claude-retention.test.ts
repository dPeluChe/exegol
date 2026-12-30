import { describe, expect, it } from "vitest";
import { claudeRetentionCheck } from "./claude-retention";

describe("claudeRetentionCheck", () => {
  it("says the person's own limit, or Claude's default when there is none", () => {
    expect(claudeRetentionCheck('{"cleanupPeriodDays":365}').detail).toContain("after 365 days");
    for (const text of [null, "{}", "null", '{"cleanupPeriodDays":"90"}'])
      expect(claudeRetentionCheck(text).detail).toContain("after 30 days");
  });

  it("warns when the file cannot be read as JSON", () => {
    expect(claudeRetentionCheck("{oops").status).toBe("warn");
  });
});
