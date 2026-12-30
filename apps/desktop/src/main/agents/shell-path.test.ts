import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

const dirs = vi.hoisted(() => ({ a: "" }));
vi.mock("node:child_process", async (orig) => ({
  ...(await orig<typeof import("node:child_process")>()),
  execSync: () => dirs.a,
}));
dirs.a = mkdtempSync(join(tmpdir(), "exegol-path-a-"));
const { commandOnPath, _getFullPath } = await import("./shell-path");

function install(dir: string, name: string) {
  const file = join(dir, name);
  writeFileSync(file, "#!/bin/sh\n");
  chmodSync(file, 0o755);
}

describe.skipIf(process.platform === "win32")("commandOnPath", () => {
  afterAll(() => {
    vi.useRealTimers();
    rmSync(dirs.a, { recursive: true, force: true });
  });

  it("answers from the last look for a few seconds, then looks again", () => {
    vi.useFakeTimers({ now: 1_000_000 });
    expect(_getFullPath()).toBe(dirs.a);
    expect(commandOnPath("exegol-cli")).toBe(false);
    install(dirs.a, "exegol-cli");
    expect(commandOnPath("exegol-cli")).toBe(false);
    vi.advanceTimersByTime(5_000);
    expect(commandOnPath("exegol-cli")).toBe(true);
  });
});
