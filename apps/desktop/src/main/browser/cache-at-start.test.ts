import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ keep: false, cleared: [] as string[] }));
vi.mock("electron", () => ({
  app: { getPath: () => "/unused" },
  session: {
    fromPartition: (name: string) => ({
      clearCache: async () => state.cleared.push(name),
      clearCodeCaches: async () => undefined,
    }),
  },
}));
vi.mock("../db/queries/projects", () => ({
  listProjects: () => [{ id: "a" }, { id: "b" }, { id: "C" }],
}));
vi.mock("node:fs", () => ({ readdirSync: () => ["project-a", "project-c"] }));
vi.mock("../db/queries/settings", () => ({
  getAppSettings: () => ({ keepBrowserCache: state.keep }),
}));
vi.mock("../lib/logger", () => ({ logger: { info: vi.fn(), warn: vi.fn() } }));

const { clearBrowserCachesAtStart } = await import("./cache-at-start");

describe("clearBrowserCachesAtStart", () => {
  beforeEach(() => {
    state.cleared = [];
  });

  it("empties the cache of each project partition on disk unless the person keeps it", async () => {
    state.keep = false;
    await clearBrowserCachesAtStart({} as never);
    expect(state.cleared).toEqual(["persist:project-a", "persist:project-C"]);
    state.cleared = [];
    state.keep = true;
    await clearBrowserCachesAtStart({} as never);
    expect(state.cleared).toEqual([]);
  });
});
