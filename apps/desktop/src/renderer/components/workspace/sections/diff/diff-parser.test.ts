import { describe, expect, it } from "vitest";
import { headerPaths, parseUnifiedDiff, unquotePath } from "./diff-parser";

describe("parseUnifiedDiff renames", () => {
  it("names both paths of a pure rename (no ---/+++ lines)", () => {
    const raw = [
      "diff --git a/old.ts b/new.ts",
      "similarity index 100%",
      "rename from old.ts",
      "rename to new.ts",
      "diff --git a/x.ts b/x.ts",
      "--- a/x.ts",
      "+++ b/x.ts",
      "@@ -1 +1 @@",
      "-a",
      "+b",
    ].join("\n");
    const [rename, edit] = parseUnifiedDiff(raw);
    expect(rename).toMatchObject({ oldPath: "old.ts", newPath: "new.ts", isRenamed: true });
    expect(rename?.hunks).toEqual([]);
    expect(edit).toMatchObject({ oldPath: "x.ts", newPath: "x.ts", isRenamed: false });
  });

  it("keeps the hunks of a rename with edits", () => {
    const raw = [
      "diff --git a/old.ts b/new.ts",
      "similarity index 80%",
      "rename from old.ts",
      "rename to new.ts",
      "--- a/old.ts",
      "+++ b/new.ts",
      "@@ -1 +1 @@",
      "-a",
      "+b",
    ].join("\n");
    const [file] = parseUnifiedDiff(raw);
    expect(file).toMatchObject({ oldPath: "old.ts", newPath: "new.ts", isRenamed: true });
    expect(file?.hunks[0]?.lines).toHaveLength(2);
  });
});

describe("files with no ---/+++ lines", () => {
  it("names a binary file and a deleted one from the git header", () => {
    const raw = [
      "diff --git a/docs/brand/logo.png b/docs/brand/logo.png",
      "new file mode 100644",
      "index 0000000..1234567",
      "Binary files /dev/null and b/docs/brand/logo.png differ",
      "diff --git a/old.md b/old.md",
      "deleted file mode 100644",
      "index 1234567..0000000",
      "--- a/old.md",
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-gone",
    ].join("\n");
    const [binary, deleted] = parseUnifiedDiff(raw);
    expect(binary).toMatchObject({ newPath: "docs/brand/logo.png", isNew: true, hunks: [] });
    expect(deleted).toMatchObject({ oldPath: "old.md", newPath: "old.md", isDeleted: true });
  });

  it("splits a path holding ' b/' where both halves agree", () => {
    expect(headerPaths("diff --git a/x b/y.png b/x b/y.png")).toEqual({
      oldPath: "x b/y.png",
      newPath: "x b/y.png",
    });
  });
});

describe("quoted paths (core.quotePath)", () => {
  it("decodes a non-ASCII binary file from the header and quoted ---/+++", () => {
    const raw = [
      'diff --git "a/caf\\303\\251.png" "b/caf\\303\\251.png"',
      "new file mode 100644",
      'Binary files /dev/null and "b/caf\\303\\251.png" differ',
      'diff --git "a/x\\303\\251.md" "b/x\\303\\251.md"',
      '--- "a/x\\303\\251.md"',
      '+++ "b/x\\303\\251.md"',
      "@@ -1 +1 @@",
      "-a",
      "+b",
    ].join("\n");
    const [binary, text] = parseUnifiedDiff(raw);
    expect(binary?.newPath).toBe("café.png");
    expect(text).toMatchObject({ oldPath: "xé.md", newPath: "xé.md" });
  });

  it("unquotes C escapes and leaves a plain path alone", () => {
    expect(unquotePath('"a\\tb\\"c"')).toBe('a\tb"c');
    expect(unquotePath("plain.ts")).toBe("plain.ts");
  });
});
