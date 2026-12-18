/** USD per 1M tokens */
export type ModelPrice = {
  input: number;
  output: number;
  /** Cache reads as a share of the input price, 0.1 when absent */
  cacheRead?: number;
  /** Prices of a request whose prompt, cache included, is longer than `tokens` */
  over?: { tokens: number; input: number; output: number };
};

export const MODEL_PRICES: Record<string, ModelPrice> = {
  // Anthropic: platform.claude.com/docs/en/about-claude/pricing, read 2026-12-18
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.025 },
  "claude-fable-5-1": { input: 10, output: 50, cacheRead: 0.025 },
  "claude-fable-5": { input: 10, output: 50 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.05 },
  "claude-opus-5": { input: 5, output: 25 },
  "claude-opus-4-8": { input: 5, output: 25 },
  "claude-opus-4-7": { input: 5, output: 25 },
  "claude-opus-4-6": { input: 5, output: 25 },
  "claude-opus-4-5": { input: 5, output: 25 },
  "claude-opus-4-1": { input: 15, output: 75 },
  "claude-opus-4": { input: 15, output: 75 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.05 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-sonnet-4-6": { input: 3, output: 15 },
  "claude-sonnet-4": { input: 3, output: 15 },
  "claude-haiku-5-5": {
    input: 0.1,
    output: 0.5,
    over: { tokens: 100_000, input: 0.5, output: 2.5 },
  },
  "claude-haiku-4-5-20251001": { input: 1, output: 5 },
  "claude-sonnet-4-5-20250514": { input: 3, output: 15 },
  "claude-3-7-sonnet-20250219": { input: 3, output: 15 },
  "claude-3-5-sonnet-20241022": { input: 3, output: 15 },
  "claude-3-5-haiku-20241022": { input: 0.8, output: 4 },
  "claude-3-haiku-20240307": { input: 0.25, output: 1.25 },
  "claude-3-opus-20240229": { input: 15, output: 75 },
  // OpenAI
  "gpt-5": { input: 2.5, output: 10 },
  "gpt-4o": { input: 2.5, output: 10 },
  "gpt-4o-mini": { input: 0.15, output: 0.6 },
  o3: { input: 10, output: 40 },
  "o4-mini": { input: 1.1, output: 4.4 },
  // Google
  "gemini-2.5-pro": { input: 1.25, output: 10 },
  "gemini-2.5-flash": { input: 0.15, output: 0.6 },
};

interface ClaudeId {
  family: string;
  version: string;
}

/** `claude-haiku-4-5-20251001` and `claude-3-5-haiku-20241022` both read as haiku 4.5 / 3.5 */
function claudeId(model: string): ClaudeId | null {
  const family = /(fable|opus|sonnet|haiku)/.exec(model)?.[1];
  if (!family) return null;
  const version = model
    .split("-")
    .filter((p) => /^\d{1,2}$/.test(p))
    .join(".")
    .replace(/\.0$/, "");
  return { family, version };
}

const byVersionDesc = (a: ClaudeId, b: ClaudeId) =>
  b.version.localeCompare(a.version, undefined, { numeric: true });

/** Exact id, then Claude family + version (newest of the family if unknown), then prefix; null when none */
export function priceFor(model: string): ModelPrice | null {
  const prices = MODEL_PRICES;
  const exact = prices[model];
  if (exact) return exact;
  const id = claudeId(model);
  if (id) {
    const family = Object.keys(prices)
      .map((key) => ({ key, ...(claudeId(key) ?? { family: "", version: "" }) }))
      .filter((c) => c.family === id.family)
      .sort(byVersionDesc);
    const match = family.find((c) => c.version === id.version) ?? family[0];
    if (match) return prices[match.key] as ModelPrice;
  }
  return Object.entries(prices).find(([key]) => model.startsWith(key))?.[1] ?? null;
}

export type CostSource = "priced" | "reported" | "unpriced";

/** A model with no price costs nothing here and is flagged, never billed at the Sonnet default */
function costAt(
  price: Pick<ModelPrice, "input" | "output"> | null,
  inputTokens: number,
  outputTokens: number,
): { estimatedCostUsd: number; costSource: CostSource } {
  if (!price) return { estimatedCostUsd: 0, costSource: "unpriced" };
  return {
    estimatedCostUsd: (inputTokens * price.input + outputTokens * price.output) / 1_000_000,
    costSource: "priced",
  };
}

export const knownCost = (model: string, inputTokens: number, outputTokens: number) =>
  costAt(priceFor(model), inputTokens, outputTokens);

const num = (v: unknown): number => (typeof v === "number" ? v : 0);

/** A Claude request from its usage block: 5 min cache writes cost 1.25x input, 1 h ones 2x */
export function claudeCost(model: string, usage: Record<string, unknown>) {
  const input = num(usage.input_tokens);
  const read = num(usage.cache_read_input_tokens);
  const write = num(usage.cache_creation_input_tokens);
  const split = usage.cache_creation as Record<string, unknown> | undefined;
  const write1h = Math.min(num(split?.ephemeral_1h_input_tokens), write);
  const listed = priceFor(model);
  const long = listed?.over && input + read + write > listed.over.tokens ? listed.over : null;
  const billedInput =
    input + read * (listed?.cacheRead ?? 0.1) + (write - write1h) * 1.25 + write1h * 2;
  return costAt(long ?? listed, billedInput, num(usage.output_tokens));
}
