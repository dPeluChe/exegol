import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** What `git clone` leaves in the folder it is given; null is a clone that fails */
const clone = vi.hoisted(() => ({ into: null as ((dir: string) => void) | null, dir: "" }));
vi.mock("../lib/exec-file", () => ({
  execFileAsync: async (_file: string, args: string[]) => {
    if (args[0] !== "clone") return { stdout: "abc123\n" };
    clone.dir = args.at(-1) ?? "";
    if (!clone.into) throw new Error("no such repository");
    clone.into(clone.dir);
    return { stdout: "" };
  },
}));

const { installFromGitHub, readLockFile, uninstallSkill } = await import("./installer");

describe("skill installer", () => {
  let root: string;
  let skills: string;
  const write = (path: string, text: string) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  const install = () => installFromGitHub({ repo: "someone/skills", scope: "global" });
  const locked = () => readLockFile(skills).skills.map((s) => s.name);

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "exegol-installer-"));
    skills = join(root, "installed");
    vi.stubEnv("EXEGOL_SKILLS_DIR", skills);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  it("installs the valid skills, says why it refused the others, and leaves no clone", async () => {
    clone.into = (dir) => {
      write(join(dir, "good", "SKILL.md"), "# Good");
      write(join(dir, "good", "scripts", "run.sh"), "echo hi");
      write(join(dir, "skills", "nested", "SKILL.md"), "# Nested");
      write(join(dir, "Bad Name", "SKILL.md"), "# Bad");
      write(join(dir, "climbs", "SKILL.md"), "read ../../secrets");
      write(join(dir, "huge", "SKILL.md"), "x".repeat(101 * 1024));
      write(join(dir, "docs", "README.md"), "not a skill");
    };
    const result = await install();
    expect(result.installed.sort()).toEqual(["good", "nested"]);
    expect(result.errors.map((e) => e.split(":")[0]).sort()).toEqual([
      "Bad Name",
      "climbs",
      "huge",
    ]);
    expect(readFileSync(join(skills, "good", "scripts", "run.sh"), "utf-8")).toBe("echo hi");
    expect(locked().sort()).toEqual(["good", "nested"]);
    expect(readLockFile(skills).skills[0]?.source).toMatchObject({ commitSha: "abc123" });
    expect(existsSync(dirname(clone.dir))).toBe(false);
  });

  it.skipIf(process.platform === "win32")(
    "follows a link inside the repo, never one out of it",
    async () => {
      write(join(root, "private", "SKILL.md"), "# Mine");
      clone.into = (dir) => {
        write(join(dir, "good", "SKILL.md"), "# Good");
        symlinkSync(join(root, "private", "SKILL.md"), join(dir, "good", "notes.md"));
        symlinkSync(join(dir, "gone"), join(dir, "a-dangling-link"));
        symlinkSync(join(dir, "a-loop"), join(dir, "a-loop"));
        symlinkSync(join(root, "private"), join(dir, "linked"));
        symlinkSync(join(dir, "good"), join(dir, "alias"));
        symlinkSync(root, join(dir, "skills"));
        mkdirSync(join(dir, "hollow"));
        symlinkSync(join(root, "private", "SKILL.md"), join(dir, "hollow", "SKILL.md"));
      };
      expect((await install()).installed.sort()).toEqual(["alias", "good"]);
      expect(readFileSync(join(skills, "alias", "SKILL.md"), "utf-8")).toBe("# Good");
      expect(readdirSync(join(skills, "good"))).toEqual(["SKILL.md"]);
    },
  );

  it("leaves an installed skill of the same name as it is", async () => {
    write(join(skills, "good", "SKILL.md"), "# Edited by hand");
    clone.into = (dir) => write(join(dir, "good", "SKILL.md"), "# Theirs");
    expect(await install()).toEqual({ installed: [], skipped: ["good"], errors: [] });
    expect(readFileSync(join(skills, "good", "SKILL.md"), "utf-8")).toBe("# Edited by hand");
  });

  it("reports a clone that failed and an invalid repo", async () => {
    clone.into = null;
    expect((await install()).errors[0]).toContain("Failed to clone");
    expect(existsSync(dirname(clone.dir))).toBe(false);
    const bad = await installFromGitHub({ repo: "a/b/c", scope: "global" });
    expect(bad.errors[0]).toContain("Invalid repo");
  });

  it("uninstalls one skill and its lock entry, and no other", async () => {
    clone.into = (dir) => {
      write(join(dir, "one", "SKILL.md"), "# One");
      write(join(dir, "two", "SKILL.md"), "# Two");
    };
    await install();
    expect(uninstallSkill("one", "global")).toBe(true);
    expect(uninstallSkill("one", "global")).toBe(false);
    expect(locked()).toEqual(["two"]);
    expect(existsSync(join(skills, "two", "SKILL.md"))).toBe(true);
  });
});
