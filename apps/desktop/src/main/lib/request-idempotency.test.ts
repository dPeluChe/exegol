import { describe, expect, it } from "vitest";
import { fingerprint, REQUEST_WINDOW_MS, requestIdOf, requestVerdict } from "./request-idempotency";

describe("requestIdOf", () => {
  it("trims and caps a key; anything else is none", () => {
    expect(requestIdOf(" r-1 ")).toBe("r-1");
    expect(requestIdOf("  ")).toBeNull();
    expect(requestIdOf(7)).toBeNull();
    expect(requestIdOf("x".repeat(300))).toHaveLength(200);
  });
});

describe("requestVerdict", () => {
  const now = 10 * REQUEST_WINDOW_MS;

  it("answers a retry with the original and refuses other content under the same key", () => {
    expect(requestVerdict(null, true, now)).toBe("new");
    expect(requestVerdict({ at: now - 1000 }, true, now)).toBe("duplicate");
    expect(requestVerdict({ at: now - 1000 }, false, now)).toBe("conflict");
  });

  it("frees a key once its window has passed", () => {
    expect(requestVerdict({ at: now - REQUEST_WINDOW_MS - 1 }, false, now)).toBe("expired");
  });
});

describe("fingerprint", () => {
  it("keeps the parts apart: the boundary between them is part of the hash", () => {
    expect(fingerprint("ab", "c")).not.toBe(fingerprint("a", "bc"));
  });
});
