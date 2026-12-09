import { describe, expect, it, vi } from "vitest";

let finishSpawn: (id: string) => void = () => {};
const runCommandInNewTab = vi.fn(() => new Promise<string>((r) => (finishSpawn = r)));
vi.mock("../lib/spawn-shell", () => ({ runCommandBeside: vi.fn(), runCommandInNewTab }));
vi.mock("../lib/trpc-client", () => ({ trpcInvoke: vi.fn(async () => []), trpcMutate: vi.fn() }));

const { updateAndRestart } = await import("./use-cli-updates");
const { useCliRestartStore } = await import("../stores/cli-restarts");

describe("updateAndRestart", () => {
  it("runs a CLI's install once: a second ask joins its sessions to the running one", async () => {
    const first = updateAndRestart("P", [{ command: "codex update", agentIds: ["c1"] }]);
    await updateAndRestart("P", [{ command: "codex update", agentIds: ["c1", "c2"] }]);
    finishSpawn("shell-1");
    await first;
    expect(runCommandInNewTab).toHaveBeenCalledTimes(1);
    const { pending, updates } = useCliRestartStore.getState();
    expect(pending).toMatchObject({ c1: "update", c2: "update" });
    expect(updates.c1?.shellId).toBe("shell-1");
    expect(updates.c2?.shellId).toBe("shell-1");
  });
});
