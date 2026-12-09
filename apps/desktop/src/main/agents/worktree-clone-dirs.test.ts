import { cp, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cloneCommand, cloneDirs, splitCloneDirs } from "./worktree-clone-dirs";

describe("splitCloneDirs", () => {
  it("takes plain folder paths ending in a dependency or build folder, leaves the rest as files", () => {
    expect(
      splitCloneDirs([
        ".env",
        "node_modules/",
        "apps/web/.venv/",
        "**/node_modules/",
        "../node_modules/",
        "src/",
        "node_modules",
        "!node_modules/",
      ]),
    ).toEqual({
      dirs: ["node_modules", "apps/web/.venv"],
      files: [
        ".env",
        "**/node_modules/",
        "../node_modules/",
        "src/",
        "node_modules",
        "!node_modules/",
      ],
    });
  });
});

describe("cloneCommand", () => {
  it("clones copy-on-write on macOS and Linux only", () => {
    expect(cloneCommand("darwin", "/a", "/b")).toEqual(["/bin/cp", ["-c", "-R", "/a", "/b"]]);
    expect(cloneCommand("linux", "/a", "/b")?.[1]).toContain("--reflink=always");
    expect(cloneCommand("win32", "/a", "/b")).toBeNull();
  });
});

describe("cloneDirs", () => {
  let root: string;
  let src: string;
  let dest: string;
  const copyRun = vi.fn(async (_f: string, args: string[]) =>
    cp(args[args.length - 2] as string, args[args.length - 1] as string, { recursive: true }),
  );

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "clone-dirs-"));
    src = join(root, "src");
    dest = join(root, "dest");
    await mkdir(join(src, "node_modules", "pkg"), { recursive: true });
    await writeFile(join(src, "node_modules", "pkg", "index.js"), "x");
    await mkdir(dest);
    copyRun.mockClear();
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("clones a folder that is not in the worktree yet, never over one that is", async () => {
    expect(await cloneDirs(src, dest, ["node_modules"], "darwin", copyRun)).toEqual({
      cloned: 1,
      skipped: 0,
    });
    expect(await readFile(join(dest, "node_modules", "pkg", "index.js"), "utf8")).toBe("x");
    expect(await cloneDirs(src, dest, ["node_modules"], "darwin", copyRun)).toEqual({
      cloned: 0,
      skipped: 1,
    });
  });

  it("skips a missing or linked folder and a platform that cannot clone", async () => {
    await symlink(join(src, "node_modules"), join(src, ".venv"));
    const r = await cloneDirs(src, dest, ["dist", ".venv"], "darwin", copyRun);
    expect(r).toEqual({ cloned: 0, skipped: 2 });
    expect(await cloneDirs(src, dest, ["node_modules"], "win32", copyRun)).toEqual({
      cloned: 0,
      skipped: 1,
    });
    expect(copyRun).not.toHaveBeenCalled();
  });

  it("removes a half clone when the disk cannot clone", async () => {
    const failing = vi.fn(async (_f: string, args: string[]) => {
      await mkdir(args[args.length - 1] as string);
      throw new Error("Operation not supported");
    });
    expect(await cloneDirs(src, dest, ["node_modules"], "linux", failing)).toEqual({
      cloned: 0,
      skipped: 1,
    });
    await expect(stat(join(dest, "node_modules"))).rejects.toThrow();
  });
});
