import { type GenUiView, genUiEnded } from "@exegol/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GEN_UI_POLL_MS, GEN_UI_WAIT_MS, type GenUiEffects, GenUiRegistry } from "./state";

const req = (agentId = "a1"): Omit<GenUiView, "id"> => ({
  kind: "checklist",
  title: "Pick",
  spec: { items: [{ id: "x", label: "X" }] },
  agentId,
  projectId: "p1",
  projectName: "P",
  sessionName: "s",
});

function setup() {
  const fx = { show: vi.fn(), close: vi.fn(), needsYou: vi.fn(), deliver: vi.fn() };
  return { fx, ui: new GenUiRegistry(fx as GenUiEffects) };
}

describe("GenUiRegistry", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("wait: a poll returns null after its slice, the answer wakes it and the window closes", async () => {
    const { fx, ui } = setup();
    const view = ui.show(req(), true);
    expect(fx.needsYou).toHaveBeenCalledWith(view, true);
    const first = ui.wait("a1", view.id);
    await vi.advanceTimersByTimeAsync(GEN_UI_POLL_MS);
    expect(await first).toBeNull();
    const second = ui.wait("a1", view.id);
    ui.finish("a1", view.id, genUiEnded("closed", "Pick"));
    expect(await second).toMatchObject({ status: "closed" });
    expect(fx.needsYou).toHaveBeenLastCalledWith(view, false);
    expect(fx.close).toHaveBeenCalledWith("a1");
    expect(fx.deliver).not.toHaveBeenCalled();
    // Ended between two polls: the next poll still gets it
    expect(await ui.wait("a1", view.id)).toMatchObject({ status: "closed" });
  });

  it("wait: past ten minutes it times out and closes", async () => {
    const { fx, ui } = setup();
    const view = ui.show(req(), true);
    await vi.advanceTimersByTimeAsync(GEN_UI_WAIT_MS);
    expect(ui.current("a1")).toBeNull();
    expect(await ui.wait("a1", view.id)).toMatchObject({ status: "timed_out" });
    expect(fx.close).toHaveBeenCalled();
  });

  it("a new one replaces the open one without closing the window; no wait means a message", () => {
    const { fx, ui } = setup();
    const first = ui.show(req(), false);
    const second = ui.show(req(), false);
    expect(fx.close).not.toHaveBeenCalled();
    expect(fx.deliver).not.toHaveBeenCalled();
    expect(ui.finish("a1", first.id, genUiEnded("closed", "Pick"))).toBe(false);
    ui.finish("a1", second.id, genUiEnded("closed", "Pick"));
    expect(fx.deliver).toHaveBeenCalledWith(second, expect.objectContaining({ status: "closed" }));
  });

  it("a session that ends takes its window with it and tells nobody", async () => {
    const { fx, ui } = setup();
    const view = ui.show(req(), false);
    ui.forget("a1");
    expect(fx.close).toHaveBeenCalledWith("a1");
    expect(fx.deliver).not.toHaveBeenCalled();
    await expect(ui.wait("a1", view.id)).rejects.toThrow();
    await expect(ui.wait("other", view.id)).rejects.toThrow();
  });
});
