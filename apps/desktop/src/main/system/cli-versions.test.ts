import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ net: { fetch: vi.fn() } }));
vi.mock("../agents/shell-path", async (original) => ({
  ...(await original<typeof import("../agents/shell-path")>()),
  // The real one starts a login shell
  _getFullPath: () => process.env.PATH ?? "",
}));

import { readBinaryVersion } from "./cli-versions";

describe.skipIf(process.platform === "win32")("readBinaryVersion", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("runs the binary directly: spaces and $() in the path are not interpreted", async () => {
    const root = mkdtempSync(join(tmpdir(), "cli ver "));
    dirs.push(root);
    const dir = join(root, "sub dir $(touch injected)");
    mkdirSync(dir);
    const bin = join(dir, "fake $(echo injected)");
    writeFileSync(bin, '#!/bin/sh\necho "fake-cli 1.2.3"\n');
    chmodSync(bin, 0o755);

    expect(await readBinaryVersion(bin, true)).toBe("1.2.3");
    expect(await readBinaryVersion(join(root, "missing"), true)).toBeNull();
    // A shell would have run the touch in the cwd
    expect(existsSync(join(process.cwd(), "injected"))).toBe(false);
  });
});
