import { beforeEach, describe, expect, it } from "vitest";
import {
  consumeMissedOutput,
  forgetTerminalViewers,
  forgetViewer,
  hasVisibleViewer,
  outputTargets,
  revealNeedsRepaint,
  setTerminalViewerVisible,
} from "./pty-visibility";

const PANE = 1;
const FLOATING = 2;

describe("terminal visibility gate", () => {
  beforeEach(() => {
    for (const id of ["a", "b"]) forgetTerminalViewers(id);
  });

  it("treats an agent nobody reported on as visible", () => {
    // Fail open: an older renderer, a race or a bug must never silence a
    // terminal. The gate can only ever be an optimisation.
    expect(hasVisibleViewer("never-reported")).toBe(true);
  });

  it("stops shipping output once every view reports hidden", () => {
    setTerminalViewerVisible("a", PANE, true, "view");
    expect(hasVisibleViewer("a")).toBe(true);
    setTerminalViewerVisible("a", PANE, false, "view");
    expect(hasVisibleViewer("a")).toBe(false);
  });

  it("tracks views separately, so one hiding does not silence another", () => {
    // A pane and a floating window can show the same agent.
    setTerminalViewerVisible("a", PANE, true, "view");
    setTerminalViewerVisible("a", FLOATING, true, "view");
    setTerminalViewerVisible("a", PANE, false, "view");
    expect(hasVisibleViewer("a")).toBe(true);
    setTerminalViewerVisible("a", FLOATING, false, "view");
    expect(hasVisibleViewer("a")).toBe(false);
  });

  it("sends to each window showing the agent once; every window when nobody reported", () => {
    expect(outputTargets("a")).toBeNull();
    setTerminalViewerVisible("a", PANE, true, "pane");
    setTerminalViewerVisible("a", PANE, true, "mirror");
    setTerminalViewerVisible("a", FLOATING, true, "view");
    expect([...(outputTargets("a") ?? [])].sort()).toEqual([PANE, FLOATING]);
    setTerminalViewerVisible("a", PANE, false, "pane");
    setTerminalViewerVisible("a", PANE, false, "mirror");
    setTerminalViewerVisible("a", FLOATING, false, "view");
    expect(outputTargets("a")).toEqual([]);
  });

  it("repaints only the window that missed output, once per gap", () => {
    // A floating view stays on screen while the Dashboard mirror in the main window is hidden
    setTerminalViewerVisible("a", PANE, false, "mirror");
    setTerminalViewerVisible("a", FLOATING, true, "view");
    expect(outputTargets("a")).toEqual([FLOATING]);
    expect(consumeMissedOutput("a", FLOATING)).toBe(false);
    expect(consumeMissedOutput("a", PANE)).toBe(true);
    expect(consumeMissedOutput("a", PANE)).toBe(false);
  });

  it("tracks two views in the same window separately (pane + Overview mirror)", () => {
    setTerminalViewerVisible("a", PANE, true, "pane");
    setTerminalViewerVisible("a", PANE, true, "mirror");
    setTerminalViewerVisible("a", PANE, false, "pane");
    expect(hasVisibleViewer("a")).toBe(true);
    forgetViewer(PANE);
    expect(hasVisibleViewer("a")).toBe(false);
  });

  it("is idempotent — repeated reports from one view say the same thing", () => {
    // The counter version needed a clamp here; identity makes it structural.
    setTerminalViewerVisible("a", PANE, true, "view");
    setTerminalViewerVisible("a", PANE, true, "view");
    setTerminalViewerVisible("a", PANE, false, "view");
    expect(hasVisibleViewer("a")).toBe(false);
  });

  it("drops a window's views when it is destroyed, so a reload cannot leak", () => {
    // A renderer reload never sends "hidden" for what it was showing. Without
    // this the gate silently degrades to a no-op after one Cmd+R.
    setTerminalViewerVisible("a", PANE, true, "view");
    setTerminalViewerVisible("b", PANE, true, "view");
    forgetViewer(PANE);
    expect(hasVisibleViewer("a")).toBe(false);
    expect(hasVisibleViewer("b")).toBe(false);
  });

  it("leaves the window's mark to the hidden view when a fresh one mounts first", () => {
    setTerminalViewerVisible("a", PANE, false, "mirror");
    outputTargets("a");
    setTerminalViewerVisible("a", PANE, true, "new");
    expect(revealNeedsRepaint("a", PANE, true, true)).toBe(false);
    expect(revealNeedsRepaint("a", PANE, true, undefined)).toBe(true);
  });

  it("forgets an agent entirely, so a closed pane leaves no phantom hidden view", () => {
    setTerminalViewerVisible("a", PANE, false, "view");
    outputTargets("a");
    forgetTerminalViewers("a");
    expect(hasVisibleViewer("a")).toBe(true);
    expect(consumeMissedOutput("a", PANE)).toBe(false);
  });
});
