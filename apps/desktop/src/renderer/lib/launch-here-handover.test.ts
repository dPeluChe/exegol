import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const agents: Record<string, { cliType: string; status: string; alias?: string }> = {};
  const store = {
    getState: () => ({ agents }),
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  return {
    agents,
    notify: () => {
      for (const fn of [...listeners]) fn();
    },
    agentStore: store,
    workspaceStore: {
      getState: () => ({ projectWorkspaces: { p: { panes: { pane: { agentId: "new" } } } } }),
      subscribe: () => () => {},
    },
    mutate: vi.fn((..._args: unknown[]) => Promise.resolve()),
  };
});

vi.mock("../stores/agents", () => ({ useAgentStore: h.agentStore }));
vi.mock("../stores/workspace", () => ({ useWorkspaceStore: h.workspaceStore }));
vi.mock("../stores/toasts", () => ({ useToastStore: { getState: () => ({ addToast: vi.fn() }) } }));
vi.mock("../hooks/use-delete-agent", () => ({
  deleteAgent: vi.fn(),
  pendingStop: () => Promise.resolve(),
}));
vi.mock("../hooks/use-resume-agent", () => ({ setPaneIn: vi.fn() }));
vi.mock("./ended-session-actions", () => ({ handOver: vi.fn() }));
vi.mock("./trpc-client", () => ({
  trpcInvoke: () => Promise.resolve(false),
  trpcMutate: h.mutate,
}));

import { handOverWhenUp, hereState } from "./launch-here-handover";

describe("handOverWhenUp", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    h.agents.src = { cliType: "shell", status: "running" };
    h.agents.new = { cliType: "claude-code", status: "running", alias: "civet" };
  });
  afterEach(() => vi.useRealTimers());

  it("expects the name the session started with, so a rename while it starts is kept", async () => {
    handOverWhenUp("src", hereState(h.agents.src), "new", "p", "pane", true);
    h.agents.new = { cliType: "claude-code", status: "waiting_input", alias: "chosen-by-user" };
    h.notify();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(h.mutate).toHaveBeenCalledWith("agents.inheritAlias", {
      id: "new",
      fromId: "src",
      expect: "civet",
    });
  });
});
