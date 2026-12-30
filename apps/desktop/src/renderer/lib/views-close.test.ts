import { describe, expect, it } from "vitest";
import { closedViews, projectsWithViews } from "./views-close";

const ws = (panes: Record<string, string[]>) =>
  Object.fromEntries(
    Object.entries(panes).map(([pid, types]) => [
      pid,
      { panes: Object.fromEntries(types.map((type, i) => [`${pid}-${i}`, { type }])) },
    ]),
  );

describe("closedViews", () => {
  it("names a project only when its last Views pane is gone", () => {
    const before = projectsWithViews(ws({ a: ["views", "views"], b: ["views"], c: ["terminal"] }));
    const after = projectsWithViews(ws({ a: ["views"], b: ["terminal"], c: ["terminal"] }));
    expect(closedViews(before, after)).toEqual(["b"]);
  });

  it("leaves a pane moved to another tab alone: it is still in the project", () => {
    const same = projectsWithViews(ws({ a: ["terminal", "views"] }));
    expect(closedViews(same, projectsWithViews(ws({ a: ["views", "terminal"] })))).toEqual([]);
  });
});
