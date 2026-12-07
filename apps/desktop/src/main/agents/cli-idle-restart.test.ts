import { describe, expect, it } from "vitest";
import { idleOnOldCli, type RestartContext, restartBlocker } from "./cli-idle-restart";
import type { IdleSession } from "./idle-suspend";

const MIN = 60_000;
const NOW = 1_000_000 * MIN;

const session = (
  over: Partial<IdleSession & { cliVersion: string | null; hasSessionHandle: boolean }> = {},
) => ({
  id: "a1",
  cliType: "claude-code",
  status: "waiting_input" as const,
  launchedInShell: false,
  prWatch: false,
  driven: false,
  startedAt: (NOW - 600 * MIN) / 1000,
  statusChangedAt: NOW - 45 * MIN,
  lastActivityAt: null,
  cliVersion: "2.1.336",
  hasSessionHandle: true,
  ...over,
});

const ctx = (over: Partial<RestartContext> = {}): RestartContext => ({
  now: NOW,
  days: 0,
  minutes: 30,
  exempt: new Set(),
  awaitingApproval: () => false,
  questionOnScreen: () => false,
  activity: () => undefined,
  shown: () => false,
  holds: () => false,
  resumable: () => true,
  ...over,
});

const newer = { installed: "2.1.337", installedAt: NOW - 60 * MIN };

describe("idleOnOldCli", () => {
  it("picks a session idle past the limit whose CLI has a newer install", () => {
    expect(idleOnOldCli(session(), ctx(), newer)).toBe(45 * MIN);
  });

  it("leaves it while recent, already current, Off, or a shell", () => {
    expect(idleOnOldCli(session(), ctx({ activity: () => NOW - 5 * MIN }), newer)).toBeNull();
    expect(idleOnOldCli(session({ cliVersion: "2.1.337" }), ctx(), newer)).toBeNull();
    expect(idleOnOldCli(session(), ctx({ minutes: 0 }), newer)).toBeNull();
    expect(idleOnOldCli(session({ launchedInShell: true }), ctx(), newer)).toBeNull();
    expect(idleOnOldCli(session(), ctx(), undefined)).toBeNull();
  });
});

describe("restartBlocker", () => {
  it("lets a free, unseen session restart", () => {
    expect(restartBlocker(session(), ctx())).toBeNull();
  });

  it("keeps what a restart would cut short or the person is looking at", () => {
    expect(restartBlocker(session({ status: "running" }), ctx())).toBe("running");
    expect(restartBlocker(session(), ctx({ shown: () => true }))).toBe("on screen");
    expect(restartBlocker(session(), ctx({ holds: () => true }))).toBe("draft or queued message");
    expect(restartBlocker(session({ prWatch: true }), ctx())).toBe("pr watch");
    expect(restartBlocker(session({ hasSessionHandle: false }), ctx())).toBe(
      "no session to resume",
    );
    expect(restartBlocker(session(), ctx({ resumable: () => false }))).toBe("no session to resume");
    expect(restartBlocker(session(), ctx({ questionOnScreen: () => true }))).toBe(
      "needs attention",
    );
  });
});
