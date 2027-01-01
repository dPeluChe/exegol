import { describe, expect, it } from "vitest";
import { formatUptime } from "../components/workspace/sections/resource-format";
import { formatSeconds } from "./format";

describe("formatSeconds", () => {
  it.each([
    [0, "0s"],
    [59, "59s"],
    [60, "1m"],
    [185, "3m 5s"],
    [3_600, "1h 0m"],
    [3_930, "1h 5m"],
  ])("%i s reads %s", (seconds, text) => expect(formatSeconds(seconds)).toBe(text));
});

describe("formatUptime", () => {
  it.each([
    [-1, "0s"],
    [42.7, "42s"],
    [3_930, "1h 5m"],
    [90_000, "1d 1h"],
  ])("%d s reads %s", (seconds, text) => expect(formatUptime(seconds)).toBe(text));
});
