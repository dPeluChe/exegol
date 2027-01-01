import { fstatSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it, vi } from "vitest";

// patches/node-pty@1.1.0.patch: without it every macOS spawn keeps two ptys and a kqueue open for good
const openPtys = () =>
  readdirSync("/dev/fd").filter((fd) => {
    try {
      return fstatSync(Number(fd)).isCharacterDevice() && Number(fd) > 2;
    } catch {
      return false;
    }
  }).length;

const openFds = () => readdirSync("/dev/fd").length;

describe.runIf(process.platform === "darwin")("node-pty on macOS", () => {
  it("frees the ptys and the exit kqueue of sessions that exited", async () => {
    const require = createRequire(import.meta.url);
    const utils = require("node-pty/lib/utils") as {
      loadNativeModule(name: string): { dir: string };
    };
    expect(utils.loadNativeModule("pty").dir).toBe("../build/Release/");
    const pty = await import("node-pty");
    const spawnOnce = () =>
      new Promise<void>((resolve) => {
        const p = pty.spawn("/bin/sh", ["-c", "exit 0"], { cwd: "/tmp" });
        p.onData(() => {});
        p.onExit(() => resolve());
      });
    await spawnOnce();
    // The descriptors close a moment after the exit arrives: wait for them to settle, then compare
    let last = -1;
    await vi.waitFor(() => {
      const now = openFds();
      const settled = now === last;
      last = now;
      expect(settled).toBe(true);
    });
    const before = { ptys: openPtys(), fds: openFds() };
    for (let i = 0; i < 5; i++) await spawnOnce();
    await vi.waitFor(() => {
      expect(openPtys() - before.ptys).toBeLessThanOrEqual(0);
      expect(openFds() - before.fds).toBeLessThanOrEqual(0);
    });
  });
});
