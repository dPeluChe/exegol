import { describe, expect, it } from "vitest";
import {
  appendScrollback,
  SCROLLBACK_CHUNK_CHARS,
  scrollbackStripTail,
  scrollbackTail,
} from "./scrollback-buffer";
import type { SessionMaps } from "./session-maps";
import { stripAnsi, stripOscSequences } from "./status-parser";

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

describe("scrollbackStripTail", () => {
  const clean = (text: string) => stripAnsi(stripOscSequences(text)).trim();
  const payload = "p".repeat(500);

  it("drops an OSC payload whose introducer fell before the cut", () => {
    const chunks = ["old \x1b]1337;", payload, "\x07Allow edit?"];
    expect(clean(scrollbackStripTail(chunks, 300))).toBe("Allow edit?");
    expect(clean(scrollbackStripTail(["\x1b]8;;", payload, "\x1b\\Proceed?"], 300))).toBe(
      "Proceed?",
    );
  });

  it("keeps nothing when the cut tail may sit in an unterminated payload", () => {
    expect(scrollbackStripTail(["\x1b]1337;", payload, "still payload"], 300)).toBe("");
  });

  it("starts at the first escape when no terminator precedes it", () => {
    const chunks = ["\x1b]0;", payload, "\x1b[1mBold?\x1b[0m"];
    expect(clean(scrollbackStripTail(chunks, 300))).toBe("Bold?");
  });

  it("keeps text before the first sequence when nothing was cut", () => {
    const chunks = ["Ready\x1b]0;title\x07 now"];
    expect(clean(scrollbackStripTail(chunks, 1000))).toBe("Ready now");
  });
});
