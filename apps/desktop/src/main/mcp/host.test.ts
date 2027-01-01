import { afterEach, describe, expect, it, vi } from "vitest";
import { logger } from "../lib/logger";
import { McpHost } from "./host";

/** A stdio MCP server: one JSON message per line, and no tools until `initialized` arrives */
const SERVER = `
let ready = false;
const answer = (id, body) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, ...body }) + "\\n");
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === "notifications/initialized") ready = true;
  else if (method === "initialize") { process.stdout.write("not json\\n"); answer(id, { result: {} }); }
  else if (!ready) answer(id, { error: { code: -32002, message: "not initialized" } });
  else if (method === "tools/list") answer(id, { result: { tools: [{ name: "echo", description: "says it back" }] } });
  else answer(id, { result: { said: params.arguments.text } });
});`;

const config = (script: string) => ({
  id: "s1",
  name: "test server",
  transport: "stdio" as const,
  command: process.execPath,
  args: ["-e", script],
  enabled: true,
});

describe("McpHost over stdio", () => {
  const host = new McpHost();
  afterEach(() => host.disconnectAll());

  it("shakes hands, lists the tools and calls one", async () => {
    const state = await host.connect(config(SERVER));
    expect(state).toMatchObject({ status: "connected", tools: [{ serverId: "s1", name: "echo" }] });
    expect(host.buildToolContext()).toContain("**echo** (s1): says it back");
    const text = "José\nsecond line";
    expect(await host.callTool("s1", "echo", { text })).toEqual({ said: text });
  });

  it("reports a server that dies in the handshake, and refuses calls to it", async () => {
    const state = await host.connect(config("process.exit(3)"));
    expect(state.status).toBe("error");
    await expect(host.callTool("s1", "echo", {})).rejects.toThrow("is error");
  });

  it("counts the attempts to reconnect to a server that keeps dying", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const info = vi.spyOn(logger, "info");
    const attempts = () => info.mock.calls.filter(([m]) => String(m).includes("Reconnecting"));
    try {
      await host.connect(config("process.exit(3)"));
      await vi.waitFor(() => expect(attempts()).toHaveLength(1));
      await vi.advanceTimersByTimeAsync(2_000);
      await vi.waitFor(() => expect(attempts()).toHaveLength(2));
      expect(attempts()[1]?.[0]).toContain("attempt 2/5");
    } finally {
      vi.useRealTimers();
      info.mockRestore();
    }
  });
});
