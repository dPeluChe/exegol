import { describe, expect, it } from "vitest";
import { cliJobs, idleOnOldCli, type RestartContext, restartBlocker } from "./cli-idle-restart";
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
  hours: 0,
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
    expect(idleOnOldCli(session(), ctx({ personInput: () => NOW - 5 * MIN }), newer)).toBeNull();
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

describe("cliJobs", () => {
  const row = (pid: number, ppid: number, args: string, tpgid?: number) => ({
    pid,
    ppid,
    args,
    tpgid,
  });
  // As measured live: zsh runs claude in the foreground (its tpgid), claude runs Exegol's bridge
  const tree = [
    row(100, 1, "/bin/zsh -l", 101),
    row(101, 100, "claude --resume abc"),
    row(102, 101, "/Applications/Exegol.app/Contents/MacOS/Exegol /x/exegol-mcp-shim-bin.js"),
  ];

  it("counts neither the CLI under its shell nor the bridge", () => {
    expect(cliJobs(100, tree, [])).toEqual([]);
  });

  it("counts a job the CLI started, and another child of the shell", () => {
    const more = [...tree, row(103, 101, "node server.js"), row(104, 100, "sleep 600")];
    expect(
      cliJobs(100, more, [])
        ?.map((r) => r.pid)
        .sort(),
    ).toEqual([103, 104]);
  });

  it("cannot tell the CLI without a foreground leader under the shell", () => {
    expect(cliJobs(100, [row(100, 1, "/bin/zsh -l", 0), ...tree.slice(1)], [])).toBeNull();
  });

  it("takes the PTY's process as the CLI when it is not a shell", () => {
    expect(cliJobs(101, tree.slice(1), [])).toEqual([]);
  });
});

describe("cliJobs leaves out what dies harmlessly with the CLI", () => {
  it("takes a helper only in the exact form its CLI runs it, and keeps a job named like a server", () => {
    const sh = { pid: 1, ppid: 0, pgid: 1, tpgid: 2, tty: "s1", args: "/bin/zsh -ic devin" };
    const devin = { pid: 2, ppid: 1, pgid: 2, tpgid: 2, tty: "s1", args: "devin" };
    const acp = {
      pid: 3,
      ppid: 2,
      pgid: 2,
      tpgid: 2,
      tty: "s1",
      args: "/u/.local/bin/devin acp --process-model=in-process",
    };
    const other = { pid: 4, ppid: 2, pgid: 2, tpgid: 2, tty: "s1", args: "devin run long-job" };
    const build = {
      pid: 5,
      ppid: 2,
      pgid: 2,
      tpgid: 2,
      tty: "s1",
      args: "vite build --outDir dist-mcp",
    };
    const rows = [sh, devin, acp, other, build] as never;
    expect(cliJobs(1, rows, [], "devin")?.map((r) => r.pid)).toEqual([4, 5]);
  });

  const shell = { pid: 1, ppid: 0, pgid: 1, tpgid: 2, tty: "s1", args: "/bin/zsh -ic codex" };
  const codex = { pid: 2, ppid: 1, pgid: 2, tpgid: 2, tty: "s1", args: "codex" };
  it("ignores Codex's node_repl and a childless zsh fork left on the tty", () => {
    const repl = { pid: 3, ppid: 2, pgid: 3, tpgid: 2, tty: "s1", args: "/x/node_repl" };
    const fork = { pid: 4, ppid: 1, pgid: 9, tpgid: 2, tty: "s1", args: "/bin/zsh -ic codex" };
    const job = { pid: 5, ppid: 1, pgid: 5, tpgid: 2, tty: "s1", args: "tail -f log" };
    const rows = [shell, codex, repl, fork, job] as never;
    expect(cliJobs(1, rows, [], "codex")?.map((r) => r.pid)).toEqual([5]);
    expect(cliJobs(1, rows, [], "claude-code")?.map((r) => r.pid)).toEqual([3, 5]);
  });
});
