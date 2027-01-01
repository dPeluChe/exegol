import {
  chmodSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { writeConfigAtomicSync, writeFileAtomic } from "./atomic-write";

const dir = mkdtempSync(join(tmpdir(), "exegol-atomic-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("writeFileAtomic", () => {
  it("replaces the file and leaves no temp file", async () => {
    const path = join(dir, "b.serialized");
    writeFileSync(path, "old");
    await writeFileAtomic(path, "new");
    expect(await readFile(path, "utf-8")).toBe("new");
    expect(readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  // Windows refuses a rename over a file held open, and this loop never lets go of it
  it.skipIf(process.platform === "win32")(
    "a read during the write sees the old content or the new one, never part of either",
    async () => {
      const path = join(dir, "a.serialized");
      const before = "o".repeat(4_000_000);
      const after = "n".repeat(6_000_000);
      writeFileSync(path, before);
      const reads: string[] = [];
      let done = false;
      const writing = writeFileAtomic(path, after).finally(() => {
        done = true;
      });
      while (!done) reads.push(await readFile(path, "utf-8"));
      await writing;
      reads.push(await readFile(path, "utf-8"));
      for (const r of reads) expect(r === before || r === after).toBe(true);
      expect(reads.at(-1)).toBe(after);
      expect(readdirSync(dir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
    },
  );
});

describe("writeConfigAtomicSync", () => {
  const leftovers = () => readdirSync(dir).filter((f) => f.endsWith(".tmp"));

  it.skipIf(process.platform === "win32")("keeps the file's mode and a symlink to it", () => {
    const real = join(dir, "dotfiles.toml");
    const link = join(dir, "config.toml");
    writeFileSync(real, "old");
    chmodSync(real, 0o640);
    symlinkSync(real, link);
    writeConfigAtomicSync(link, "new");
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(readFileSync(real, "utf-8")).toBe("new");
    expect(statSync(real).mode & 0o777).toBe(0o640);
    expect(leftovers()).toEqual([]);
  });

  it.skipIf(process.platform === "win32")(
    "writes the file the system opens, past a linked folder",
    () => {
      mkdirSync(join(dir, "other/dir"), { recursive: true });
      mkdirSync(join(dir, "cfg"));
      for (const folder of ["other", "cfg"]) writeFileSync(join(dir, folder, "c.toml"), "old");
      symlinkSync("../other/dir", join(dir, "cfg/alias"));
      symlinkSync("alias/../c.toml", join(dir, "cfg/config.toml"));
      writeConfigAtomicSync(join(dir, "cfg/config.toml"), "new");
      expect(readFileSync(join(dir, "other/c.toml"), "utf-8")).toBe("new");
      expect(readFileSync(join(dir, "cfg/c.toml"), "utf-8")).toBe("old");
    },
  );

  it.skipIf(process.platform === "win32")("writes what a chain of dangling links names", () => {
    // ~/.codex -> dotfiles/codex, whose config.toml -> ../shared/link -> not-yet.toml
    mkdirSync(join(dir, "dotfiles/codex"), { recursive: true });
    mkdirSync(join(dir, "dotfiles/shared"));
    symlinkSync(join(dir, "dotfiles/codex"), join(dir, "home-codex"));
    const config = join(dir, "dotfiles/codex/config.toml");
    const link = join(dir, "dotfiles/shared/link.toml");
    symlinkSync("../shared/link.toml", config);
    symlinkSync("not-yet.toml", link);
    writeConfigAtomicSync(join(dir, "home-codex/config.toml"), "new");
    for (const l of [config, link]) expect(lstatSync(l).isSymbolicLink()).toBe(true);
    expect(readFileSync(join(dir, "dotfiles/shared/not-yet.toml"), "utf-8")).toBe("new");
  });

  it("removes the old temp files of this config, and only those", () => {
    const path = join(dir, "mcp.json");
    const old = new Date(Date.now() - 2 * 86_400_000);
    const files = ["mcp.json.0123456789ab.tmp", "mcp.json.backup.tmp", "b.json.0123456789ab.tmp"];
    for (const f of files) {
      writeFileSync(join(dir, f), "x");
      utimesSync(join(dir, f), old, old);
    }
    writeFileSync(join(dir, "mcp.json.ba9876543210.tmp"), "being written now");
    writeConfigAtomicSync(path, "{}");
    expect(leftovers().sort()).toEqual([files[2], "mcp.json.ba9876543210.tmp", files[1]]);
    for (const f of leftovers()) rmSync(join(dir, f));
  });

  it("refuses a read-only file, which a rename alone would replace", () => {
    const path = join(dir, "locked.json");
    writeFileSync(path, "mine");
    chmodSync(path, 0o444);
    expect(() => writeConfigAtomicSync(path, "new")).toThrow();
    expect(readFileSync(path, "utf-8")).toBe("mine");
    chmodSync(path, 0o644);
    expect(leftovers()).toEqual([]);
  });
});
