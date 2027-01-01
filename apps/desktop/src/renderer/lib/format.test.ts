import { describe, expect, it } from "vitest";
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
