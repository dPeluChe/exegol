import { describe, expect, it } from "vitest";
import { parseAgentCli } from "../mcp/agent-cli";
import { replyCommand } from "./message-banner";

describe("replyCommand", () => {
  it("parses back to a reply on stdin, ids that start with a dash included", () => {
    const [cli, ...argv] = (replyCommand("-msg1", "--agentA") ?? "").split(" ");
    expect(cli).toBe("exegol-agent");
    expect(parseAgentCli(argv)).toEqual({
      kind: "call",
      tool: "agent_send",
      args: { in_reply_to: "-msg1", target: "--agentA" },
      stdin: "message",
    });
  });

  it("leaves out an id a shell would not read as one word", () => {
    expect(replyCommand("msg 1", "agentA")).toBeNull();
    expect(replyCommand("msg1", "a'b")).toBeNull();
  });
});
