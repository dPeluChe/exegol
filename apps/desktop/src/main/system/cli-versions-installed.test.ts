import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ path: "/a", onPath: new Set(["claude"]), stats: 0 }));
vi.mock("electron", () => ({ net: {} }));
vi.mock("../lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn() } }));
vi.mock("../agents/registry", () => ({
  getProviderRegistry: () => ({
    list: () => [
      { id: "claude-code", command: "claude" },
      { id: "codex", command: "codex" },
      { id: "shell", command: "zsh" },
    ],
  }),
}));
vi.mock("../agents/shell-path", () => ({
  _getFullPath: () => state.path,
  commandOnPath: (cmd: string) => {
    state.stats++;
    return state.onPath.has(cmd);
  },
  findAllOnPath: () => [],
  shellPathReady: () => Promise.resolve(),
}));
const { installedProviderIds } = await import("./cli-versions");

describe("installedProviderIds", () => {
  afterEach(() => vi.useRealTimers());

  it("answers from the last look while PATH holds, for a few seconds", () => {
    vi.useFakeTimers({ now: 1_000_000 });
    expect([...installedProviderIds()]).toEqual(["claude-code"]);
    const stats = state.stats;
    state.onPath.add("codex");
    expect([...installedProviderIds()]).toEqual(["claude-code"]);
    expect(state.stats).toBe(stats);
    vi.advanceTimersByTime(5_000);
    expect([...installedProviderIds()].sort()).toEqual(["claude-code", "codex"]);
  });

  it("looks again as soon as PATH changes", () => {
    vi.useFakeTimers({ now: 2_000_000 });
    installedProviderIds();
    state.onPath.delete("codex");
    state.path = "/b";
    expect([...installedProviderIds()]).toEqual(["claude-code"]);
  });
});
