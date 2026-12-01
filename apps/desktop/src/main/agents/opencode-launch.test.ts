import { expect, it } from "vitest";
import { opencodeArgs } from "./opencode-launch";

it("gives opencode 2 its own server, and leaves 1.x, an unknown version and a chosen server alone", () => {
  expect(opencodeArgs([], "2.4.1")).toEqual(["--standalone"]);
  expect(opencodeArgs(["--standalone"], "2.4.1")).toEqual(["--standalone"]);
  expect(opencodeArgs(["--server", "http://x"], "2.4.1")).toEqual(["--server", "http://x"]);
  expect(opencodeArgs([], "1.19.6")).toEqual([]);
  expect(opencodeArgs([], null)).toEqual([]);
});
