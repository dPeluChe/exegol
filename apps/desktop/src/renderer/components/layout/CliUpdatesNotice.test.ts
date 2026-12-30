import { describe, expect, it, vi } from "vitest";

vi.mock("../../hooks/use-cli-updates", () => ({
  updateAndRestart: vi.fn(),
  useCliUpdates: vi.fn(),
}));
vi.mock("../common/SessionChips", () => ({ SessionChips: vi.fn() }));
const { cliUpdateRows, dismissedAfter, noticeOpen, parseLeftOut, pickedRows } = await import(
  "./CliUpdatesNotice"
);

const status = (cliType: string, installed: string, latest: string | null, cmd: string | null) => ({
  cliType,
  installed,
  installedAt: null,
  latest,
  updateAvailable: !!latest && latest !== installed,
  updateCommand: cmd,
  installMethod: null,
  updateNote: null,
});

describe("cliUpdateRows", () => {
  it("lists CLIs with an update to install, or sessions behind an installed one", () => {
    const statuses = new Map([
      ["codex", status("codex", "0.155.1", "0.159.2", "codex update")],
      ["claude-code", status("claude-code", "2.1.290", "2.1.290", "claude update")],
      ["gemini", status("gemini", "0.62.0", "0.62.0", "npm i -g x")],
    ]);
    const agents = [
      { id: "c1", cliType: "codex", status: "running", cliVersion: "0.155.1" },
      { id: "a1", cliType: "claude-code", status: "waiting_input", cliVersion: "2.1.286" },
      { id: "a2", cliType: "claude-code", status: "idle", cliVersion: "2.1.290" },
      { id: "g1", cliType: "gemini", status: "running", cliVersion: "0.62.0" },
    ];
    const rows = cliUpdateRows(statuses, agents);
    expect(rows.map((r) => [r.status.cliType, r.sessions, r.behind])).toEqual([
      ["codex", ["c1"], []],
      ["claude-code", ["a1", "a2"], ["a1"]],
    ]);
  });

  it("an update without a command to run is not offered", () => {
    const rows = cliUpdateRows(new Map([["agy", status("agy", "1.0", "2.0", null)]]), []);
    expect(rows).toEqual([]);
  });

  it("dismissal is per version: restarting sessions one by one does not reopen it", () => {
    const s = status("claude-code", "2.1.290", "2.1.290", "claude update");
    expect(dismissedAfter(null, [{ status: s }])).toBe("claude-code@2.1.290");
  });

  it("stays closed once the other CLIs' sessions restart, and opens for a newer version", () => {
    const codex = { status: status("codex", "0.174.0", "0.175.0", "codex update") };
    const claude = { status: status("claude-code", "2.1.340", "2.1.340", "claude update") };
    const dismissed = dismissedAfter(null, [codex, claude]);
    expect(noticeOpen([codex], dismissed)).toBe(false);
    const newer = { status: status("codex", "0.174.0", "0.176.0", "codex update") };
    expect(noticeOpen([newer], dismissed)).toBe(true);
    expect(noticeOpen([codex], null)).toBe(true);
    expect(noticeOpen([], null)).toBe(false);
  });

  it("closing keeps each CLI's dismissed version, so one that comes back stays closed", () => {
    const a = { status: status("codex", "0.174.0", "0.175.0", "codex update") };
    const b = { status: status("claude-code", "2.1.340", "2.1.341", "claude update") };
    const afterA = dismissedAfter(null, [a]);
    const afterB = dismissedAfter(afterA, [b]);
    expect(noticeOpen([a], afterB)).toBe(false);
    const newerA = { status: status("codex", "0.174.0", "0.176.0", "codex update") };
    expect(dismissedAfter(afterB, [newerA])).toBe("claude-code@2.1.341,codex@0.176.0");
  });
});

describe("picking CLIs", () => {
  const agy = { status: status("agy", "1.5.0", "1.6.0", "agy update") };
  const opencode = { status: status("opencode", "2.6.1", "2.6.3", "opencode update") };

  it("keeps the checked rows; a newer version of an unchecked CLI is checked again", () => {
    expect(pickedRows([agy, opencode], new Set())).toEqual([agy, opencode]);
    expect(pickedRows([agy, opencode], new Set(["agy@1.6.0"]))).toEqual([opencode]);
    const newer = { status: status("agy", "1.5.0", "1.7.0", "agy update") };
    expect(pickedRows([newer], new Set(["agy@1.6.0"]))).toEqual([newer]);
    expect(pickedRows([agy], new Set(["agy@1.6.0"]))).toEqual([]);
  });

  it("a CLI left out stays unchecked when another one reopens the notice", () => {
    const dismissed = dismissedAfter(null, [agy, opencode]);
    expect(noticeOpen([agy, opencode], dismissed)).toBe(false);
    const newer = { status: status("opencode", "2.6.1", "2.6.4", "opencode update") };
    expect(noticeOpen([agy, newer], dismissed)).toBe(true);
    expect(pickedRows([agy, newer], parseLeftOut("agy@1.6.0"))).toEqual([newer]);
    expect(parseLeftOut(null).size).toBe(0);
  });
});
