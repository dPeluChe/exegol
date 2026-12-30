import { isNewerVersion } from "@exegol/shared";
import { describe, expect, it } from "vitest";
import { latestSourceOf, latestUrl, latestVersionOf } from "./cli-catalog";
import { latestSourceFor } from "./cli-install-method";

describe("latest release sources", () => {
  it("reads each registry's version field", () => {
    expect(latestVersionOf({ npm: "x" }, { version: "1.2.3" })).toBe("1.2.3");
    expect(latestVersionOf({ pypi: "x" }, { info: { version: "0.9" } })).toBe("0.9");
    expect(latestVersionOf({ github: "o/r" }, { tag_name: "v2.5.1" })).toBe("2.5.1");
    expect(latestVersionOf({ github: "o/r" }, { message: "Not Found" })).toBeNull();
  });

  it("opencode 2.x is compared with its GitHub release, not the frozen npm package", () => {
    const source = latestSourceOf("opencode");
    expect(source && latestUrl(source)).toBe(
      "https://api.github.com/repos/anomalyco/opencode/releases/latest",
    );
    expect(isNewerVersion(latestVersionOf(source!, { tag_name: "v2.6.0" }), "2.5.1")).toBe(true);
  });
});

describe("latestSourceFor", () => {
  it("a package-manager copy checks its own package, a standalone one the catalog's source", () => {
    expect(latestSourceFor("opencode", { method: "npm", pkg: "opencode-ai" })).toEqual({
      npm: "opencode-ai",
    });
    expect(latestSourceFor("aider", { method: "pipx", pkg: "aider-chat" })).toEqual({
      pypi: "aider-chat",
    });
    expect(latestSourceFor("opencode", { method: "standalone", pkg: null })).toEqual({
      github: "anomalyco/opencode",
    });
  });
});
