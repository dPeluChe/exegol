import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cloneCommand, cloneDirs, mountTypeOf, splitCloneDirs } from "./worktree-clone-dirs";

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
      ]),
    ).toEqual({
      dirs: ["node_modules", "apps/web/.venv"],
      files: [".env", "**/node_modules/", "../node_modules/", "src/", "node_modules"],
    });
  });

  it("does not clone a folder a ! line could reach into", () => {
    expect(splitCloneDirs([".venv/", "!.venv/"]).dirs).toEqual([]);
    expect(splitCloneDirs(["node_modules/", "!node_modules/pkg/x.js"]).dirs).toEqual([]);
    expect(splitCloneDirs(["node_modules/", "!*.local"]).dirs).toEqual([]);
    expect(splitCloneDirs(["apps/web/.venv/", "!.venv/"]).dirs).toEqual([]);
    expect(splitCloneDirs(["node_modules/", "!secrets.env"]).dirs).toEqual([]);
    expect(splitCloneDirs(["node_modules/", "!/.env.example"]).dirs).toEqual(["node_modules"]);
    expect(splitCloneDirs(["node_modules/", "!apps/web/.env"]).dirs).toEqual(["node_modules"]);
  });
});

describe("mountTypeOf", () => {
  it("reads the longest mount point holding the path", () => {
    const out = [
      "/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)",
      "/dev/disk3s5 on /System/Volumes/Data (apfs, local, journaled)",
      "/dev/disk5s1 on /Volumes/Stick (exfat, local, nodev)",
    ].join("\n");
    expect(mountTypeOf(out, "/Volumes/Stick/repo")).toBe("exfat");
    expect(mountTypeOf(out, "/System/Volumes/Data/Users/x")).toBe("apfs");
    expect(mountTypeOf(out, "/Volumes/Sticky")).toBe("apfs");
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
  const yes = async () => true;

  it("clones a folder that is not in the worktree yet, never over one that is", async () => {
    expect(await cloneDirs(src, dest, ["node_modules"], "darwin", copyRun, yes)).toEqual({
      cloned: 1,
      skipped: 0,
    });
    expect(await readFile(join(dest, "node_modules", "pkg", "index.js"), "utf8")).toBe("x");
    expect(await cloneDirs(src, dest, ["node_modules"], "darwin", copyRun, yes)).toEqual({
      cloned: 0,
      skipped: 1,
    });
  });

  it("skips a missing or linked folder and a platform that cannot clone", async () => {
    await symlink(join(src, "node_modules"), join(src, ".venv"));
    const r = await cloneDirs(src, dest, ["dist", ".venv"], "darwin", copyRun, yes);
    expect(r).toEqual({ cloned: 0, skipped: 2 });
    expect(await cloneDirs(src, dest, ["node_modules"], "win32", copyRun, yes)).toEqual({
      cloned: 0,
      skipped: 1,
    });
    expect(copyRun).not.toHaveBeenCalled();
  });

  it("skips every folder where copy-on-write cannot work", async () => {
    const seen: string[][] = [];
    const no = async (from: string, to: string) => {
      seen.push([from, to]);
      return false;
    };
    const r = await cloneDirs(src, dest, ["node_modules"], "darwin", copyRun, no);
    // Asked about the folder itself and the real parent it would land in
    expect(seen[0]?.[0]).toBe(await realpath(join(src, "node_modules")));
    expect(seen[0]?.[1]).toBe(await realpath(dest));
    expect(r).toEqual({ cloned: 0, skipped: 1 });
    expect(copyRun).not.toHaveBeenCalled();
  });

  it("removes only its own half clone, and keeps a folder that appeared meanwhile", async () => {
    const failing = vi.fn(async (_f: string, args: string[]) => {
      await mkdir(args[args.length - 1] as string);
      throw new Error("Operation not supported");
    });
    expect(await cloneDirs(src, dest, ["node_modules"], "linux", failing, yes)).toEqual({
      cloned: 0,
      skipped: 1,
    });
    expect(await readdir(dest)).toEqual([]);
    const racing = vi.fn(async (f: string, args: string[]) => {
      await mkdir(join(dest, "node_modules", "theirs"), { recursive: true });
      await copyRun(f, args);
    });
    expect(await cloneDirs(src, dest, ["node_modules"], "linux", racing, yes)).toEqual({
      cloned: 0,
      skipped: 1,
    });
    expect(await readdir(dest)).toEqual(["node_modules"]);
    expect(await readdir(join(dest, "node_modules"))).toEqual(["theirs"]);
  });
});
