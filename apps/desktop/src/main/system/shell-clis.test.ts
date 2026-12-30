import { describe, expect, it } from "vitest";
import {
  foregroundCommands,
  launchFlagsFromArgs,
  matchShellClis,
  programTokens,
} from "./shell-clis";

describe("programTokens", () => {
  it("reads a Windows command line: a quoted path is one token, extensions dropped", () => {
    const args =
      '"C:\\Program Files\\nodejs\\node.exe" C:\\Users\\me\\npm\\codex\\bin\\codex.js --yolo';
    expect(programTokens(args)).toEqual(["codex", "--yolo"]);
    expect(programTokens('"C:\\Tools\\claude.exe" --resume x')).toEqual([
      "claude",
      "--resume",
      "x",
    ]);
  });

  it("skips a runtime's own flags; inline code or no script names the runtime", () => {
    expect(programTokens("node --max-old-space-size=16384 /x/app.js --y")).toEqual(["app", "--y"]);
    expect(programTokens("node --token=abc /x/app.js")[0]).toBe("app");
    expect(programTokens('python3 -c "SECRET=1"')[0]).toBe("python3");
    expect(programTokens("node --inspect")[0]).toBe("node");
  });
});

const commands = new Map([
  ["claude", "claude-code"],
  ["codex", "codex"],
  ["agy", "agy"],
]);

describe("matchShellClis", () => {
  it("finds a CLI typed in a shell, native or run by node", () => {
    const rows = [
      { pid: 100, ppid: 1, args: "/bin/zsh -il" },
      { pid: 101, ppid: 100, args: "claude --resume abc" },
      { pid: 200, ppid: 1, args: "/bin/zsh -il" },
      { pid: 201, ppid: 200, args: "/opt/homebrew/bin/node /opt/homebrew/bin/codex" },
      { pid: 300, ppid: 1, args: "/bin/zsh -il" },
      { pid: 301, ppid: 300, args: "vim notes.md" },
    ];
    expect(
      matchShellClis(
        [
          { id: "a", pid: 100 },
          { id: "b", pid: 200 },
          { id: "c", pid: 300 },
        ],
        rows,
        commands,
      ),
    ).toEqual({ a: "claude-code", b: "codex" });
  });

  it("looks below wrappers (a subshell or npx)", () => {
    const rows = [
      { pid: 10, ppid: 1, args: "zsh" },
      { pid: 11, ppid: 10, args: "bash -c agy" },
      { pid: 12, ppid: 11, args: "/usr/local/bin/agy" },
    ];
    expect(matchShellClis([{ id: "s", pid: 10 }], rows, commands)).toEqual({ s: "agy" });
  });

  it("an update or a version check is no session", () => {
    const rows = [
      { pid: 10, ppid: 1, args: "zsh" },
      { pid: 11, ppid: 10, args: "claude update" },
      { pid: 20, ppid: 1, args: "zsh" },
      { pid: 21, ppid: 20, args: "/opt/homebrew/bin/node /opt/homebrew/bin/codex --version" },
      { pid: 30, ppid: 1, args: "zsh" },
      { pid: 31, ppid: 30, args: "claude --resume x" },
    ];
    const shells = [
      { id: "u", pid: 10 },
      { id: "v", pid: 20 },
      { id: "s", pid: 30 },
    ];
    expect(matchShellClis(shells, rows, commands)).toEqual({ s: "claude-code" });
  });
});

describe("foregroundCommands", () => {
  it("names what a shell runs in the foreground, and null at its prompt", () => {
    const rows = [
      { pid: 10, ppid: 1, pgid: 10, tpgid: 20, args: "/bin/zsh -il" },
      { pid: 20, ppid: 10, pgid: 20, tpgid: 20, args: "/opt/homebrew/bin/node /x/bin/convex dev" },
      { pid: 30, ppid: 1, pgid: 30, tpgid: 30, args: "/bin/zsh -il" },
      { pid: 31, ppid: 30, pgid: 31, tpgid: 30, args: "gitstatusd" },
    ];
    expect(
      foregroundCommands(
        [
          { id: "busy", pid: 10 },
          { id: "prompt", pid: 30 },
          { id: "gone", pid: 99 },
        ],
        rows,
      ),
    ).toEqual({ busy: "convex dev", prompt: null, gone: null });
  });
});

describe("launchFlagsFromArgs", () => {
  it("reads the YOLO flag and a model a CLI was typed with", () => {
    expect(
      launchFlagsFromArgs("claude-code", "claude --dangerously-skip-permissions --model opus"),
    ).toEqual({ yolo: true, model: "opus" });
    expect(launchFlagsFromArgs("opencode", "node /x/opencode -m=anthropic/claude-opus")).toEqual({
      yolo: false,
      model: "anthropic/claude-opus",
    });
  });

  it("a plain launch keeps neither; an id that is not one is ignored", () => {
    expect(launchFlagsFromArgs("claude-code", "claude")).toEqual({ yolo: false, model: null });
    expect(launchFlagsFromArgs("claude-code", "claude --model $(id)")).toEqual({
      yolo: false,
      model: null,
    });
  });
});
