import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "exegol-events-"));
let listener: ((type: string, name: string) => void) | null = null;

vi.mock("node:fs", async (orig) => ({
  ...(await orig<typeof import("node:fs")>()),
  watch: (_dir: string, fn: (type: string, name: string) => void) => {
    listener = fn;
    return { close: () => {} };
  },
}));
vi.mock("./wrappers", () => ({ getEventsDir: () => dir }));
vi.mock("../lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn() } }));

const { startNotifyHandler, stopNotifyHandler } = await import("./notify-handler");

afterEach(() => stopNotifyHandler());

function event(name: string, type: string): void {
  writeFileSync(join(dir, name), JSON.stringify({ type, agentId: "a1", ts: 1 }));
}

describe("notify handler", () => {
  it("applies each file once, in the order the watcher saw them, and removes it", async () => {
    const seen: string[] = [];
    startNotifyHandler((e) => seen.push(e.type));
    event("1.json", "tool_use");
    event("2.json", "stop");
    for (const n of ["1.json", "1.json", "2.json", "2.json", "1.json"]) listener?.("change", n);
    await vi.waitFor(() => expect(existsSync(join(dir, "2.json"))).toBe(false));
    await new Promise((r) => setTimeout(r, 20));
    expect(seen).toEqual(["tool_use", "stop"]);
    expect(existsSync(join(dir, "1.json"))).toBe(false);
  });

  it("leaves a half-written file for its next change event", async () => {
    const seen: string[] = [];
    startNotifyHandler((e) => seen.push(e.type));
    writeFileSync(join(dir, "3.json"), '{"type":"st');
    listener?.("change", "3.json");
    await new Promise((r) => setTimeout(r, 20));
    expect(existsSync(join(dir, "3.json"))).toBe(true);
    event("3.json", "stop");
    listener?.("change", "3.json");
    await vi.waitFor(() => expect(seen).toEqual(["stop"]));
    rmSync(dir, { recursive: true, force: true });
  });
});
