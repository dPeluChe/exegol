import Database from "libsql";
import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: {}, BrowserWindow: {}, dialog: {}, powerSaveBlocker: {} }));

const { agentSessionCounts, quitPrompt } = await import("./work-guard");

describe("agentSessionCounts", () => {
  it("counts sessions waiting at a prompt as open, not working; shells never count", () => {
    const db = new Database(":memory:");
    db.exec("CREATE TABLE agents (id TEXT, status TEXT, cli_type TEXT)");
    const add = db.prepare("INSERT INTO agents VALUES (?, ?, ?)");
    add.run("a", "running", "claude-code");
    add.run("b", "waiting_input", "claude-code"); // the 2026-09-29 auto-logout case
    add.run("c", "crashed", "claude-code");
    add.run("d", "running", "shell");
    expect(agentSessionCounts(db)).toEqual({ working: 1, open: 2 });
  });

  it("an idle machine asks nothing", () => {
    const db = new Database(":memory:");
    db.exec("CREATE TABLE agents (id TEXT, status TEXT, cli_type TEXT)");
    expect(agentSessionCounts(db)).toEqual({ working: 0, open: 0 });
  });
});

describe("when the sessions cannot be counted", () => {
  it("is unknown, not zero, and quitting asks", () => {
    const counts = agentSessionCounts(new Database(":memory:"));
    expect(counts).toBeNull();
    expect(quitPrompt({ working: 0, open: null, unsaved: 0 })?.message).toBe(
      "Exegol could not check for open agent sessions",
    );
  });
});

describe("quitPrompt", () => {
  it("asks when the window could not be read, with no session open", () => {
    expect(quitPrompt({ working: 0, open: 0, unsaved: null })).toEqual({
      message: "Exegol could not check for unsaved files",
      detail: "Any unsaved edits in Files panes are lost.",
    });
  });

  it("asks nothing with no session and no unsaved file", () => {
    expect(quitPrompt({ working: 0, open: 0, unsaved: 0 })).toBeNull();
  });

  it("asks for unsaved files alone", () => {
    expect(quitPrompt({ working: 0, open: 0, unsaved: 2 })).toEqual({
      message: "2 files have unsaved changes",
      detail: "Quitting discards them.",
    });
  });

  it("names unsaved files beside open sessions", () => {
    const p = quitPrompt({ working: 1, open: 3, unsaved: 1 });
    expect(p?.message).toBe("1 agent is still working");
    expect(p?.detail).toMatch(
      /^1 file has unsaved changes: quitting discards them\. Agent sessions/,
    );
  });
});
