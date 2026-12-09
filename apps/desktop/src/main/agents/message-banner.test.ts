import { describe, expect, it } from "vitest";
import { parseAgentCli } from "../mcp/agent-cli";
import { replyCommand } from "./message-banner";

const words = (command: string) =>
  [...command.matchAll(/'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? "");

describe("replyCommand", () => {
  it("parses back to a reply on stdin, ids that start with a dash included", () => {
    const [cli, ...argv] = words(replyCommand("-msg1", "--agentA"));
    expect(cli).toBe("exegol-agent");
    expect(parseAgentCli(argv)).toEqual({
      kind: "call",
      tool: "agent_send",
      args: { in_reply_to: "-msg1", target: "--agentA" },
      stdin: "message",
    });
  });
});
