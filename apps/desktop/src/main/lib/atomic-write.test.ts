import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { writeFileAtomic } from "./atomic-write";

const dir = mkdtempSync(join(tmpdir(), "exegol-atomic-"));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("writeFileAtomic", () => {
  it("a read during the write sees the old content or the new one, never part of either", async () => {
    const path = join(dir, "a.serialized");
    const before = "o".repeat(4_000_000);
    const after = "n".repeat(6_000_000);
    writeFileSync(path, before);
    const reads: string[] = [];
    let done = false;
    const writing = writeFileAtomic(path, after).finally(() => {
      done = true;
    });
    while (!done) reads.push(await readFile(path, "utf-8"));
    await writing;
    reads.push(await readFile(path, "utf-8"));
    for (const r of reads) expect(r === before || r === after).toBe(true);
    expect(reads.at(-1)).toBe(after);
    expect(readdirSync(dir)).toEqual(["a.serialized"]);
  });
});
