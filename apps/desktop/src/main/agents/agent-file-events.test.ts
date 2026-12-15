import Database from "libsql";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scrapedStepMayRun } from "./agent-session-callbacks";
import { dispatchAgentFileEvent } from "./agent-signals";
import { hookCwdOf } from "./hook-cwd";
import { forgetOscState, oscDeliveredAgents, oscTurnStartAgents } from "./osc-delivery";
import { detachOutputPipeline } from "./output-pipeline";
import type { SessionMaps } from "./session-maps";

function setupDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(`CREATE TABLE agents (
    id TEXT PRIMARY KEY,
    cli_type TEXT,
    project_id TEXT,
    task_description TEXT,
    status TEXT,
    current_step TEXT,
    claude_session_id TEXT,
    muted INTEGER NOT NULL DEFAULT 0,
    suspended_at INTEGER,
    launched_in_shell INTEGER
  )`);
  return db;
}

function insertAgent(db: Database.Database, id: string, cliType: string, status: string): void {
  db.prepare(
    "INSERT INTO agents (id, cli_type, project_id, task_description, status) VALUES (?, ?, ?, ?, ?)",
  ).run(id, cliType, "proj1", "task", status);
}

function emptyMaps(): SessionMaps {
  return {
    outputProcessors: new Map(),
    titleTrackers: new Map(),
    scrollbackBuffers: new Map(),
    scrollbackSizes: new Map(),
    completionCallbacks: new Map(),
    initialSnapshots: new Map(),
    dataCallbacks: new Map(),
    sessionIdsCaptured: new Set(),
    stopRequested: new Set(),
    contexts: new Map(),
  };
}

function status(db: Database.Database, id: string): string {
  const row = db.prepare("SELECT status FROM agents WHERE id = ?").get(id) as { status: string };
  return row.status;
}

describe("dispatchAgentFileEvent", () => {
  let db: Database.Database;

  beforeEach(() => {
    db = setupDb();
  });
  afterEach(() => {
    for (const id of ["o1", "o2", "o3"]) forgetOscState(id);
  });

  it("records the folder a hook reports, even for an event with no signal", () => {
    insertAgent(db, "cwd1", "claude-code", "running");
    dispatchAgentFileEvent(db, emptyMaps(), { type: "noop", agentId: "cwd1", cwd: "/p/nexus" });
    expect(hookCwdOf("cwd1")).toBe("/p/nexus");
  });

  it("maps tool_use to working → running status", () => {
    insertAgent(db, "a1", "claude-code", "spawning");
    dispatchAgentFileEvent(db, emptyMaps(), { type: "tool_use", agentId: "a1" });
    expect(status(db, "a1")).toBe("running");
  });

  it("maps stop to finished → waiting_input status", () => {
    insertAgent(db, "a2", "claude-code", "running");
    dispatchAgentFileEvent(db, emptyMaps(), { type: "stop", agentId: "a2" });
    expect(status(db, "a2")).toBe("waiting_input");
  });

  it("starts a turn from the prompt file when an older hooks file sends no OSC turn start", () => {
    insertAgent(db, "o1", "claude-code", "waiting_input");
    oscDeliveredAgents.add("o1");
    dispatchAgentFileEvent(db, emptyMaps(), { type: "prompt_submit", agentId: "o1" });
    expect(status(db, "o1")).toBe("running");
    // Stop has an OSC twin: its file copy stays ignored
    dispatchAgentFileEvent(db, emptyMaps(), { type: "stop", agentId: "o1" });
    expect(status(db, "o1")).toBe("running");
  });

  it("keeps a late Stop filtered after a CLI typed in a shell exits back to its prompt", () => {
    insertAgent(db, "o3", "claude-code", "idle");
    oscDeliveredAgents.add("o3");
    // Shell promotion detaches the CLI's pipeline while the shell lives on
    detachOutputPipeline(emptyMaps(), "o3");
    dispatchAgentFileEvent(db, emptyMaps(), { type: "stop", agentId: "o3" });
    expect(status(db, "o3")).toBe("idle");
  });

  it("ignores any late hook event once a CLI typed in a shell is back at the shell's prompt", () => {
    insertAgent(db, "o4", "claude-code", "idle");
    db.prepare("UPDATE agents SET launched_in_shell = 1 WHERE id = 'o4'").run();
    // An older hooks file, file events only: its turn start would otherwise still count
    dispatchAgentFileEvent(db, emptyMaps(), { type: "prompt_submit", agentId: "o4" });
    expect(status(db, "o4")).toBe("idle");
  });

  it("ignores a late file turn start once OSC carries the turn start in order with Stop", () => {
    insertAgent(db, "o2", "claude-code", "waiting_input");
    oscDeliveredAgents.add("o2");
    oscTurnStartAgents.add("o2");
    // A short reply: its OSC Stop already closed the turn before the file got read
    dispatchAgentFileEvent(db, emptyMaps(), { type: "prompt_submit", agentId: "o2" });
    expect(status(db, "o2")).toBe("waiting_input");
  });

  it("lets a scraped step start a turn only where no hook speaks for the session", () => {
    insertAgent(db, "h1", "claude-code", "running");
    insertAgent(db, "p1", "aider", "waiting_input");
    dispatchAgentFileEvent(db, emptyMaps(), { type: "stop", agentId: "h1" });
    expect(scrapedStepMayRun(db, "h1")).toBe(false);
    expect(scrapedStepMayRun(db, "p1")).toBe(true);
    dispatchAgentFileEvent(db, emptyMaps(), { type: "tool_use", agentId: "h1" });
    expect(scrapedStepMayRun(db, "h1")).toBe(true);
  });

  it("maps permission_needed to attention → waiting_input status", () => {
    insertAgent(db, "a3", "claude-code", "running");
    dispatchAgentFileEvent(db, emptyMaps(), { type: "permission_needed", agentId: "a3" });
    expect(status(db, "a3")).toBe("waiting_input");
  });

  // Spawn and resume write running; an interrupted turn sends no stop
  it("maps session_ready to idle → waiting_input status", () => {
    insertAgent(db, "a10", "claude-code", "running");
    dispatchAgentFileEvent(db, emptyMaps(), { type: "session_ready", agentId: "a10" });
    expect(status(db, "a10")).toBe("waiting_input");
  });

  it("never resurrects a terminal agent", () => {
    insertAgent(db, "a4", "claude-code", "completed");
    dispatchAgentFileEvent(db, emptyMaps(), { type: "tool_use", agentId: "a4" });
    expect(status(db, "a4")).toBe("completed");
  });

  it("skips shells", () => {
    insertAgent(db, "a5", "shell", "running");
    dispatchAgentFileEvent(db, emptyMaps(), { type: "stop", agentId: "a5" });
    expect(status(db, "a5")).toBe("running");
  });

  it("ignores unknown event types and unknown agents", () => {
    insertAgent(db, "a6", "claude-code", "running");
    dispatchAgentFileEvent(db, emptyMaps(), { type: "bogus" as never, agentId: "a6" });
    expect(status(db, "a6")).toBe("running");
    expect(() =>
      dispatchAgentFileEvent(db, emptyMaps(), { type: "stop", agentId: "ghost" }),
    ).not.toThrow();
  });

  it("stores the hook's Claude session id so a crashed session can resume", () => {
    const sid = () =>
      (
        db.prepare("SELECT claude_session_id FROM agents WHERE id = ?").get("a7") as {
          claude_session_id: string | null;
        }
      ).claude_session_id;
    insertAgent(db, "a7", "claude-code", "running");
    const first = "abc12345-6789-4def-8123-456789abcdef";
    dispatchAgentFileEvent(db, emptyMaps(), { type: "tool_use", agentId: "a7", sessionId: first });
    expect(sid()).toBe(first);
    // /clear starts a new session: the latest id wins
    const second = "fff12345-6789-4def-8123-456789abcdef";
    dispatchAgentFileEvent(db, emptyMaps(), { type: "stop", agentId: "a7", sessionId: second });
    expect(sid()).toBe(second);
    // Anything that is not an id shape is ignored
    dispatchAgentFileEvent(db, emptyMaps(), { type: "stop", agentId: "a7", sessionId: "x'; --" });
    expect(sid()).toBe(second);
  });

  it("a muted session still changes status but raises no attention", () => {
    insertAgent(db, "a9", "claude-code", "running");
    db.prepare("UPDATE agents SET muted = 1 WHERE id = ?").run("a9");
    dispatchAgentFileEvent(db, emptyMaps(), { type: "permission_needed", agentId: "a9" });
    expect(status(db, "a9")).toBe("waiting_input");
  });

  it("does not store a session id for other CLIs", () => {
    insertAgent(db, "a8", "codex", "running");
    dispatchAgentFileEvent(db, emptyMaps(), {
      type: "tool_use",
      agentId: "a8",
      sessionId: "abc12345-6789-4def-8123-456789abcdef",
    });
    const row = db.prepare("SELECT claude_session_id FROM agents WHERE id = ?").get("a8") as {
      claude_session_id: string | null;
    };
    expect(row.claude_session_id).toBeNull();
  });
});
