import { describe, expect, it } from "vitest";
import type { Pane } from "../stores/workspace/types";
import { mountBehind, sleepingPaneOn } from "./agent-browser-open";

const pane = (id: string, type: Pane["type"], url?: string) => ({ id, type, url }) as Pane;

describe("sleepingPaneOn", () => {
  const panes = {
    t: pane("t", "terminal"),
    b1: pane("b1", "browser", "http://localhost:5173/"),
    b2: pane("b2", "browser", "http://localhost:3300/admin"),
  };

  it("finds a browser pane on the same origin, never another port", () => {
    expect(sleepingPaneOn(panes, "http://localhost:3300/admin/campaigns", {})).toBe("b2");
    expect(sleepingPaneOn(panes, "http://localhost:4000/", {})).toBeNull();
  });

  it("leaves a floating pane alone", () => {
    expect(sleepingPaneOn(panes, "http://localhost:3300/x", { b2: {} })).toBeNull();
  });
});

describe("mountBehind", () => {
  const none = new Set<string>();

  it("keeps the shown project first and drops the oldest", () => {
    expect(mountBehind(["a", "b", "c"], "d", none)).toEqual(["a", "d", "b"]);
    expect(mountBehind(["a", "b"], "b", none)).toEqual(["a", "b"]);
    expect(mountBehind(["a"], "d", none)).toEqual(["a", "d"]);
    expect(mountBehind([], "d", none)).toEqual([]);
  });

  it("never unmounts a project whose browser is in use", () => {
    expect(mountBehind(["a", "b", "c"], "d", new Set(["c"]))).toEqual(["a", "d", "c"]);
    expect(mountBehind(["a", "b", "c"], "d", new Set(["b", "c"]))).toEqual(["a", "b", "c"]);
  });
});
