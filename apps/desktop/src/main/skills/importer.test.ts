import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/** The sources are read from the home folder when the module loads */
const home = vi.hoisted(() => {
  const { mkdtempSync: make } = require("node:fs") as typeof import("node:fs");
  const os = require("node:os") as typeof import("node:os");
  return make(`${os.tmpdir()}/exegol-import-home-`);
});
vi.mock("node:os", async (original) => {
  const os = await original<typeof import("node:os")>();
  return { ...os, homedir: () => home };
});

const { skillInstallerRouter } = await import("../ipc/procedures/skill-installer");

describe("importing skills from the CLIs", () => {
  const claude = join(home, ".claude", "skills");
  const installed = join(home, "installed");
  const caller = skillInstallerRouter.createCaller({} as never);
  const skill = (dir: string) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "SKILL.md"), "# One");
  };

  beforeEach(() => {
    vi.stubEnv("EXEGOL_SKILLS_DIR", installed);
    for (const dir of [join(home, ".claude"), installed])
      rmSync(dir, { recursive: true, force: true });
    mkdirSync(installed);
    skill(join(claude, "one"));
  });
  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(home, { recursive: true, force: true });
  });

  it("imports what the scan listed, a skill linked from elsewhere included", async () => {
    const elsewhere = mkdtempSync(join(tmpdir(), "exegol-own-skills-"));
    skill(join(elsewhere, "two"));
    symlinkSync(join(elsewhere, "two"), join(claude, "two"), "junction");
    const [found] = await caller.scanImports();
    const skills = (found?.skills ?? []).map(({ name, sourcePath }) => ({
      agent: "claude",
      name,
      sourcePath,
    }));
    expect((await caller.importSelected({ skills })).installed.sort()).toEqual(["one", "two"]);
    expect(readFileSync(join(installed, "two", "SKILL.md"), "utf-8")).toBe("# One");
    rmSync(elsewhere, { recursive: true, force: true });
  });

  it("refuses any other name or folder, and copies nothing of that request", async () => {
    skill(join(home, "private"));
    const one = { agent: "claude", name: "one", sourcePath: join(claude, "one") };
    for (const wrong of [
      { ...one, name: "../x" },
      { ...one, name: "a/b" },
      { ...one, sourcePath: join(home, "private") },
      { ...one, sourcePath: join(claude, "..", "..", "private") },
      { ...one, agent: "codex" },
    ]) {
      await expect(
        caller.importSelected({ skills: [one, wrong], force: true }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(existsSync(join(installed, "one"))).toBe(false);
    expect(existsSync(join(home, "x"))).toBe(false);
  });
});
