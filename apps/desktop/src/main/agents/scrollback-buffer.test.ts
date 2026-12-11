import { describe, expect, it } from "vitest";
import { appendScrollback, SCROLLBACK_CHUNK_CHARS, scrollbackTail } from "./scrollback-buffer";
import type { SessionMaps } from "./session-maps";

function mapsWith(id: string): SessionMaps {
  return {
    scrollbackBuffers: new Map([[id, []]]),
    scrollbackSizes: new Map([[id, 0]]),
  } as unknown as SessionMaps;
}

describe("appendScrollback", () => {
  it("merges small chunks so a stream of echoes stays a short array", () => {
    const maps = mapsWith("a");
    for (let i = 0; i < 10_000; i++) appendScrollback(maps, "a", "x", 1 << 20);
    const chunks = maps.scrollbackBuffers.get("a") ?? [];
    expect(chunks.length).toBe(Math.ceil(10_000 / SCROLLBACK_CHUNK_CHARS));
    expect(chunks.join("")).toBe("x".repeat(10_000));
    expect(maps.scrollbackSizes.get("a")).toBe(10_000);
  });

  it("keeps the newest output within the limit", () => {
    const maps = mapsWith("a");
    const big = "a".repeat(SCROLLBACK_CHUNK_CHARS);
    for (let i = 0; i < 5; i++) appendScrollback(maps, "a", big, SCROLLBACK_CHUNK_CHARS * 2);
    appendScrollback(maps, "a", "tail", SCROLLBACK_CHUNK_CHARS * 2);
    const text = (maps.scrollbackBuffers.get("a") ?? []).join("");
    expect(text.endsWith("tail")).toBe(true);
    expect(text.length).toBeLessThanOrEqual(SCROLLBACK_CHUNK_CHARS * 2);
    expect(maps.scrollbackSizes.get("a")).toBe(text.length);
  });

  it("ignores a session with no buffer", () => {
    const maps = mapsWith("a");
    appendScrollback(maps, "b", "x", 100);
    expect(maps.scrollbackBuffers.has("b")).toBe(false);
  });
});

describe("scrollbackTail", () => {
  it("returns the last characters across chunk borders", () => {
    expect(scrollbackTail(["abc", "def", "gh"], 4)).toBe("efgh");
    expect(scrollbackTail(["abc", "def"], 100)).toBe("abcdef");
  });

  it("is empty with no buffer or no room", () => {
    expect(scrollbackTail(undefined, 10)).toBe("");
    expect(scrollbackTail(["abc"], 0)).toBe("");
  });
});
