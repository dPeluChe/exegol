import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// Holds the periodic (async) write open so a test can land the final save in the middle of it
const gate = vi.hoisted(() => ({ wait: null as Promise<void> | null }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...real,
    writeFile: async (...args: Parameters<typeof real.writeFile>) => {
      await real.writeFile(...args);
      if (gate.wait) await gate.wait;
    },
  };
});

import { HeadlessEmulator } from "./headless-emulator";
import {
  flushPendingScrollback,
  flushScrollbackSync,
  queueScrollbackFlush,
  rescheduleScrollbackFlush,
  scheduleScrollbackFlush,
  scrollbackDelay,
} from "./pty-scrollback";
import type { Session } from "./pty-session-types";

const settle = () => new Promise((r) => setTimeout(r, 20));
const dirs: string[] = [];

function session(emulator: HeadlessEmulator, id = "a1"): Session {
  const dir = mkdtempSync(join(tmpdir(), "exegol-scrollback-"));
  dirs.push(dir);
  return { id, emulator, scrollbackPath: join(dir, `${id}.ansi`) } as Session;
}

const nextMacrotask = () => new Promise((r) => setImmediate(r));

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("scrollback flush dirty check", () => {
  it("serializes once per change: an idle session skips the snapshot", async () => {
    const emulator = new HeadlessEmulator(80, 24);
    const s = session(emulator);
    const snapshot = vi.spyOn(emulator, "snapshot");

    emulator.write("hello");
    await settle();
    flushScrollbackSync(s);
    flushScrollbackSync(s);
    expect(snapshot).toHaveBeenCalledTimes(1);
    expect(readFileSync(s.scrollbackPath as string, "utf-8")).toContain("hello");

    emulator.write(" world");
    await settle();
    flushScrollbackSync(s);
    expect(snapshot).toHaveBeenCalledTimes(2);
    expect(readFileSync(s.scrollbackPath as string, "utf-8")).toContain("hello world");

    emulator.resize(100, 30);
    flushScrollbackSync(s);
    expect(snapshot).toHaveBeenCalledTimes(3);
    emulator.dispose();
  });

  it("hasContent is false until output arrives, and a resize is not output", () => {
    const emulator = new HeadlessEmulator(80, 24);
    emulator.resize(120, 40);
    expect(emulator.hasContent).toBe(false);
    emulator.write("$ ");
    expect(emulator.hasContent).toBe(true);
    emulator.dispose();
  });

  it("spreads due flushes one serialize per macrotask, with the same content", async () => {
    const a = new HeadlessEmulator(80, 24);
    const b = new HeadlessEmulator(80, 24);
    const sa = session(a, "a1");
    const sb = session(b, "b1");
    a.write("alpha");
    b.write("beta");
    await settle();
    const snapA = vi.spyOn(a, "snapshot");
    const snapB = vi.spyOn(b, "snapshot");

    queueScrollbackFlush(sa);
    queueScrollbackFlush(sb);
    queueScrollbackFlush(sa);
    await nextMacrotask();
    expect(snapA.mock.calls.length + snapB.mock.calls.length).toBe(1);
    // The rename is the last step of each write: a slow disk needs more than a fixed wait
    await vi.waitFor(() => {
      for (const s of [sa, sb]) expect(existsSync(s.scrollbackPath as string)).toBe(true);
    });
    expect(snapA).toHaveBeenCalledTimes(1);
    expect(snapB).toHaveBeenCalledTimes(1);
    expect(readFileSync(sa.scrollbackPath as string, "utf-8")).toBe(a.snapshot());
    expect(readFileSync(sb.scrollbackPath as string, "utf-8")).toBe(b.snapshot());
    a.dispose();
    b.dispose();
  });

  it("saves a long history less often, unless this file is its only copy", async () => {
    const emulator = new HeadlessEmulator(80, 24);
    const s = Object.assign(session(emulator, "d1"), { mode: "sidecar", flushTimer: null });
    const sized = async (chars: number) => {
      vi.spyOn(emulator, "snapshot").mockReturnValueOnce("x".repeat(chars));
      emulator.write("more");
      await settle();
      flushScrollbackSync(s as Session);
      return scrollbackDelay(s as Session);
    };
    expect(scrollbackDelay(s as Session)).toBe(5_000);
    expect(await sized(9_000)).toBe(5_000);
    expect(await sized(300_000)).toBe(30_000);
    expect(await sized(2_000_000)).toBe(60_000);
    expect(scrollbackDelay({ ...s, mode: "legacy" } as Session)).toBe(5_000);

    emulator.dispose();
  });

  it("Clear Terminal does not wait for the delay of the history it cleared", () => {
    vi.useFakeTimers();
    try {
      const emulator = new HeadlessEmulator(80, 24);
      const s = Object.assign(session(emulator, "e1"), { mode: "sidecar", flushTimer: null });
      const saves = vi.spyOn(emulator, "snapshot").mockReturnValueOnce("x".repeat(600_000));
      emulator.write("long");
      flushScrollbackSync(s as Session);
      scheduleScrollbackFlush(s as Session);
      expect(s.flushTimer).not.toBeNull();
      emulator.clear();
      rescheduleScrollbackFlush(s as Session);
      vi.advanceTimersByTime(5_100);
      expect(saves).toHaveBeenCalledTimes(2);
      emulator.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a quit saves the sessions whose save was still waiting, and only those", async () => {
    const [a, b] = [new HeadlessEmulator(80, 24), new HeadlessEmulator(80, 24)];
    const waiting = Object.assign(session(a, "f1"), { flushTimer: null }) as Session;
    const idle = Object.assign(session(b, "f2"), { flushTimer: null }) as Session;
    a.write("last answer");
    b.write("from the ring");
    await settle();
    scheduleScrollbackFlush(waiting);
    flushPendingScrollback([waiting, idle]);
    expect(waiting.flushTimer).toBeNull();
    expect(readFileSync(waiting.scrollbackPath as string, "utf-8")).toContain("last answer");
    expect(existsSync(idle.scrollbackPath as string)).toBe(false);
    a.dispose();
    b.dispose();
  });

  it("keeps saving after a Retry rebuilt the model, whose count of changes starts again", async () => {
    const old = new HeadlessEmulator(80, 24);
    const s = session(old, "g1");
    for (let i = 0; i < 20; i++) old.write(`line ${i}\r\n`);
    await settle();
    flushScrollbackSync(s);
    s.emulator = new HeadlessEmulator(80, 24);
    s.emulator.write("after the retry");
    await settle();
    queueScrollbackFlush(s);
    await vi.waitFor(() =>
      expect(readFileSync(s.scrollbackPath as string, "utf-8")).toContain("after the retry"),
    );
    old.dispose();
    s.emulator.dispose();
  });

  it("a slow periodic write never overwrites the final save made while it was in flight", async () => {
    const emulator = new HeadlessEmulator(80, 24);
    const s = session(emulator, "c1");
    emulator.write("periodic");
    await settle();
    let release = () => {};
    gate.wait = new Promise<void>((r) => {
      release = r;
    });

    queueScrollbackFlush(s);
    await nextMacrotask();
    await settle();
    emulator.write(" final");
    await settle();
    flushScrollbackSync(s);
    const final = readFileSync(s.scrollbackPath as string, "utf-8");
    expect(final).toContain("periodic final");

    gate.wait = null;
    release();
    await vi.waitFor(() =>
      expect(readdirSync(join(s.scrollbackPath as string, ".."))).toEqual(["c1.ansi"]),
    );
    expect(readFileSync(s.scrollbackPath as string, "utf-8")).toBe(final);
    emulator.dispose();
  });
});
