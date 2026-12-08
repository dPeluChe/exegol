import { describe, expect, it } from "vitest";
import type { ProcRow } from "./process-table";
import {
  homeShort,
  type LiveRow,
  lostPrograms,
  olderBuild,
  processView,
  sessionKind,
  sidecarRoot,
} from "./restart-impact";

const row = (pid: number, ppid: number, args: string, extra: Partial<ProcRow> = {}): ProcRow => ({
  pid,
  ppid,
  pgid: pid,
  tpgid: 10,
  tty: "ttys003",
  args,
  ...extra,
});

const live = (over: Partial<LiveRow> = {}): LiveRow => ({
  id: "a1",
  projectId: "p1",
  projectName: "web",
  projectPath: "/p",
  name: "Orion",
  cliType: "claude-code",
  status: "waiting_input",
  launchedInShell: false,
  pid: 40,
  lastActiveAt: 0,
  ...over,
});

describe("lostPrograms", () => {
  const cli = row(40, 1, "claude", { tty: "ttys005", tpgid: 40 });
  const mcp = row(41, 40, "node /x/exegol-mcp-shim.js", { tty: "ttys005", tpgid: 40 });

  it("an agent's CLI and its children come back; a server it started does not", () => {
    const vite = row(42, 40, "node /app/node_modules/.bin/vite", { tty: "ttys005" });
    expect(lostPrograms(live(), processView([cli, mcp], new Map()))).toEqual([]);
    expect(lostPrograms(live(), processView([cli, mcp, vite], new Map([[42, [5173]]])))).toEqual([
      { name: "vite", count: 1, ports: [5173] },
    ]);
  });

  it("a listening MCP server and what it started stay with the CLI", () => {
    const npx = row(43, 40, "npm exec @acme/mcp", { tty: "ttys005" });
    const server = row(44, 43, "node /x/acme-server.js", { tty: "ttys005" });
    const view = processView([cli, npx, server], new Map([[44, [7777]]]));
    expect(lostPrograms(live(), view, [{ name: "acme", hint: "@acme/mcp" }])).toEqual([]);
    // Only named like one (config unread): listed under a fixed label, never its arguments
    expect(lostPrograms(live(), view)).toEqual([{ name: "npm (MCP)", count: 1, ports: [7777] }]);
    const dev = row(45, 40, "node /x/vite.js", { tty: "ttys005" });
    expect(lostPrograms(live(), processView([cli, dev], new Map([[45, [5173]]])))).toEqual([
      { name: "vite", count: 1, ports: [5173] },
    ]);
  });

  it("a shell at its prompt loses nothing; its foreground command is named, never its args", () => {
    const shell = row(10, 1, "-zsh", { pgid: 10 });
    const s = live({ cliType: "shell", status: "running", pid: 10 });
    expect(lostPrograms(s, processView([shell], new Map()))).toEqual([]);
    const tail = row(20, 10, "tail -f /secret/log", { pgid: 20 });
    expect(lostPrograms(s, processView([{ ...shell, tpgid: 20 }, tail], new Map()))).toEqual([
      { name: "tail", count: 1, ports: [] },
    ]);
  });

  it("a CLI typed in a shell: its group comes back, a job beside it does not", () => {
    const shell = row(10, 1, "-zsh", { pgid: 10, tpgid: 50 });
    const codex = row(50, 10, "codex", { pgid: 50, tpgid: 50 });
    const job = row(60, 10, "npm run dev", { pgid: 60, tpgid: 50 });
    const s = live({ cliType: "codex", status: "running", launchedInShell: true, pid: 10 });
    expect(lostPrograms(s, processView([shell, codex], new Map()))).toEqual([]);
    expect(lostPrograms(s, processView([shell, codex, job], new Map()))).toEqual([
      { name: "npm", count: 1, ports: [] },
    ]);
  });

  it("a session missing from the table loses nothing it can name", () => {
    expect(lostPrograms(live(), processView([], new Map()))).toEqual([]);
  });
});

describe("sessionKind", () => {
  it("a CLI typed in a shell that exited is a shell", () => {
    expect(sessionKind({ cliType: "codex", status: "idle", launchedInShell: true })).toBe("shell");
    expect(sessionKind({ cliType: "codex", status: "running", launchedInShell: true })).toBe(
      "turn",
    );
  });
});

describe("olderBuild", () => {
  const now = 1_000_000_000;
  it("started before the build, with slack for whole seconds; unknown stays unknown", () => {
    expect(olderBuild(3_600, now - 60_000, now)).toBe(true);
    expect(olderBuild(10, now - 11_000, now)).toBe(false);
    expect(olderBuild(10, now - 9_000, now)).toBe(false);
    expect(olderBuild(null, now, now)).toBeNull();
  });
});

describe("sidecarRoot", () => {
  const app = "/Applications/Exegol.app";
  it("this app's root when its command line runs from it", () => {
    expect(sidecarRoot(`${app}/Contents/MacOS/Exegol ${app}/Contents/x/entry.js`, app)).toBe(app);
  });

  it("another bundle, a quoted Windows exe, a Linux binary", () => {
    expect(sidecarRoot("/Volumes/Exegol/Exegol.app/Contents/MacOS/Exegol x.js", app)).toBe(
      "/Volumes/Exegol/Exegol.app",
    );
    expect(sidecarRoot('"C:\\Program Files\\Exegol\\Exegol.exe" x.js', app)).toBe(
      "C:\\Program Files\\Exegol",
    );
    expect(sidecarRoot("/opt/Exegol/exegol /opt/Exegol/x.js", app)).toBe("/opt/Exegol");
    expect(sidecarRoot("", app)).toBeNull();
  });
});

describe("homeShort", () => {
  it("shortens home with ~ only", () => {
    expect(homeShort("/Users/me", "/Users/me")).toBe("~");
    expect(homeShort("/Users/me/Apps/Exegol.app", "/Users/me")).toBe("~/Apps/Exegol.app");
    expect(homeShort("/Applications/Exegol.app", "/Users/me")).toBe("/Applications/Exegol.app");
  });
});
