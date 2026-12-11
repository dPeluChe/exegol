import { fstatSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

// patches/node-pty@1.1.0.patch: without it every macOS spawn keeps two ptys open for good
const openPtys = () =>
  readdirSync("/dev/fd").filter((fd) => {
    try {
      return fstatSync(Number(fd)).isCharacterDevice() && Number(fd) > 2;
    } catch {
      return false;
    }
  }).length;

describe.runIf(process.platform === "darwin")("node-pty on macOS", () => {
  it("frees the ptys of sessions that exited", async () => {
    const pty = await import("node-pty");
    const spawnOnce = () =>
      new Promise<void>((resolve) => {
        const p = pty.spawn("/bin/sh", ["-c", "exit 0"], { cwd: "/tmp" });
        p.onData(() => {});
        p.onExit(() => setTimeout(resolve, 300));
      });
    await spawnOnce();
    const before = openPtys();
    for (let i = 0; i < 5; i++) await spawnOnce();
    expect(openPtys() - before).toBe(0);
  });
});
