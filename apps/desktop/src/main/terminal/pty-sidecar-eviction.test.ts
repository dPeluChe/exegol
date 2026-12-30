import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dropEvicted, sweepEvictedFiles } from "./pty-sidecar-eviction";
import { RingBuffer } from "./ring-buffer";

describe("evicted ring files", () => {
  it("a start removes the ring files an ended sidecar left, nothing else", () => {
    const dir = mkdtempSync(join(tmpdir(), "ring-evicted-"));
    writeFileSync(join(dir, "a.bin"), "x");
    writeFileSync(join(dir, "b.bin"), "y");
    writeFileSync(join(dir, "notes.txt"), "keep");
    expect(sweepEvictedFiles(dir)).toBe(2);
    expect(existsSync(join(dir, "a.bin"))).toBe(false);
    expect(existsSync(join(dir, "notes.txt"))).toBe(true);
    expect(sweepEvictedFiles(join(dir, "missing"))).toBe(0);
  });

  it("a session leaving the sidecar deletes its evicted ring", () => {
    const file = join(mkdtempSync(join(tmpdir(), "ring-evicted-")), "s.bin");
    writeFileSync(file, "history");
    const s = {
      id: "s",
      ringBuffer: new RingBuffer(1024),
      pendingBytes: 0,
      lastActivityAt: 0,
      evictedPath: file,
    };
    dropEvicted(s);
    expect(existsSync(file)).toBe(false);
    expect(s.evictedPath).toBeNull();
    dropEvicted(s);
  });
});
