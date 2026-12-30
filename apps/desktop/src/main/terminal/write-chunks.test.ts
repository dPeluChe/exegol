import { describe, expect, it } from "vitest";
import { writeChunks } from "./write-chunks";

describe("writeChunks", () => {
  it("keeps a write under the limit whole", () => {
    expect(writeChunks("abc", 4)).toEqual(["abc"]);
  });

  it("splits a long write in order with nothing lost", () => {
    const data = "x".repeat(10);
    const chunks = writeChunks(data, 4);
    expect(chunks.map((c) => c.length)).toEqual([4, 4, 2]);
    expect(chunks.join("")).toBe(data);
  });

  it("never splits a surrogate pair", () => {
    const data = "ab😀cd";
    const chunks = writeChunks(data, 3);
    expect(chunks).toEqual(["ab", "😀c", "d"]);
    expect(chunks.join("")).toBe(data);
  });
});
