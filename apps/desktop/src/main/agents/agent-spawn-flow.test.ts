import { execFileSync } from "node:child_process";
import { delimiter } from "node:path";
import type { Agent, AgentCreate } from "@exegol/shared";
import Database from "libsql";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runMigrations } from "../db/migrations";
import { createAgent } from "../db/queries";
import type { LocalSession } from "../history/types";
import { AGENT_BIN_DIR } from "../mcp/agent-cli-install";
import { setupAgentCwd } from "./agent-cwd-setup";
import { beforeAgentPrefix, buildPtyInvocation } from "./agent-spawn-flow";
import type { AgentProviderRegistry } from "./registry";

const mocks = vi.hoisted(() => ({
  hooksPath: "/tmp/exegol-hooks/agent.json" as string | null,
  lifecycle: null as { beforeAgent?: string } | null,
  marker: false,
  writeAgentMcpConfigFor: vi.fn(),
  writePerAgentMcpConfig: vi.fn(() => "/tmp/exegol-mcp/agent.json"),
  ensureExegolMcpServerStarted: vi.fn(),
  buildClaudeCodeHooksFile: vi.fn((_agentId: string) => mocks.hooksPath),
}));

vi.mock("./spawn-env", () => ({
  coreRust: null,
  slugifyBranchName: (s: string) => s,
  buildApiKeyEnv: (_db: unknown, cliType: string) => ({ SAVED_KEY: `for ${cliType}` }),
  buildClaudeCodeHooksFile: mocks.buildClaudeCodeHooksFile,
}));
vi.mock("./shell-path", () => ({
  _getFullPath: () => "/usr/local/bin:/usr/bin",
  loginShell: () => process.env.SHELL || "/bin/zsh",
}));
vi.mock("./spawn-context", () => ({
  buildSpawnContext: () => "",
  buildShellCommand: (
    _registry: unknown,
    agent: { taskDescription: string },
    cliConfig: { command: string; args: string[] },
  ) => [cliConfig.command, ...cliConfig.args, agent.taskDescription].join(" ").trim(),
}));
vi.mock("./worktrees", () => ({
  createManagedWorktree: vi.fn(),
  removeManagedWorktree: vi.fn(),
  getWorktreeName: (b: string) => b,
  prepareNewWorktree: vi.fn(() => ({ copied: Promise.resolve(), done: Promise.resolve() })),
}));
vi.mock("../hooks/project-hooks", () => ({ runSetupHook: vi.fn(async () => {}) }));
vi.mock("../lifecycle/loader", () => ({ loadLifecycleConfig: () => mocks.lifecycle }));
vi.mock("../mcp/exegol-server", () => ({
  ensureExegolMcpServerStarted: mocks.ensureExegolMcpServerStarted,
  registerAgentMcpToken: () => "test-mcp-token",
}));
vi.mock("../mcp/exegol-mcp-config", () => ({
  resolveMcpShimPath: () => "/shim/exegol-mcp-shim.js",
  writeAgentMcpConfigFor: mocks.writeAgentMcpConfigFor,
  writePerAgentMcpConfig: mocks.writePerAgentMcpConfig,
}));
vi.mock("../terminal/shell-wrappers", () => ({
  shellSupportsMarker: () => mocks.marker,
  getShellIntegrationZdotdir: () => "/integration/zdotdir",
  getShellIntegrationBashRcfile: () => "/integration/bashrc",
  getShellIntegrationPwshProfile: () => "C:\\x\\profile.ps1",
  getFishInitCommand: () => "init-fish",
}));

const PROVIDERS: Record<string, { capabilities: Record<string, unknown> }> = {
  "claude-code": {
    capabilities: {
      supportsPromptArg: true,
      resumeFlag: "--continue",
      resumeCommandPattern: "claude --resume ",
    },
  },
  gemini: { capabilities: { supportsPromptArg: false, resumeFlag: "" } },
  opencode: {
    capabilities: {
      supportsPromptArg: false,
      resumeFlag: "--continue",
      resumeCommandPattern: "opencode -s ",
    },
  },
};
const registry = {
  get: (cliType: string) => PROVIDERS[cliType],
} as unknown as AgentProviderRegistry;

const cliConfig = { command: "claude", args: [] as string[], env: { CLI_EXTRA: "1" } };

const session = (sessionId: string): LocalSession => ({
  provider: "test",
  sessionId,
  title: null,
  cwd: "/tmp/cwd",
  branch: null,
  startedAt: null,
  endedAt: null,
  version: null,
  sizeBytes: 0,
});

describe("setupAgentCwd", () => {
  it("falls back to the worktree's repo, not a project root that is no repo", () => {
    const db = new Database(":memory:");
    runMigrations(db);
    db.prepare("INSERT INTO projects (id, name, path) VALUES ('p1', 'P', '/w')").run();
    const config: AgentCreate = {
      projectId: "p1",
      cliType: "claude-code",
      useWorktree: true,
      worktreeRepo: "/w/api",
    };
    const agent = createAgent(db, config);
    const project = { path: "/w", name: "P" };
    expect(setupAgentCwd(db, agent, config, project, new Map(), new Map()).cwd).toBe("/w/api");
  });
});

describe("buildPtyInvocation", () => {
  let db: Database.Database;
  const originalShell = process.env.SHELL;

  function makeAgent(cliType: string, config: Partial<AgentCreate> = {}): [Agent, AgentCreate] {
    const create: AgentCreate = {
      projectId: "p1",
      cliType: cliType as AgentCreate["cliType"],
      taskDescription: "do the task",
      ...config,
    };
    return [createAgent(db, create), create];
  }

  beforeEach(() => {
    db = new Database(":memory:");
    runMigrations(db);
    db.prepare("INSERT INTO projects (id, name, path) VALUES ('p1', 'proj', '/tmp/p1')").run();
    process.env.SHELL = "/bin/zsh";
    mocks.hooksPath = "/tmp/exegol-hooks/agent.json";
    mocks.lifecycle = null;
    mocks.marker = false;
    mocks.writeAgentMcpConfigFor.mockClear();
    mocks.writePerAgentMcpConfig.mockClear();
    mocks.buildClaudeCodeHooksFile.mockClear();
  });

  afterEach(() => {
    process.env.SHELL = originalShell;
  });

  it("bash gets --rcfile before -i (bash 5.3 rejects a long option after -i)", () => {
    process.env.SHELL = "/bin/bash";
    mocks.marker = true;
    const [agent, config] = makeAgent("shell");
    const inv = buildPtyInvocation(db, agent, config, "/tmp/p1", registry, cliConfig, "/tmp/p1");
    expect(inv.args).toEqual(["--rcfile", "/integration/bashrc", "-i"]);
  });

  it("spawns a plain shell as an interactive login shell without agent wiring", () => {
    const [agent, config] = makeAgent("shell");
    const inv = buildPtyInvocation(db, agent, config, "/tmp/p1", registry, cliConfig, "/tmp/p1");

    expect(inv.isPlainShell).toBe(true);
    expect(inv.shell).toBe("/bin/zsh");
    expect(inv.args).toEqual(["-il"]);
    expect(inv.stdinCommand).toBeNull();
    expect(inv.env.EXEGOL_AGENT_ID).toBe(agent.id);
    expect(inv.env.DISABLE_AUTO_UPDATE).toBe("true");
    expect(inv.env.DISABLE_UPDATE_PROMPT).toBe("true");
    expect(inv.env.EXEGOL_MCP_TOKEN).toBeUndefined();
    expect(inv.env.SAVED_KEY).toBeUndefined();
    expect(mocks.writeAgentMcpConfigFor).not.toHaveBeenCalled();
  });

  it("spawns a prompt-arg CLI via -ic with full env wiring", () => {
    const [agent, config] = makeAgent("claude-code", { accessMode: "write" });
    const inv = buildPtyInvocation(db, agent, config, "/tmp/cwd", registry, cliConfig, "/tmp/p1");

    expect(inv.isPlainShell).toBe(false);
    expect(inv.args[0]).toBe("-ic");
    expect(inv.stdinCommand).toBeNull();
    expect(inv.env.DISABLE_AUTO_UPDATE).toBe("true");
    expect(inv.env.SAVED_KEY).toBe("for claude-code");
    expect(inv.env.CLI_EXTRA).toBe("1");
    expect(inv.env.PATH).toBe(`/usr/local/bin:/usr/bin${delimiter}${AGENT_BIN_DIR}`);
    expect(inv.env.EXEGOL_AGENT_ID).toBe(agent.id);
    expect(inv.env.EXEGOL_ACCESS_MODE).toBe("write");
    expect(inv.env.EXEGOL_MCP_TOKEN).toBe("test-mcp-token");
    // claude-code gets a PRIVATE per-agent config (outside the repo) passed
    // via --mcp-config, so siblings in one cwd keep distinct identities.
    expect(mocks.writePerAgentMcpConfig).toHaveBeenCalledWith(
      expect.any(String),
      "/shim/exegol-mcp-shim.js",
      "test-mcp-token",
      "write",
      {},
    );
    expect(mocks.writeAgentMcpConfigFor).not.toHaveBeenCalled();
    expect(inv.args.join(" ")).toContain("--mcp-config /tmp/exegol-mcp/agent.json");
    expect(inv.args.join(" ")).not.toContain("--strict-mcp-config");
  });

  it("a project's chosen servers go into the session's config, and Claude starts strict", () => {
    const [agent, config] = makeAgent("claude-code");
    const spawn = (servers: Record<string, unknown>) =>
      buildPtyInvocation(
        db,
        agent,
        config,
        "/tmp/p1",
        registry,
        cliConfig,
        "/tmp/p1",
        undefined,
        servers,
      ).args.join(" ");

    expect(spawn({ db: { command: "db-server" } })).toContain(
      "--mcp-config /tmp/exegol-mcp/agent.json --strict-mcp-config",
    );
    expect(mocks.writePerAgentMcpConfig).toHaveBeenLastCalledWith(
      expect.any(String),
      "/shim/exegol-mcp-shim.js",
      "test-mcp-token",
      "write",
      { db: { command: "db-server" } },
    );
    expect(spawn({})).toContain("--strict-mcp-config");
  });

  it("defaults EXEGOL_ACCESS_MODE to write and honors an explicit read mode", () => {
    const [agentDefault, configDefault] = makeAgent("claude-code");
    const invDefault = buildPtyInvocation(
      db,
      agentDefault,
      configDefault,
      "/tmp/cwd",
      registry,
      cliConfig,
      "/tmp/p1",
    );
    expect(invDefault.env.EXEGOL_ACCESS_MODE).toBe("write");

    const [agentRead, configRead] = makeAgent("claude-code", { accessMode: "read" });
    const invRead = buildPtyInvocation(
      db,
      agentRead,
      configRead,
      "/tmp/cwd",
      registry,
      cliConfig,
      "/tmp/p1",
    );
    expect(invRead.env.EXEGOL_ACCESS_MODE).toBe("read");
  });

  it("routes interactive CLIs through stdin injection instead of -ic", () => {
    const [agent, config] = makeAgent("gemini");
    const inv = buildPtyInvocation(
      db,
      agent,
      config,
      "/tmp/cwd",
      registry,
      { command: "gemini", args: [], env: {} },
      "/tmp/p1",
    );

    expect(inv.args).toEqual(["-i"]);
    expect(inv.stdinCommand).toContain("gemini");
    // `exec` so the PTY dies with the CLI — otherwise the shell outlives it and
    // Exegol never shows the Ended/Resume card (verify 2026-08-12).
    expect(inv.stdinCommand?.startsWith("exec ")).toBe(true);
  });

  it("appends the claude-code hooks file via --settings", () => {
    const [agent, config] = makeAgent("claude-code");
    const inv = buildPtyInvocation(db, agent, config, "/tmp/cwd", registry, cliConfig, "/tmp/p1");

    // Enforcement only makes sense in a SHARED tree: an agent alone in its own
    // worktree cannot collide with anyone, so it pays no guard spawn per write.
    expect(mocks.buildClaudeCodeHooksFile).toHaveBeenCalledWith(agent.id, { enforceClaims: true });
    expect(inv.args[1]).toContain("--settings /tmp/exegol-hooks/agent.json");
    // Tells the global settings.json hooks to step aside for this session
    expect(inv.env.EXEGOL_HOOKS_FILE).toBe("/tmp/exegol-hooks/agent.json");
  });

  it("skips the claim guard for an agent isolated in its own worktree", () => {
    const [agent, config] = makeAgent("claude-code", { useWorktree: true });
    buildPtyInvocation(db, agent, config, "/tmp/cwd", registry, cliConfig, "/tmp/p1");

    expect(mocks.buildClaudeCodeHooksFile).toHaveBeenCalledWith(agent.id, { enforceClaims: false });
  });

  it("does not double-append --settings when the command already carries one", () => {
    const [agent, config] = makeAgent("claude-code");
    const inv = buildPtyInvocation(
      db,
      agent,
      config,
      "/tmp/cwd",
      registry,
      { command: "claude --settings /already/there.json", args: [], env: {} },
      "/tmp/p1",
    );

    expect(mocks.buildClaudeCodeHooksFile).not.toHaveBeenCalled();
    expect(inv.args[1]?.match(/--settings/g)).toHaveLength(1);
    expect(inv.env.EXEGOL_HOOKS_FILE).toBeUndefined();
  });

  it("skips hooks for non-claude providers", () => {
    const [agent, config] = makeAgent("gemini");
    buildPtyInvocation(
      db,
      agent,
      config,
      "/tmp/cwd",
      registry,
      { command: "gemini", args: [], env: {} },
      "/tmp/p1",
    );
    expect(mocks.buildClaudeCodeHooksFile).not.toHaveBeenCalled();
  });

  it("prefers a stored resume_command when resuming", () => {
    const [agent, config] = makeAgent("claude-code", { resumeSession: true });
    db.prepare("UPDATE agents SET resume_command = 'claude --resume stored-one' WHERE id = ?").run(
      agent.id,
    );
    const inv = buildPtyInvocation(db, agent, config, "/tmp/cwd", registry, cliConfig, "/tmp/p1");
    expect(inv.args[1]).toContain("claude --resume stored-one");
  });

  it("falls back to --resume <claude_session_id> when no resume_command is stored", () => {
    const [agent, config] = makeAgent("claude-code", { resumeSession: true });
    db.prepare("UPDATE agents SET claude_session_id = 'sess-42' WHERE id = ?").run(agent.id);
    const inv = buildPtyInvocation(db, agent, config, "/tmp/cwd", registry, cliConfig, "/tmp/p1");
    expect(inv.args[1]).toContain("claude --resume sess-42");
  });

  it("keeps the configured args (YOLO) on every resume form, once", () => {
    const yolo = { ...cliConfig, args: ["--dangerously-skip-permissions"] };
    const [agent, config] = makeAgent("claude-code", { resumeSession: true });
    db.prepare(
      "UPDATE agents SET resume_command = 'claude --resume abc --dangerously-skip-permissions' WHERE id = ?",
    ).run(agent.id);
    const stored = buildPtyInvocation(db, agent, config, "/tmp/cwd", registry, yolo, "/tmp/p1");
    expect(stored.args[1]).toContain("claude --resume abc --dangerously-skip-permissions");
    expect(stored.args[1]?.match(/dangerously-skip-permissions/g)).toHaveLength(1);

    const [fresh, freshConfig] = makeAgent("claude-code", { resumeSession: true });
    const flag = buildPtyInvocation(db, fresh, freshConfig, "/tmp/cwd", registry, yolo, "/tmp/p1");
    expect(flag.args[1]).toContain("claude --continue --dangerously-skip-permissions");
  });

  it("starts with no prompt when the task already ran, keeping it on the row", () => {
    for (const cli of ["claude-code", "aider", "gemini"]) {
      const spawn = (create: Partial<AgentCreate>) => {
        const [agent, config] = makeAgent(cli, create);
        expect(agent.taskDescription).toBe("do the task");
        const cfg = { command: cli, args: ["--flag"], env: {} };
        const inv = buildPtyInvocation(db, agent, config, "/tmp/cwd", registry, cfg, "/tmp/p1");
        return `${inv.args.join(" ")} ${inv.stdinCommand ?? ""}`;
      };
      expect(spawn({})).toContain("do the task");
      expect(spawn({ skipTask: true })).not.toContain("do the task");
      expect(spawn({ skipTask: true })).toContain(`${cli} --flag`);
    }
  });

  it("marks as blind a resume not checked first: the generic one, and any by a stored id", () => {
    const build = (create: Partial<AgentCreate>, prior: LocalSession | null | undefined) => {
      const [agent, config] = makeAgent("claude-code", create);
      return buildPtyInvocation(
        db,
        agent,
        config,
        "/tmp/cwd",
        registry,
        cliConfig,
        "/tmp/p1",
        prior,
      );
    };
    expect(build({ resumeSession: true }, undefined).blindResume).toBe("last");
    const picked = build({ resumeSession: true, resumeLocalSessionId: "abc" }, undefined);
    expect(picked.blindResume).toBe("id");
    const [old] = makeAgent("claude-code");
    const resumed = { resumeSession: true, resumeFromAgentId: old.id };
    db.prepare("UPDATE agents SET claude_session_id = 'gone' WHERE id = ?").run(old.id);
    expect(build(resumed, undefined).blindResume).toBe("id");
    db.prepare("UPDATE agents SET resume_command = 'claude --resume gone' WHERE id = ?").run(
      old.id,
    );
    expect(build(resumed, undefined).blindResume).toBe("id");
    const known = build({ resumeSession: true }, session("abc"));
    expect(known.blindResume).toBeNull();
    // The session the launcher named, not whatever --continue would pick
    expect(known.args[1]).toContain("claude --resume abc");
    const none = build({ resumeSession: true }, null);
    expect(none.blindResume).toBeNull();
    expect(none.args[1]).not.toContain("--continue");
    expect(build({}, undefined).blindResume).toBeNull();
  });

  // opencode's --continue is project-wide (every worktree) or, outside git, shared by all folders
  it("continues opencode by the id of this folder's newest session, not --continue", () => {
    const oc = { command: "opencode", args: [] as string[], env: {} };
    const [agent, config] = makeAgent("opencode", { resumeSession: true });
    const inv = buildPtyInvocation(
      db,
      agent,
      config,
      "/tmp/cwd",
      registry,
      oc,
      "/tmp/p1",
      session("ses_abc"),
    );
    expect(inv.stdinCommand).toContain("opencode -s ses_abc");
    expect(inv.stdinCommand).not.toContain("--continue");
    expect(inv.blindResume).toBeNull();
  });

  it("a name from the launcher is the session's alias, even when resuming a named one", () => {
    const [named] = makeAgent("claude-code", { name: "reviewer" });
    expect(named.alias).toBe("reviewer");

    const [old] = makeAgent("claude-code");
    db.prepare(
      "UPDATE agents SET alias = 'paco', resume_command = 'claude --resume x' WHERE id = ?",
    ).run(old.id);
    const [kept, keptConfig] = makeAgent("claude-code", {
      resumeSession: true,
      resumeFromAgentId: old.id,
    });
    buildPtyInvocation(db, kept, keptConfig, "/tmp/cwd", registry, cliConfig, "/tmp/p1");
    const alias = (id: string) =>
      (db.prepare("SELECT alias FROM agents WHERE id = ?").get(id) as { alias: string }).alias;
    expect(alias(kept.id)).toBe("paco");

    const [renamed, renamedConfig] = makeAgent("claude-code", {
      resumeSession: true,
      resumeFromAgentId: old.id,
      name: "fixer",
    });
    buildPtyInvocation(db, renamed, renamedConfig, "/tmp/cwd", registry, cliConfig, "/tmp/p1");
    expect(alias(renamed.id)).toBe("fixer");
  });

  it("falls back to the provider resumeFlag when nothing is stored", () => {
    const [agent, config] = makeAgent("claude-code", { resumeSession: true });
    const inv = buildPtyInvocation(db, agent, config, "/tmp/cwd", registry, cliConfig, "/tmp/p1");
    expect(inv.args[1]).toContain("claude --continue");
  });

  it("starts a clean session when the CLI has nothing to continue in this cwd", () => {
    const [agent, config] = makeAgent("claude-code", { resumeSession: true });
    const inv = buildPtyInvocation(
      db,
      agent,
      config,
      "/tmp/cwd",
      registry,
      cliConfig,
      "/tmp/p1",
      null,
    );
    expect(inv.args[1]).not.toContain("--continue");
    // A resume is not a re-run: the original task must not be sent again
    expect(inv.args[1]).not.toContain("do the task");
  });

  it("runs beforeAgent first without letting its failure stop the CLI", () => {
    mocks.lifecycle = { beforeAgent: "npm install" };
    const [agent, config] = makeAgent("claude-code");
    const inv = buildPtyInvocation(db, agent, config, "/tmp/cwd", registry, cliConfig, "/tmp/p1");
    expect(inv.args[1]?.startsWith("{ npm install\n} || printf")).toBe(true);
    expect(inv.args[1]).toContain("beforeAgent failed");
    expect(inv.args[1]).not.toContain("&& claude");
    expect(inv.args[1]).toMatch(/; claude/);
  });

  it("builds the beforeAgent prefix per shell and always reaches the CLI", () => {
    const fish = beforeAgentPrefix("npm install", "/opt/homebrew/bin/fish");
    expect(fish).toContain("begin; npm install\nend; or printf");
    expect(fish).toContain("$status");
    expect(fish).not.toContain("$?");
  });

  // Windows runs agents through PowerShell or cmd, never this sh form
  it.skipIf(process.platform === "win32")("the sh form reaches the CLI when run for real", () => {
    const run = (hook: string) =>
      execFileSync("/bin/sh", [
        "-c",
        `${beforeAgentPrefix(hook, "/bin/zsh")}echo CLI_OK`,
      ]).toString();
    expect(run("false")).toContain("beforeAgent failed (exit 1)");
    expect(run("false")).toContain("CLI_OK");
    expect(run("true")).not.toContain("beforeAgent failed");
    expect(run("true")).toContain("CLI_OK");
  });

  it("refuses destructive commands at the spawn boundary", () => {
    const [agent, config] = makeAgent("claude-code");
    expect(() =>
      buildPtyInvocation(
        db,
        agent,
        config,
        "/tmp/cwd",
        registry,
        { command: "rm -rf /", args: [], env: {} },
        "/tmp/p1",
      ),
    ).toThrow(/safety guard/);
  });

  // ps shows argv to every local user: the token rides the env, forwarded by name
  it("passes codex its per-session MCP env in POSIX single quotes, the token by name only", () => {
    const [agent, config] = makeAgent("codex");
    const inv = buildPtyInvocation(
      db,
      agent,
      config,
      "/tmp/cwd",
      registry,
      { command: "codex", args: [], env: {} },
      "/tmp/p1",
    );
    expect(inv.stdinCommand).toBe(
      `exec codex do the task -c 'mcp_servers.exegol.env.ELECTRON_RUN_AS_NODE="1"' -c 'mcp_servers.exegol.env_vars=["EXEGOL_MCP_TOKEN"]'`,
    );
    expect(inv.stdinCommand).not.toContain("test-mcp-token");
    expect(inv.submit).toBe("\n");
  });

  describe("on Windows", () => {
    const realPlatform = process.platform;
    const PWSH = "C:\\Program Files\\PowerShell\\7\\pwsh.exe";
    beforeEach(() => {
      Object.defineProperty(process, "platform", { value: "win32" });
      process.env.SHELL = PWSH;
    });
    afterEach(() => {
      Object.defineProperty(process, "platform", { value: realPlatform });
    });

    it("opens a plain PowerShell with the integration and the ready marker", () => {
      const [agent, config] = makeAgent("shell");
      const inv = buildPtyInvocation(db, agent, config, "/tmp/p1", registry, cliConfig, "/tmp/p1");
      expect(inv.shell).toBe(PWSH);
      expect(inv.args).toEqual([
        "-NoLogo",
        "-ExecutionPolicy",
        "Bypass",
        "-NoExit",
        "-Command",
        '. "C:\\x\\profile.ps1"',
      ]);
      expect(inv.enableMarker).toBe(true);
    });

    it("runs a prompt-arg CLI through -Command, paths and codex values quoted for PowerShell", () => {
      mocks.hooksPath = "C:\\Users\\Jo Ann\\.exegol\\hooks\\a.json";
      const [agent, config] = makeAgent("claude-code");
      const inv = buildPtyInvocation(db, agent, config, "/tmp/cwd", registry, cliConfig, "/tmp/p1");
      expect(inv.args.slice(0, 4)).toEqual(["-NoLogo", "-ExecutionPolicy", "Bypass", "-Command"]);
      expect(inv.args[4]).toContain('--settings "C:\\Users\\Jo Ann\\.exegol\\hooks\\a.json"');
      expect(inv.stdinCommand).toBeNull();
    });

    it("types an interactive CLI and exits with it, submitted with CR", () => {
      const [agent, config] = makeAgent("codex");
      const inv = buildPtyInvocation(
        db,
        agent,
        config,
        "/tmp/cwd",
        registry,
        { command: "codex", args: [], env: {} },
        "/tmp/p1",
      );
      expect(inv.args).toContain("-NoExit");
      expect(inv.stdinCommand).toBe(
        'codex do the task -c "mcp_servers.exegol.env.ELECTRON_RUN_AS_NODE=`"1`"" -c "mcp_servers.exegol.env_vars=[`"EXEGOL_MCP_TOKEN`"]"; exit $LASTEXITCODE',
      );
      expect(inv.submit).toBe("\r");
      expect(inv.enableMarker).toBe(true);
    });

    it("types every command into cmd.exe, which has no marker", () => {
      process.env.SHELL = "C:\\Windows\\system32\\cmd.exe";
      mocks.lifecycle = { beforeAgent: "npm install" };
      const [agent, config] = makeAgent("claude-code");
      const inv = buildPtyInvocation(db, agent, config, "/tmp/cwd", registry, cliConfig, "/tmp/p1");
      expect(inv.args).toEqual([]);
      expect(inv.stdinCommand?.startsWith("((npm install) || echo [Exegol] beforeAgent")).toBe(
        true,
      );
      expect(inv.stdinCommand?.endsWith(" & exit")).toBe(true);
      expect(inv.enableMarker).toBe(false);
      expect(inv.submit).toBe("\r");
    });

    it("keeps the PowerShell beforeAgent prefix on one line", () => {
      const prefix = beforeAgentPrefix("npm install", PWSH, "pwsh");
      expect(prefix).not.toContain("\n");
      expect(prefix.startsWith("npm install; if (-not $?)")).toBe(true);
      expect(prefix.endsWith("}; ")).toBe(true);
    });
  });
});
