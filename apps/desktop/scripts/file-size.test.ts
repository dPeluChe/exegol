import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";

/** docs/CONVENTIONS.md, "File size": above 400 plan a split, above this split in the same change */
const MAX_LINES = 500;

const REPO = join(__dirname, "..", "..", "..");
const ROOTS = ["apps/desktop/src", "apps/desktop/scripts", "packages"];
const SKIPPED = new Set(["node_modules", "dist", "target", "out"]);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return SKIPPED.has(entry.name) ? [] : sources(path);
    // .js here is generated (core-rust/index.js)
    return /\.(tsx?|rs)$/.test(entry.name) && !/\.test\.|\.d\.ts$/.test(entry.name) ? [path] : [];
  });
}

it("no source file is over the line limit", () => {
  const files = ROOTS.flatMap((root) => sources(join(REPO, root)));
  expect(files.length).toBeGreaterThan(1_000);
  const over = files
    .map((file) => ({
      file: relative(REPO, file).replaceAll("\\", "/"),
      lines: readFileSync(file, "utf-8").trimEnd().split("\n").length,
    }))
    .filter(({ lines }) => lines > MAX_LINES);
  expect(over).toEqual([]);
});
