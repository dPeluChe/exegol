import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { dataDirOverride } from "./data-dir";
import { ipcEndpoint } from "./ipc-endpoint";

describe("EXEGOL_DATA_DIR", () => {
  it("is off when unset or blank", () => {
    expect(dataDirOverride({})).toBeNull();
    expect(dataDirOverride({ EXEGOL_DATA_DIR: "  " })).toBeNull();
  });

  it("expands ~ and makes the folder absolute", () => {
    expect(dataDirOverride({ EXEGOL_DATA_DIR: "~/exegol-test" })).toBe(
      join(homedir(), "exegol-test"),
    );
    expect(dataDirOverride({ EXEGOL_DATA_DIR: "side" })).toBe(resolve("side"));
  });

  it("gives a side instance its own Windows pipes", () => {
    const user = () => "me";
    const installed = ipcEndpoint("pty-sidecar", "win32", "x", user, null);
    const side = ipcEndpoint("pty-sidecar", "win32", "x", user, "C:\\test\\exegol");
    expect(installed).toBe("\\\\.\\pipe\\exegol-me-pty-sidecar");
    expect(side).toMatch(/^\\\\\.\\pipe\\exegol-me-[0-9a-f]{8}-pty-sidecar$/);
  });
});
