import type { AgentProvider } from "@exegol/shared";
import { describe, expect, it } from "vitest";
import { launchHereStart, relaunchState, startOutcome } from "./launch-here";

const provider = (id: string, supportsResume = true, installed = true) =>
  ({ id, name: id, installed, capabilities: { supportsResume } }) as unknown as AgentProvider;

describe("relaunchState", () => {
  it("offers a relaunch only for a CLI typed in a terminal, once it is back at the prompt", () => {
    expect(relaunchState({ id: "a", cliType: "shell", status: "idle" })).toBe("none");
    expect(relaunchState({ id: "a", cliType: "agy", status: "idle" })).toBe("none");
    expect(relaunchState({ id: "a", cliType: "agy", status: "idle", launchedInShell: true })).toBe(
      "ready",
    );
    expect(
      relaunchState({ id: "a", cliType: "agy", status: "running", launchedInShell: true }),
    ).toBe("exit-first");
  });
});

describe("launchHereStart", () => {
  const providers = [
    provider("shell"),
    provider("aider", false, false),
    provider("claude-code"),
    provider("agy"),
    provider("gemini", false),
  ];

  it("relaunches the typed CLI continuing its conversation", () => {
    const start = launchHereStart(
      {
        id: "a1",
        cliType: "agy",
        status: "idle",
        launchedInShell: true,
        alias: "civet",
        resumeCommand: "agy --conversation=0f30",
      },
      providers,
    );
    expect(start?.provider.id).toBe("agy");
    expect(start?.session).toMatchObject({ agentId: "a1", cliType: "agy", alias: "civet" });
  });

  it("starts fresh when this run left no handle to resume", () => {
    const start = launchHereStart(
      { id: "a1", cliType: "agy", status: "idle", launchedInShell: true },
      providers,
    );
    expect(start).toMatchObject({ provider: { id: "agy" }, session: null });
  });

  it("starts fresh when the CLI cannot resume", () => {
    const start = launchHereStart(
      { id: "a1", cliType: "gemini", status: "idle", launchedInShell: true },
      providers,
    );
    expect(start).toMatchObject({ provider: { id: "gemini" }, session: null });
  });

  it("offers the first installed agent from a plain terminal", () => {
    const start = launchHereStart({ id: "s", cliType: "shell", status: "idle" }, providers);
    expect(start).toMatchObject({ provider: { id: "claude-code" }, session: null });
  });
});

describe("startOutcome", () => {
  it("waits through spawning, then says up or ended", () => {
    expect(startOutcome("spawning")).toBe("pending");
    expect(startOutcome("running")).toBe("pending");
    expect(startOutcome(undefined)).toBe("pending");
    expect(startOutcome("waiting_input")).toBe("up");
    expect(startOutcome("failed")).toBe("ended");
  });
});
