import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const home = vi.hoisted(() => ({ dir: "" }));
vi.mock("node:os", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:os")>()),
  homedir: () => home.dir,
}));

import { lastLocalSession } from "../index";
import {
  claudeCodeHistory,
  claudeProjectDir,
  claudeRenamedTo,
  claudeSessionName,
} from "./claude-code";

// The transcript format is Claude Code's, not ours: a silent change here does
// not throw, it means the repo's history quietly loses a whole provider.
describe("claudeCodeHistory", () => {
  const REPO = "/Users/me/code/repo";

  beforeEach(() => {
    home.dir = mkdtempSync(join(tmpdir(), "exegol-history-"));
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function writeTranscript(name: string, lines: object[]): void {
    const dir = join(home.dir, ".claude", "projects", REPO.replace(/\//g, "-"));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), lines.map((l) => JSON.stringify(l)).join("\n"));
  }

  it("reads the AI title, branch, version and start time out of the head", async () => {
    writeTranscript("sess-1.jsonl", [
      { type: "mode", mode: "normal", sessionId: "sess-1" },
      {
        type: "user",
        cwd: REPO,
        gitBranch: "main",
        version: "2.1.0",
        timestamp: "2026-08-18T10:00:00.000Z",
        message: { content: "arregla el login" },
      },
      { type: "ai-title", aiTitle: "Fixing the login flow", sessionId: "sess-1" },
    ]);

    const [session] = await claudeCodeHistory.list([REPO], 0);
    expect(session).toMatchObject({
      provider: "claude-code",
      sessionId: "sess-1",
      title: "Fixing the login flow",
      branch: "main",
      version: "2.1.0",
      cwd: REPO,
    });
    expect(session?.startedAt).toBe(Math.floor(Date.parse("2026-08-18T10:00:00.000Z") / 1000));
  });

  it("falls back to the first prompt when the session never earned a title", async () => {
    writeTranscript("sess-2.jsonl", [
      { type: "mode", mode: "normal" },
      { type: "user", cwd: REPO, message: { content: [{ type: "text", text: "hola" }] } },
    ]);

    const [session] = await claudeCodeHistory.list([REPO], 0);
    expect(session?.title).toBe("hola");
  });

  it("takes the /rename name from the end of a long transcript (real line shape)", async () => {
    const filler = { type: "assistant", cwd: REPO, text: "x".repeat(2000) };
    writeTranscript("sess-named.jsonl", [
      { type: "user", cwd: REPO, message: { content: [{ type: "text", text: "hola" }] } },
      { type: "ai-title", aiTitle: "Auto title", sessionId: "sess-named" },
      ...Array.from({ length: 60 }, () => filler),
      { type: "custom-title", customTitle: "old name", sessionId: "sess-named" },
      ...Array.from({ length: 5 }, () => filler),
      { type: "custom-title", customTitle: "ligamuyx", sessionId: "sess-named" },
    ]);

    const [session] = await claudeCodeHistory.list([REPO], 0);
    expect(session?.name).toBe("ligamuyx");
    expect(session?.title).toBe("ligamuyx");
    const dir = join(home.dir, ".claude", "projects", REPO.replace(/\//g, "-"));
    expect(await claudeRenamedTo(join(dir, "sess-named.jsonl"))).toBe("ligamuyx");
  });

  it("takes the AI title from the end, where Claude Code writes it in a long transcript", async () => {
    writeTranscript("sess-late.jsonl", [
      { type: "user", cwd: REPO, entrypoint: "cli", message: { content: "salio esta idea" } },
      ...Array.from({ length: 60 }, () => ({ type: "assistant", text: "x".repeat(2000) })),
      { type: "ai-title", aiTitle: "Message relay design", sessionId: "sess-late" },
      { type: "assistant", text: "x".repeat(100_000) },
    ]);
    const [session] = await claudeCodeHistory.list([REPO], 0);
    expect(session).toMatchObject({ title: "Message relay design", headless: false });
  });

  it("marks a run as headless only when nobody ever typed in it", async () => {
    const run = { type: "user", cwd: REPO, entrypoint: "sdk-cli", message: { content: "do it" } };
    writeTranscript("relay.jsonl", [run]);
    expect((await claudeCodeHistory.list([REPO], 0))[0]?.headless).toBe(true);
    expect(await lastLocalSession("claude-code", REPO)).toBeNull();
    // A person's session a script later resumed with `claude -p --resume`
    writeTranscript("relay.jsonl", [{ ...run, entrypoint: "cli" }, run]);
    expect((await claudeCodeHistory.list([REPO], 0))[0]?.headless).toBe(false);
    expect((await lastLocalSession("claude-code", REPO))?.sessionId).toBe("relay");
  });

  it("survives a truncated tail — only a prefix of the file is read", async () => {
    const dir = join(home.dir, ".claude", "projects", REPO.replace(/\//g, "-"));
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "sess-3.jsonl"),
      `${JSON.stringify({ type: "ai-title", aiTitle: "kept" })}\n{"type":"user","cwd":`,
    );

    const [session] = await claudeCodeHistory.list([REPO], 0);
    expect(session?.title).toBe("kept");
  });

  // Found against the real store: `_code_` in a path becomes `--code--` on
  // disk, so slugging only `/` looked in a directory that does not exist and
  // reported zero sessions for a repo that had them.
  it("slugs underscores as well as slashes", async () => {
    const underscored = "/Users/me/_code_/repo";
    const dir = join(home.dir, ".claude", "projects", "-Users-me--code--repo");
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "sess-u.jsonl"),
      JSON.stringify({ type: "user", cwd: underscored, message: { content: "hola" } }),
    );

    const [session] = await claudeCodeHistory.list([underscored], 0);
    expect(session?.sessionId).toBe("sess-u");
  });

  // That encoding is lossy: `_code_` and `-code-` land on the same directory.
  it("rejects a transcript whose recorded cwd is a different repo", async () => {
    writeTranscript("foreign.jsonl", [
      { type: "user", cwd: "/Users/me/code/OTHER", message: { content: "hola" } },
    ]);
    expect(await claudeCodeHistory.list([REPO], 0)).toEqual([]);
  });

  it("returns nothing for a directory the CLI has never seen", async () => {
    expect(await claudeCodeHistory.list(["/some/other/repo"], 0)).toEqual([]);
  });

  it("skips transcripts older than the window without reading them", async () => {
    writeTranscript("old.jsonl", [{ type: "ai-title", aiTitle: "ancient" }]);
    const future = Math.floor(Date.now() / 1000) + 3600;
    expect(await claudeCodeHistory.list([REPO], future)).toEqual([]);
  });

  it("names one known session by /rename, else AI title, never the first prompt", async () => {
    const prompt = { type: "user", cwd: REPO, message: { content: "fix the build" } };
    writeTranscript("renamed.jsonl", [
      prompt,
      { type: "ai-title", aiTitle: "Build fix" },
      { type: "custom-title", customTitle: "X equal Dev" },
    ]);
    writeTranscript("titled.jsonl", [prompt, { type: "ai-title", aiTitle: "Build fix" }]);
    writeTranscript("bare.jsonl", [prompt]);

    expect(await claudeSessionName(REPO, "renamed")).toBe("X equal Dev");
    expect(await claudeSessionName(REPO, "titled")).toBe("Build fix");
    expect(await claudeSessionName(REPO, "bare")).toBeNull();
    expect(await claudeSessionName(REPO, "missing")).toBeNull();
    expect(await claudeSessionName(REPO, "../escape")).toBeNull();
  });
});

describe("claudeProjectDir", () => {
  it("encodes a Windows folder as Claude Code does, and keeps the POSIX form", () => {
    expect(claudeProjectDir("/Users/me/_code_/repo.x")).toBe("-Users-me--code--repo-x");
    expect(claudeProjectDir("/Users/me/.exegol/my app")).toBe("-Users-me--exegol-my-app");
    expect(claudeProjectDir("C:\\Users\\me\\repo")).toBe("C--Users-me-repo");
  });
});
