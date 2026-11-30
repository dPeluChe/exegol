import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { builtApps } from "./forget-built-app";

describe("builtApps", () => {
  it("finds the app in each mac output folder and nothing else", () => {
    const out = mkdtempSync(join(tmpdir(), "forget-app-"));
    mkdirSync(join(out, "mac-arm64", "Exegol.app"), { recursive: true });
    mkdirSync(join(out, "mac-universal", "Exegol.app"), { recursive: true });
    mkdirSync(join(out, "mac", "Other"), { recursive: true });
    mkdirSync(join(out, "linux-unpacked"), { recursive: true });
    expect(builtApps(out).sort()).toEqual([
      join(out, "mac-arm64", "Exegol.app"),
      join(out, "mac-universal", "Exegol.app"),
    ]);
  });

  it("is empty for a folder that does not exist", () => {
    expect(builtApps(join(tmpdir(), "no-such-forget-app-dir"))).toEqual([]);
  });
});
