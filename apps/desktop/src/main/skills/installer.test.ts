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
const { loadSkillFromFile } = await import("./loader");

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
        write(join(dir, "noted", "SKILL.md"), "# Noted");
        mkdirSync(join(dir, "noted", "docs"));
        symlinkSync(join(root, "private", "SKILL.md"), join(dir, "noted", "docs", "notes.md"));
        symlinkSync(join(dir, "gone"), join(dir, "a-dangling-link"));
        symlinkSync(join(dir, "a-loop"), join(dir, "a-loop"));
        symlinkSync(join(root, "private"), join(dir, "linked"));
        symlinkSync(join(dir, "good"), join(dir, "alias"));
        symlinkSync(root, join(dir, "skills"));
        mkdirSync(join(dir, "hollow"));
        symlinkSync(join(root, "private", "SKILL.md"), join(dir, "hollow", "SKILL.md"));
      };
      const result = await install();
      expect(result.installed.sort()).toEqual(["alias", "good"]);
      expect(readFileSync(join(skills, "alias", "SKILL.md"), "utf-8")).toBe("# Good");
      expect(result.errors).toContain(`noted: ${join("docs", "notes.md")} is a link, not a file`);
      expect(existsSync(join(skills, "noted"))).toBe(false);
    },
  );

  it("refuses a folder with too many files or too much in them", async () => {
    clone.into = (dir) => {
      write(join(dir, "many", "SKILL.md"), "# Many");
      for (let i = 0; i < 1000; i++) writeFileSync(join(dir, "many", `${i}.txt`), "");
      write(join(dir, "heavy", "SKILL.md"), "# Heavy");
      writeFileSync(join(dir, "heavy", "data.bin"), Buffer.alloc(25 * 1024 * 1024));
    };
    const result = await install();
    expect(result.installed).toEqual([]);
    expect(result.errors.sort()).toEqual([
      "heavy: larger than 25 MB",
      "many: more than 1000 files",
    ]);
  });

  it("reads a lock file that is not one as empty, and the next write makes it whole", async () => {
    clone.into = (dir) =>
      write(join(dir, "good", "SKILL.md"), "---\nname: good\ndescription: d\n---\n# Good");
    for (const broken of ['{"version": 1, "ski', "null", '{"version": 1}']) {
      write(join(skills, "skills-lock.json"), broken);
      expect(readLockFile(skills)).toEqual({ version: 1, skills: [] });
    }
    // Discovery reads it too: a skill is listed though where it came from is not known
    write(join(skills, "mine", "SKILL.md"), "---\nname: mine\ndescription: d\n---\n# Mine");
    expect(loadSkillFromFile(join(skills, "mine", "SKILL.md"), "global")?.name).toBe("mine");
    rmSync(join(skills, "mine"), { recursive: true });
    await install();
    expect(locked()).toEqual(["good"]);
    const good = loadSkillFromFile(join(skills, "good", "SKILL.md"), "global");
    expect(good?.source).toMatchObject({ repo: "someone/skills" });
    expect(readdirSync(skills).sort()).toEqual(["good", "skills-lock.json"]);
  });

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
