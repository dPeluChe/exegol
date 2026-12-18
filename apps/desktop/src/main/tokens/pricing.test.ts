import { describe, expect, it } from "vitest";
import { claudeCost, knownCost, MODEL_PRICES, priceFor } from "./pricing";

describe("priceFor", () => {
  it("matches the Claude family and version", () => {
    expect(priceFor("claude-haiku-4-5")).toEqual({ input: 1, output: 5 });
    expect(priceFor("claude-haiku-4-5-20251001")).toEqual({ input: 1, output: 5 });
    expect(priceFor("claude-opus-4-6-20260101")).toEqual({ input: 5, output: 25 });
    expect(priceFor("claude-opus-5")).toEqual({ input: 5, output: 25 });
    expect(priceFor("claude-opus-4-0")).toEqual({ input: 15, output: 75 });
    expect(priceFor("claude-sonnet-4-20250514")).toEqual({ input: 3, output: 15 });
    expect(priceFor("claude-3-7-sonnet-20250219")).toEqual({ input: 3, output: 15 });
    // Unknown version: the newest of the family in the table
    expect(priceFor("claude-opus-5-9")).toEqual(MODEL_PRICES["claude-opus-5-5"]);
    expect(priceFor("claude-3-5-haiku-latest")).toEqual({ input: 0.8, output: 4 });
  });

  it("keeps prefix matches and returns null for the rest", () => {
    expect(priceFor("gpt-5-codex")).toEqual({ input: 2.5, output: 10 });
    expect(priceFor("mystery-model")).toBeNull();
    expect(priceFor("unknown")).toBeNull();
  });
});

describe("claudeCost", () => {
  const usd = (model: string, usage: Record<string, unknown>) =>
    claudeCost(model, usage).estimatedCostUsd;

  it("prices reads at the model's share, 5 min writes at 1.25x and 1 h writes at 2x", () => {
    const usage = {
      input_tokens: 10,
      output_tokens: 20,
      cache_read_input_tokens: 1000,
      cache_creation_input_tokens: 300,
      cache_creation: { ephemeral_1h_input_tokens: 100 },
    };
    const writes = 200 * 1.25 + 100 * 2;
    expect(usd("claude-opus-4-6", usage)).toBeCloseTo(((10 + 100 + writes) * 5 + 500) / 1e6, 12);
    expect(usd("claude-opus-5-5", usage)).toBeCloseTo(((10 + 50 + writes) * 4 + 400) / 1e6, 12);
    expect(claudeCost("mystery-model", usage).costSource).toBe("unpriced");
  });

  it("takes the long prompt price past its limit, cache included", () => {
    expect(usd("claude-haiku-5-5", { input_tokens: 100_000 })).toBeCloseTo(0.01, 12);
    expect(
      usd("claude-haiku-5-5", { input_tokens: 1, cache_read_input_tokens: 100_000 }),
    ).toBeCloseTo((10_001 * 0.5) / 1e6, 12);
  });
});

describe("knownCost", () => {
  it("flags the unpriced model instead of billing it", () => {
    expect(knownCost("mystery-model", 1_000_000, 0)).toEqual({
      estimatedCostUsd: 0,
      costSource: "unpriced",
    });
    expect(knownCost("claude-sonnet-4-6", 1_000_000, 0)).toEqual({
      estimatedCostUsd: 3,
      costSource: "priced",
    });
  });
});
