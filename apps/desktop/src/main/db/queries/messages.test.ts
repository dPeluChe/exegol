import Database from "libsql";
import { describe, expect, it } from "vitest";
import { runMigrations } from "../migrations";
import { listMessages, markMessageRead, sendMessage, setMessageDeliveryState } from "./messages";

function setupDb() {
  const db = new Database(":memory:");
  runMigrations(db);
  db.prepare("INSERT INTO projects (id, name, path) VALUES ('p1', 'Proj', '/tmp/p1')").run();
  for (const id of ["a", "b", "c"]) {
    db.prepare(
      "INSERT INTO agents (id, project_id, cli_type, status, task_description) VALUES (?, 'p1', 'claude-code', 'running', '')",
    ).run(id);
  }
  return db;
}

describe("listMessages for an agent's thread", () => {
  it("lists what it sent and received, each with its delivery state", () => {
    const db = setupDb();
    const out = sendMessage(db, { fromAgentId: "a", toAgentId: "b", type: "text", content: "hi" });
    sendMessage(db, { fromAgentId: "b", toAgentId: "a", type: "result", content: "done" });
    sendMessage(db, { fromAgentId: "b", toAgentId: "c", type: "text", content: "not a's" });
    setMessageDeliveryState(db, out.id, "consumed");

    const thread = listMessages(db, { agentId: "a" });
    expect(thread.map((m) => m.content).sort()).toEqual(["done", "hi"]);
    expect(thread.find((m) => m.id === out.id)?.deliveryState).toBe("consumed");
  });

  it("unreadOnly keeps what the receiver has not pulled yet", () => {
    const db = setupDb();
    const m1 = sendMessage(db, { fromAgentId: "a", toAgentId: "b", type: "text", content: "1" });
    sendMessage(db, { fromAgentId: "a", toAgentId: "b", type: "text", content: "2" });
    markMessageRead(db, m1.id);
    expect(listMessages(db, { agentId: "b", unreadOnly: true }).map((m) => m.content)).toEqual([
      "2",
    ]);
  });
});

describe("in_reply_to", () => {
  it("stores the id a reply answers and keeps NULL otherwise", () => {
    const db = setupDb();
    const first = sendMessage(db, { fromAgentId: "a", toAgentId: "b", type: "text", content: "q" });
    const reply = sendMessage(db, {
      fromAgentId: "b",
      toAgentId: "a",
      type: "text",
      content: "r",
      inReplyTo: first.id,
    });
    expect(first.inReplyTo).toBeNull();
    expect(reply.inReplyTo).toBe(first.id);
    const row = db.prepare("SELECT in_reply_to FROM messages WHERE id = ?").get(reply.id);
    expect(row).toMatchObject({ in_reply_to: first.id });
  });

  it("the migration adds the column to a database that already has rows", () => {
    const db = new Database(":memory:");
    runMigrations(db);
    db.prepare("INSERT INTO messages (id, type, content) VALUES ('old', 'text', 'x')").run();
    db.exec("ALTER TABLE messages DROP COLUMN in_reply_to");
    db.prepare("DELETE FROM _migrations WHERE id = 'w3_054_messages_in_reply_to'").run();
    runMigrations(db);
    expect(db.prepare("SELECT in_reply_to FROM messages WHERE id = 'old'").get()).toMatchObject({
      in_reply_to: null,
    });
  });
});
