import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const swap = vi.hoisted(() => ({ fails: false }));
vi.mock("../lib/rename-retry", async (original) => {
  const actual = await original<typeof import("../lib/rename-retry")>();
  return {
    ...actual,
    renameSyncWithRetry: (from: string, to: string) => {
      if (swap.fails) throw new Error("died before the swap");
      actual.renameSyncWithRetry(from, to);
    },
  };
});

const { removeAgentMcpConfig } = await import("./exegol-mcp-config");

const dir = mkdtempSync(join(tmpdir(), "exegol-mcp-write-"));
const file = join(dir, ".mcp.json");
const before = JSON.stringify({ mcpServers: { mine: { command: "x" }, exegol: { command: "y" } } });
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("writes to a project's MCP config", () => {
  beforeEach(() => writeFileSync(file, before));

  it("leave the person's file whole when they stop before the swap", () => {
    swap.fails = true;
    removeAgentMcpConfig(dir);
    swap.fails = false;
    expect(readFileSync(file, "utf-8")).toBe(before);
    expect(readdirSync(dir)).toEqual([".mcp.json"]);
  });

  it("take out Exegol's entry and keep the others", () => {
    removeAgentMcpConfig(dir);
    expect(JSON.parse(readFileSync(file, "utf-8"))).toEqual({
      mcpServers: { mine: { command: "x" } },
    });
  });
});
