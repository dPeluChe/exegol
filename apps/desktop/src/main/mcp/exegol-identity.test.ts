import Database from "libsql";
import { afterEach, describe, expect, it, vi } from "vitest";
import { logger } from "../lib/logger";
import { resolveContext } from "./exegol-identity";
import { clearTokens, type McpConnectionState, registerAgentMcpToken } from "./exegol-tokens";

function setupDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(`CREATE TABLE agents (
    id TEXT PRIMARY KEY, project_id TEXT, cli_type TEXT, status TEXT, access_mode TEXT, pid INTEGER
  )`);
  const add = db.prepare(
    "INSERT INTO agents (id, project_id, cli_type, status, access_mode, pid) VALUES (?, 'p1', ?, 'running', 'write', ?)",
  );
  add.run("own-a", "devin", 101);
  add.run("own-b", "agy", 202);
  add.run("own-c", "gemini", 303);
  return db;
}

const conn = (ancestors: number[]): McpConnectionState => ({ id: 1, ancestors });

describe("resolveContext token use", () => {
  afterEach(() => {
    clearTokens();
    vi.restoreAllMocks();
  });

  it("says, for a connection its process tree names, whether it called with its own token", () => {
    const db = setupDb();
    const info = vi.spyOn(logger, "info").mockImplementation(() => {});
    const tokenA = registerAgentMcpToken("own-a", "p1");
    registerAgentMcpToken("own-b", "p1");

    // A lone binding with no process tree is the only answer, not proof the CLI forwarded it
    const tokenC = registerAgentMcpToken("own-c", "p1");
    const lone = resolveContext(db, tokenC, undefined, conn([]));
    expect(lone.ok && lone.context.agentId).toBe("own-c");
    const own = resolveContext(db, tokenA, undefined, conn([101]));
    expect(own.ok && own.context.agentId).toBe("own-a");
    // The shared config held a's token, but b's process tree made the call
    const siblingConn = conn([202]);
    const sibling = resolveContext(db, tokenA, undefined, siblingConn);
    expect(sibling.ok && sibling.context.agentId).toBe("own-b");
    // Its pin does not hold (b is no binding of a's token): the next call resolves again, unlogged
    resolveContext(db, tokenA, undefined, siblingConn);

    const lines = info.mock.calls
      .map((c) => String(c[0]))
      .filter((l) => l.includes(" calls with "));
    expect(lines).toEqual([
      "[ExegolMcp] own-a (devin) calls with its own token",
      "[ExegolMcp] own-b (agy) calls with another session's token (shared config, identity from its process tree)",
    ]);
  });
});
