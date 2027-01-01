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
    // a's token from b's process tree: neither of them, on every call, and said once
    const siblingConn = conn([202]);
    for (let call = 0; call < 2; call++) {
      expect(resolveContext(db, tokenA, undefined, siblingConn)).toMatchObject({
        ok: false,
        code: -32003,
      });
    }

    const lines = info.mock.calls
      .map((c) => String(c[0]))
      .filter((l) => l.includes(" calls with "));
    expect(lines).toEqual([
      "[ExegolMcp] own-a (devin) calls with its own token",
      "[ExegolMcp] own-b (agy) calls with another session's token (its CLI did not pass its own): refused",
    ]);
  });

  it("keeps the token's session when the tree holds another one too", () => {
    const db = setupDb();
    const tokenB = registerAgentMcpToken("own-b", "p1");
    const nested = resolveContext(db, tokenB, undefined, conn([101, 202]));
    expect(nested.ok && nested.context.agentId).toBe("own-b");
  });
});
