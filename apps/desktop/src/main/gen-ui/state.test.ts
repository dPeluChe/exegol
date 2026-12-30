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
  const fx = { show: vi.fn(), close: vi.fn(), needsYou: vi.fn(), deliver: vi.fn(() => true) };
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
    expect(fx.close).toHaveBeenCalledWith(expect.objectContaining({ agentId: "a1" }));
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

  it("a new one replaces only its session's tab; no wait means a message", () => {
    const { fx, ui } = setup();
    const first = ui.show(req(), false);
    const neighbour = ui.show(req("a2"), false);
    const second = ui.show(req(), false);
    expect(ui.inProject("p1").map((v) => v.id)).toEqual([neighbour.id, second.id]);
    expect(fx.close).not.toHaveBeenCalled();
    expect(fx.deliver).not.toHaveBeenCalled();
    expect(ui.finish("a1", first.id, genUiEnded("closed", "Pick"))).toBe("gone");
    expect(ui.finish("a1", second.id, genUiEnded("closed", "Pick"))).toBe("ok");
    expect(fx.deliver).toHaveBeenCalledWith(second, expect.objectContaining({ status: "closed" }));
  });

  it("no wait: an answer that cannot be queued keeps the UI open; ui_wait only reads its result", async () => {
    const { fx, ui } = setup();
    const view = ui.show(req(), false);
    await expect(ui.wait("a1", view.id)).rejects.toThrow(/does not wait/);
    fx.deliver.mockReturnValueOnce(false);
    expect(ui.finish("a1", view.id, genUiEnded("closed", "Pick"))).toBe("undelivered");
    expect(ui.current("a1")?.id).toBe(view.id);
    expect(fx.close).not.toHaveBeenCalled();
    expect(ui.finish("a1", view.id, genUiEnded("closed", "Pick"))).toBe("ok");
    expect(await ui.wait("a1", view.id)).toMatchObject({ status: "closed" });
  });

  it("results are kept per session, not pushed out by other sessions", async () => {
    const { ui } = setup();
    const mine = ui.show(req("a1"), true);
    ui.finish("a1", mine.id, genUiEnded("closed", "Pick"));
    for (let i = 0; i < 30; i++) {
      const other = ui.show(req(`b${i}`), false);
      ui.finish(`b${i}`, other.id, genUiEnded("closed", "Pick"));
    }
    expect(await ui.wait("a1", mine.id)).toMatchObject({ status: "closed" });
    expect(ui.waitingAgents()).toEqual([]);
    expect(ui.inProject("p1")).toEqual([]);
  });

  it("a session that ends takes its window with it and tells nobody", async () => {
    const { fx, ui } = setup();
    const view = ui.show(req(), false);
    ui.forget("a1");
    expect(fx.close).toHaveBeenCalledWith(expect.objectContaining({ agentId: "a1" }));
    expect(fx.deliver).not.toHaveBeenCalled();
    await expect(ui.wait("a1", view.id)).rejects.toThrow();
    await expect(ui.wait("other", view.id)).rejects.toThrow();
  });
});
