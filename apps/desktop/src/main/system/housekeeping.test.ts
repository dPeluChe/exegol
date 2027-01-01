import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { tokenKeyFor } from "../mcp/exegol-mcp-token-file";
import {
  type AgentFileTarget,
  agentFileTargets,
  mcpTokenTarget,
  sweepOrphanAgentFiles,
} from "./housekeeping";

const LIVE = "live".padEnd(21, "0");
const ARCHIVED = "archived".padEnd(21, "1");
const GONE = "gone".padEnd(21, "2");
const NOW = Date.now();
const OLD = (NOW - 3 * 24 * 60 * 60 * 1000) / 1000;

let root = "";
afterEach(() => {
  vi.useRealTimers();
  if (root) rmSync(root, { recursive: true, force: true });
  root = "";
});

function file(path: string, old = true) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, "x".repeat(10));
  if (old) utimesSync(path, OLD, OLD);
  return path;
}

const known = () => new Set([LIVE, ARCHIVED]);

function fixture(keep: () => ReadonlySet<string> = known) {
  root = mkdtempSync(join(tmpdir(), "exegol-housekeeping-"));
  const paths = { exegolDir: join(root, "exegol"), userData: join(root, "userData") };
  // Same labels and suffixes as the real targets, rooted in the temp dir
  const targets: AgentFileTarget[] = agentFileTargets(keep).map((t) => ({
    ...t,
    dir: join(paths.exegolDir, t.label),
  }));
  return { paths, targets };
}

describe("sweepOrphanAgentFiles", () => {
  it("never targets agent history (scrollback)", () => {
    expect(agentFileTargets(known).map((t) => t.label)).toEqual(["hooks", "mcp", "model-settings"]);
  });

  it("removes only old files of ids not to keep", async () => {
    const { paths, targets } = fixture();
    const keep = [
      file(join(paths.exegolDir, "hooks", `${LIVE}.json`)),
      file(join(paths.exegolDir, "mcp", `${ARCHIVED}.json`)),
      file(join(paths.exegolDir, "hooks", "notify.sh")),
      file(join(paths.exegolDir, "hooks", `${GONE}.sh`)),
      file(join(paths.exegolDir, "mcp", "short.json")),
      file(join(paths.exegolDir, "hooks", `${"z".repeat(21)}.json`), false),
    ];
    const gone = [
      file(join(paths.exegolDir, "hooks", `${GONE}.json`)),
      file(join(paths.exegolDir, "mcp", `${GONE}.json`)),
      file(join(paths.exegolDir, "model-settings", `${GONE}.json`)),
    ];
    const result = await sweepOrphanAgentFiles(targets, known, NOW);
    expect(result.files).toBe(gone.length);
    expect(result.bytes).toBe(gone.length * 10);
    for (const p of gone) expect(existsSync(p)).toBe(false);
    for (const p of keep) expect(existsSync(p)).toBe(true);
  });

  it("never follows symlinks, for the folder or a file", async () => {
    const { paths, targets } = fixture();
    const outside = file(join(root, "outside", `${GONE}.json`));
    mkdirSync(paths.exegolDir, { recursive: true });
    symlinkSync(join(root, "outside"), join(paths.exegolDir, "hooks"));
    mkdirSync(join(paths.exegolDir, "mcp"), { recursive: true });
    symlinkSync(outside, join(paths.exegolDir, "mcp", `${GONE}.json`));
    const result = await sweepOrphanAgentFiles(targets, known, NOW);
    expect(result.files).toBe(0);
    expect(existsSync(outside)).toBe(true);
  });

  it("skips when ids missing from the DB outnumber twice the known ones (reset DB)", async () => {
    const { paths, targets } = fixture(() => new Set([LIVE]));
    const ids = ["a", "b", "c", "d", "e", "f"].map((c) => c.repeat(21));
    const files = ids.map((id) => file(join(paths.exegolDir, "hooks", `${id}.json`)));
    const reset = await sweepOrphanAgentFiles(targets, () => new Set([LIVE, ids[0] ?? ""]), NOW);
    expect(reset).toMatchObject({ files: 0, skipped: "db-looks-reset" });
    for (const p of files) expect(existsSync(p)).toBe(true);
    const known3 = new Set([LIVE, ARCHIVED, ids[0] ?? ""]);
    const ok = await sweepOrphanAgentFiles(targets, () => known3, NOW);
    expect(ok.files).toBe(6);
  });

  it("does nothing when the agents table is empty", async () => {
    const { paths, targets } = fixture(() => new Set());
    const p = file(join(paths.exegolDir, "hooks", `${GONE}.json`));
    const result = await sweepOrphanAgentFiles(targets, () => new Set(), NOW);
    expect(result.files).toBe(0);
    expect(existsSync(p)).toBe(true);
  });

  it("reads the ids only after listing, and not at all with nothing to remove", async () => {
    const { targets } = fixture();
    let reads = 0;
    await sweepOrphanAgentFiles(targets, () => {
      reads++;
      return known();
    });
    expect(reads).toBe(0);
  });
});

describe("mcpTokenTarget", () => {
  it("removes old token files no live folder maps to, keeps live, fresh and foreign ones", async () => {
    root = mkdtempSync(join(tmpdir(), "exegol-tokens-"));
    const liveDir = join(root, "live-repo");
    const target = { ...mcpTokenTarget(() => [liveDir, liveDir]), dir: join(root, "tokens") };
    const live = file(join(target.dir, tokenKeyFor(liveDir)));
    const orphan = file(join(target.dir, "b".repeat(32)));
    const fresh = file(join(target.dir, "c".repeat(32)), false);
    const foreign = file(join(target.dir, "notes.txt"));
    // No agent ids at all: the token target is not under the reset-DB guard
    const result = await sweepOrphanAgentFiles([target], () => new Set(), NOW);
    expect(result).toMatchObject({ files: 1 });
    expect(existsSync(orphan)).toBe(false);
    for (const kept of [live, fresh, foreign]) expect(existsSync(kept)).toBe(true);
  });
});

describe("temp files of a write that died", () => {
  it("go once old, also a live session's: they may hold its token", async () => {
    root = mkdtempSync(join(tmpdir(), "exegol-temps-"));
    const liveDir = join(root, "live-repo");
    const tokens = { ...mcpTokenTarget(() => [liveDir]), dir: join(root, "tokens") };
    const [mcp] = agentFileTargets(() => new Set([LIVE])).filter((t) => t.label === "mcp");
    const configs = { ...(mcp as AgentFileTarget), dir: join(root, "mcp") };
    const key = tokenKeyFor(liveDir);
    const gone = [
      file(join(tokens.dir, `${key}.4321.${NOW}.tmp`)),
      file(join(configs.dir, `${LIVE}.json.0123456789ab.tmp`)),
    ];
    const kept = [
      file(join(tokens.dir, key)),
      file(join(configs.dir, `${LIVE}.json`)),
      file(join(configs.dir, `${LIVE}.json.ba9876543210.tmp`), false),
      file(join(configs.dir, "other.tmp")),
    ];
    const result = await sweepOrphanAgentFiles([tokens, configs], known, NOW);
    expect(result).toMatchObject({ files: 2 });
    for (const p of gone) expect(existsSync(p)).toBe(false);
    for (const p of kept) expect(existsSync(p)).toBe(true);
  });
});

describe("agentFileTargets", () => {
  it("removes an ended session's files though its row stays, keeps the live and fresh ones", async () => {
    const { paths, targets } = fixture(() => new Set([LIVE]));
    const labels = ["hooks", "mcp", "model-settings"];
    const at = (id: string, old = true) =>
      labels.map((l) => file(join(paths.exegolDir, l, `${id}.json`), old));
    const ended = at(ARCHIVED);
    const kept = [...at(LIVE), ...at("fresh".padEnd(21, "3"), false)];
    const result = await sweepOrphanAgentFiles(targets, known, NOW);
    expect(result.files).toBe(ended.length);
    for (const p of ended) expect(existsSync(p)).toBe(false);
    for (const p of kept) expect(existsSync(p)).toBe(true);
  });
});

/** `run` on fake timers with the DB, folders and sweeps stubbed: the real folders are never listed
 *  (a fresh module copy, so the other tests keep the real fs) */
async function loadSchedule() {
  vi.resetModules();
  const store = new Map<string, unknown>();
  const optimize = vi.fn();
  vi.doMock("node:fs/promises", () => ({
    lstat: async () => {
      throw new Error("ENOENT");
    },
    readdir: async () => [],
    unlink: async () => {},
  }));
  vi.doMock("../db/client", () => ({ optimizeDatabase: optimize }));
  vi.doMock("../dictation/recordings", () => ({ sweepRecordings: async () => {} }));
  vi.doMock("../db/queries/agent-live", () => ({
    listLiveOrRecentAgentIds: () => new Set<string>(),
    listLiveAgentFolders: () => [],
  }));
  vi.doMock("../db/queries/settings", () => ({
    settingsUnreadable: () => false,
    getAppSettings: () => ({ dictation: {}, worktreeJanitor: false, worktreeWarnGb: 0 }),
    getJsonSetting: (_db: unknown, key: string, fallback: unknown) => store.get(key) ?? fallback,
    setJsonSetting: (_db: unknown, key: string, value: unknown) => store.set(key, value),
  }));
  vi.doMock("./worktree-housekeeping", () => ({
    sweepOrphanWorktrees: async () => ({ removed: 0, droppedRows: 0, kept: 0 }),
  }));
  vi.doMock("./worktree-cleanup", () => ({ heavyWorktrees: async () => null }));
  vi.doMock("./worktree-janitor", () => ({ runWorktreeJanitor: async () => undefined }));
  const mod = await import("./housekeeping");
  return { ...mod, optimize, store };
}

describe("scheduleHousekeeping", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const START = 2 * 60 * 1000;

  it("runs on every daily tick, though the first run was stamped after the clock started", async () => {
    const { scheduleHousekeeping, optimize } = await loadSchedule();
    vi.useFakeTimers();
    scheduleHousekeeping({} as never);
    await vi.advanceTimersByTimeAsync(START);
    expect(optimize).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(DAY - START);
    expect(optimize).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(DAY);
    expect(optimize).toHaveBeenCalledTimes(3);
  });

  it("skips after a restart on the same day", async () => {
    const { scheduleHousekeeping, HOUSEKEEPING_KEY, optimize, store } = await loadSchedule();
    vi.useFakeTimers();
    store.set(HOUSEKEEPING_KEY, { at: Date.now() - DAY / 2 });
    scheduleHousekeeping({} as never);
    await vi.advanceTimersByTimeAsync(START);
    expect(optimize).not.toHaveBeenCalled();
  });
});
