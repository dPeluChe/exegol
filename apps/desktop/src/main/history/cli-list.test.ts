import { tmpdir } from "node:os";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

// node as a portable echo: Windows has no /bin/echo
vi.mock("../agents/shell-path", async () => {
  const { execFileAsync } = await import("../lib/exec-file");
  return {
    shellPathReady: () => Promise.resolve(),
    findOnPath: (command: string) => (command === "echo" ? process.execPath : null),
    execCli: execFileAsync,
  };
});
const echo = (text: string) => ["-e", "console.log(process.argv.at(-1))", text];

import { cliListing, eachCwd, forgetCliListing } from "./cli-list";
import { lastLocalSession } from "./index";
import { StoreUnavailable } from "./types";

const ids = z.array(z.object({ id: z.string() }));
const dir = tmpdir();

describe("cliListing", () => {
  it("reports a CLI that is not installed as unavailable, not as an empty listing", async () => {
    await expect(cliListing("devin", "devin", ["list"], dir, ids)).rejects.toBeInstanceOf(
      StoreUnavailable,
    );
  });

  // V8 puts the input text in a JSON SyntaxError: a bad listing must not carry it into a log
  it("turns output it cannot parse into StoreUnavailable without the output", async () => {
    const err = await cliListing("t1", "echo", echo("secret prompt text"), dir, ids).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(StoreUnavailable);
    expect(String(err)).not.toContain("secret");
  });

  it("parses against the schema and caches per provider and folder", async () => {
    const first = await cliListing("t2", "echo", echo('[{"id":"a"}]'), dir, ids);
    expect(first).toEqual([{ id: "a" }]);
    // Same key: served from the cache, whatever the args
    expect(await cliListing("t2", "echo", echo("[]"), dir, ids)).toEqual([{ id: "a" }]);
    forgetCliListing("t2", dir);
    expect(await cliListing("t2", "echo", echo("[]"), dir, ids)).toEqual([]);
  });
});

describe("eachCwd", () => {
  it("skips a folder that fails and is unavailable only when every one failed", async () => {
    const fail = () => Promise.reject(new StoreUnavailable("x"));
    expect(
      await eachCwd(["/a", "/b"], (cwd) => (cwd === "/a" ? fail() : Promise.resolve([cwd]))),
    ).toEqual(["/b"]);
    await expect(eachCwd(["/a"], fail)).rejects.toBeInstanceOf(StoreUnavailable);
  });
});

describe("lastLocalSession", () => {
  // undefined keeps "Continue last" offered with a caveat; false would hide it for nothing
  it("is unknown when the CLI's listing cannot run", async () => {
    expect(await lastLocalSession("devin", dir)).toBeUndefined();
  });

  it("is unknown for a CLI with no adapter", async () => {
    expect(await lastLocalSession("amp", dir)).toBeUndefined();
  });
});
