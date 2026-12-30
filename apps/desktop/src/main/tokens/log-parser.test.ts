import { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mayCarryClaudeUsage } from "./claude-log";
import { parseCodexSessionFile } from "./codex-log";
import { scanAllLogs } from "./log-parser";

let home: string;
const now = Math.floor(Date.now() / 1000);
const since = now - 30 * 86400;
const iso = (s: number) => new Date(s * 1000).toISOString();

function claudeLine(input: number, output: number, ts = now - 60): string {
  return JSON.stringify({
    timestamp: iso(ts),
    model: "claude-sonnet-4-6",
    usage: { input_tokens: input, output_tokens: output },
  });
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "exegol-tokens-"));
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

describe("scanAllLogs", () => {
  it("reads only what an import has not read yet, and a rewritten file whole", async () => {
    const dir = join(home, ".claude", "projects", "p1");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "s.jsonl");
    writeFileSync(file, `${claudeLine(10, 5)}\n{"type":"user","message":"hi"}\n`);

    const first = await scanAllLogs(since, home);
    first.commit();
    expect(first.entries.map((e) => e.inputTokens)).toEqual([10]);
    expect(first.parsedFiles).toBe(1);

    const second = await scanAllLogs(since, home);
    second.commit();
    expect(second.entries).toEqual([]);
    expect(second.parsedFiles).toBe(0);

    appendFileSync(file, `${claudeLine(30, 9)}\n`);
    const appended = await scanAllLogs(since, home);
    appended.commit();
    expect(appended.entries.map((e) => [e.inputTokens, e.key])).toEqual([[30, "claude:s.jsonl:3"]]);

    // Same inode and a larger size, but the bytes already read changed: start over
    writeFileSync(file, `${claudeLine(10, 5)}\n${claudeLine(20, 7)}\n${claudeLine(40, 1)}\n`);
    const third = await scanAllLogs(since, home);
    expect(third.entries.map((e) => e.inputTokens)).toEqual([10, 20, 40]);
    expect(third.parsedFiles).toBe(1);
  });

  it("reads a truncated file from the start, and again when a scan was not committed", async () => {
    const dir = join(home, ".claude", "projects", "p1");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "s.jsonl");
    writeFileSync(file, `${claudeLine(10, 5)}\n${claudeLine(20, 7)}\n`);
    (await scanAllLogs(since, home)).commit();
    writeFileSync(file, `${claudeLine(50, 5)}\n`);
    expect((await scanAllLogs(since, home)).entries.map((e) => e.inputTokens)).toEqual([50]);
    expect((await scanAllLogs(since, home)).entries.map((e) => e.inputTokens)).toEqual([50]);
  });

  it("a same-size rewrite with a new mtime reads the file whole", async () => {
    const dir = join(home, ".claude", "projects", "p1");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "s.jsonl");
    const pad = `{"type":"user","message":"${"x".repeat(80)}"}`;
    writeFileSync(file, `${claudeLine(10, 5)}\n${pad}\n${claudeLine(20, 7)}\n${pad}\n`);
    utimesSync(file, now - 100, now - 100);
    (await scanAllLogs(since, home)).commit();
    // Same length, middle entry edited: both 64-byte prints still match
    writeFileSync(file, `${claudeLine(10, 5)}\n${pad}\n${claudeLine(30, 7)}\n${pad}\n`);
    expect((await scanAllLogs(since, home)).entries.map((e) => e.inputTokens)).toEqual([10, 30]);
  });

  it("an unterminated last line is read again once its newline lands", async () => {
    const dir = join(home, ".claude", "projects", "p1");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "s.jsonl");
    const line = claudeLine(20, 7);
    writeFileSync(file, `${claudeLine(10, 5)}\n${line.slice(0, 30)}`);
    const first = await scanAllLogs(since, home);
    first.commit();
    expect(first.entries.map((e) => e.inputTokens)).toEqual([10]);
    appendFileSync(file, `${line.slice(30)}\n`);
    expect((await scanAllLogs(since, home)).entries.map((e) => e.inputTokens)).toEqual([20]);
  });

  it("a message whose content blocks straddle two reads counts once", async () => {
    const dir = join(home, ".claude", "projects", "p1");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "s.jsonl");
    const block = (type: string) =>
      JSON.stringify({
        timestamp: iso(now - 60),
        requestId: "r1",
        message: {
          id: "m1",
          model: "claude-sonnet-4-6",
          content: [{ type }],
          usage: { input_tokens: 3 },
        },
      });
    writeFileSync(file, `${block("text")}\n`);
    (await scanAllLogs(since, home)).commit();
    appendFileSync(file, `${block("tool_use")}\n`);
    expect((await scanAllLogs(since, home)).entries).toEqual([]);
  });

  it("skips files last modified before the window", async () => {
    const dir = join(home, ".claude", "projects", "p1");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "old.jsonl");
    writeFileSync(file, `${claudeLine(10, 5, since - 100)}\n`);
    utimesSync(file, since - 100, since - 100);
    expect(await scanAllLogs(since, home)).toMatchObject({ entries: [], parsedFiles: 0 });
  });

  it("reads a session's subagents, which Claude writes in a folder of their own", async () => {
    const dir = join(home, ".claude", "projects", "p1");
    mkdirSync(join(dir, "s", "subagents"), { recursive: true });
    writeFileSync(join(dir, "s.jsonl"), `${claudeLine(10, 5)}\n`);
    writeFileSync(join(dir, "s", "subagents", "agent-a.jsonl"), `${claudeLine(20, 7)}\n`);
    const { entries } = await scanAllLogs(since, home);
    expect(entries.map((e) => e.inputTokens)).toEqual([10, 20]);
  });

  it("with modifiedSince reads only the files written since then", async () => {
    const dir = join(home, ".claude", "projects", "p1");
    mkdirSync(dir, { recursive: true });
    const old = join(dir, "old.jsonl");
    writeFileSync(old, `${claudeLine(10, 5, now - 7200)}\n`);
    utimesSync(old, now - 7200, now - 7200);
    writeFileSync(join(dir, "new.jsonl"), `${claudeLine(20, 7)}\n`);
    const { entries } = await scanAllLogs(since, home, undefined, now - 3600);
    expect(entries.map((e) => e.inputTokens)).toEqual([20]);
  });

  it("flags a model with no price as unpriced at cost 0, not at the Sonnet default", async () => {
    const dir = join(home, ".claude", "projects", "p1");
    mkdirSync(dir, { recursive: true });
    const line = JSON.stringify({
      timestamp: iso(now - 60),
      model: "mystery-model",
      usage: { input_tokens: 1000, output_tokens: 10 },
    });
    writeFileSync(join(dir, "s.jsonl"), `${line}\n${claudeLine(1000, 10)}\n`);
    const { entries } = await scanAllLogs(since, home);
    expect(entries.map((e) => [e.model, e.costSource, e.estimatedCostUsd > 0])).toEqual([
      ["mystery-model", "unpriced", false],
      ["claude-sonnet-4-6", "priced", true],
    ]);
  });
});

describe("parseCodexSessionFile", () => {
  it("keeps only the final cumulative token_count, with the session_meta model", async () => {
    const dir = join(home, ".codex", "sessions", "2026", "10", "04");
    mkdirSync(dir, { recursive: true });
    const id = "019a1b2c-0000-7000-8000-000000000001";
    const file = join(dir, `rollout-2026-10-04T10-00-00-${id}.jsonl`);
    const count = (input: number, output: number) =>
      JSON.stringify({
        timestamp: iso(now - 30),
        payload: {
          type: "token_count",
          info: {
            total_token_usage: {
              input_tokens: input,
              cached_input_tokens: input - 50,
              output_tokens: output,
            },
          },
        },
      });
    writeFileSync(
      file,
      [
        JSON.stringify({
          type: "session_meta",
          payload: {
            model: "gpt-5",
            model_provider: "openai",
            timestamp: iso(now - 120),
            cwd: "/repo",
          },
        }),
        count(100, 10),
        count(250, 40),
      ].join("\n"),
    );
    const { entries } = await parseCodexSessionFile(file, since);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      sessionId: id,
      model: "gpt-5",
      inputTokens: 50,
      cacheReadTokens: 200,
      cacheWriteTokens: 0,
      outputTokens: 40,
      cwd: "/repo",
      costSource: "priced",
    });
    // Cached input is still billed as input: gpt-5 $2.5/$10
    expect(entries[0]?.estimatedCostUsd).toBeCloseTo(250 * 2.5e-6 + 40 * 10e-6);
  });
});

describe("incremental reads", () => {
  it("Codex: a grown rollout keeps the session_meta read before and reports the new total", async () => {
    const dir = join(home, ".codex", "sessions", ...iso(now).slice(0, 10).split("-"));
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "rollout-2.jsonl");
    const count = (input: number) =>
      JSON.stringify({
        timestamp: iso(now - 30),
        payload: { type: "token_count", info: { total_token_usage: { input_tokens: input } } },
      });
    const meta = JSON.stringify({
      type: "session_meta",
      payload: { model: "gpt-5", timestamp: iso(now - 120), cwd: "/repo" },
    });
    writeFileSync(file, `${meta}\n${count(100)}\n`);
    (await scanAllLogs(since, home)).commit();
    appendFileSync(file, `${count(400)}\n`);
    const { entries } = await scanAllLogs(since, home);
    expect(entries.map((e) => [e.key, e.model, e.cwd, e.inputTokens])).toEqual([
      ["codex:rollout-2.jsonl", "gpt-5", "/repo", 400],
    ]);
  });

  it("Aider: appended cost lines keep the keys a whole-file read gives", async () => {
    const file = join(home, ".aider.chat.history.md");
    const head = "# héllo\r\n> Tokens: 1k sent, 2k received. Cost: $0.01\r\n";
    const more = "> Tokens: 3k sent, 4k received. Cost: $0.02\n";
    writeFileSync(file, head);
    (await scanAllLogs(since, home)).commit();
    appendFileSync(file, more);
    const { entries } = await scanAllLogs(since, home);
    const whole = head + more;
    expect(entries.map((e) => [e.key, e.inputTokens, e.outputTokens])).toEqual([
      [`aider:history:${whole.lastIndexOf("Tokens")}`, 3000, 4000],
    ]);
  });
});

describe("mayCarryClaudeUsage", () => {
  it("lets through every line the extractor could match, and nothing else", () => {
    expect(mayCarryClaudeUsage(claudeLine(1, 1))).toBe(true);
    expect(mayCarryClaudeUsage('{"costUSD":0.1,"inputTokens":3}')).toBe(true);
    expect(mayCarryClaudeUsage('{"type":"user","message":"hello"}')).toBe(false);
  });
});

describe("Claude transcripts", () => {
  const nested = (
    id: string,
    block: string,
    usage: Record<string, unknown>,
    requestId = "req_1",
    cwd = "/repo",
  ) =>
    JSON.stringify({
      type: "assistant",
      timestamp: iso(now - 60),
      sessionId: "s1",
      requestId,
      cwd,
      message: { id, model: "claude-sonnet-4-6", content: [{ type: block }], usage },
    });

  function write(lines: string[], dir = "-repo", name = "s.jsonl"): void {
    const path = join(home, ".claude", "projects", dir);
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, name), `${lines.join("\n")}\n`);
  }

  it("reads nested message.usage and counts a message once across its content blocks", async () => {
    const usage = {
      input_tokens: 10,
      output_tokens: 100,
      cache_read_input_tokens: 1_000_000,
      cache_creation_input_tokens: 300_000,
      cache_creation: { ephemeral_5m_input_tokens: 100_000, ephemeral_1h_input_tokens: 200_000 },
    };
    write([
      nested("msg_1", "thinking", usage),
      nested("msg_1", "text", usage),
      nested("msg_1", "tool_use", usage),
      nested("msg_2", "text", { input_tokens: 5, output_tokens: 7 }, "req_2"),
    ]);
    const { entries } = await scanAllLogs(since, home);
    expect(entries.map((e) => [e.key, e.inputTokens, e.outputTokens, e.cwd])).toEqual([
      ["claude:msg_1:req_1", 10, 100, "/repo"],
      ["claude:msg_2:req_2", 5, 7, "/repo"],
    ]);
    expect(entries[0]).toMatchObject({ cacheReadTokens: 1_000_000, cacheWriteTokens: 300_000 });
    // Sonnet $3/$15: (10 + 1M x 0.1 + 100k x 1.25 + 200k x 2) at input, 100 at output
    expect(entries[0]?.estimatedCostUsd).toBeCloseTo(
      (10 + 100_000 + 125_000 + 400_000) * 3e-6 + 100 * 15e-6,
    );
  });

  it("still reads the older top-level usage shape", async () => {
    write([claudeLine(10, 5), claudeLine(20, 7)]);
    const { entries } = await scanAllLogs(since, home);
    expect(entries.map((e) => [e.model, e.inputTokens, e.outputTokens])).toEqual([
      ["claude-sonnet-4-6", 10, 5],
      ["claude-sonnet-4-6", 20, 7],
    ]);
    expect(new Set(entries.map((e) => e.key)).size).toBe(2);
  });

  it("with roots keeps sessions in the project, a subfolder or a worktree, and nothing else", async () => {
    const usage = { input_tokens: 1, output_tokens: 1 };
    write([nested("in_repo", "text", usage, "r1", "/repo")], "-repo");
    write([nested("in_sub", "text", usage, "r2", "/repo/sub")], "-repo-sub");
    write([nested("in_wt", "text", usage, "r3", "/wt/a")], "-wt-a");
    write([nested("sibling", "text", usage, "r4", "/repo2")], "-repo2");
    // Same folder name as /repo-x but the transcript says /other: the cwd check drops it
    write([nested("lossy", "text", usage, "r5", "/other")], "-repo-x");
    writeFileSync(
      join(home, ".aider.chat.history.md"),
      "Tokens: 1k sent, 1k received. Cost: $0.01",
    );
    const { entries } = await scanAllLogs(since, home, ["/repo", "/wt/a"]);
    expect(entries.map((e) => e.key).sort()).toEqual([
      "claude:in_repo:r1",
      "claude:in_sub:r2",
      "claude:in_wt:r3",
    ]);
  });
});
