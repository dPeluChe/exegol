import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ParsedTokenEntry, ParseResult } from "./log-entry";
import { knownCost } from "./pricing";
import { type FileProgress, readLinesFrom, START } from "./scan-progress";

/**
 * Aider usage from ~/.aider.chat.history.md and its token cache. The history
 * logs cost lines like: > Tokens: 12.3k sent, 1.2k received. Cost: $0.04
 */
export function aiderFiles(home: string): string[] {
  return [join(home, ".aider.chat.history.md"), join(home, ".aider.token.usage.cache.v1")];
}

export async function parseAiderFile(
  filePath: string,
  _since: number,
  from?: FileProgress,
): Promise<ParseResult> {
  if (filePath.endsWith(".cache.v1")) {
    const content = await readFile(filePath, "utf-8");
    const size = Buffer.byteLength(content);
    return {
      entries: parseAiderCache(content),
      end: { offset: size, lines: 0, chars: content.length },
      carry: null,
    };
  }
  // The history grows for years: stream it from where the last read stopped
  const entries: ParsedTokenEntry[] = [];
  const costPattern = /Tokens: ([\d.]+)k sent, ([\d.]+)k received.*?Cost: \$([\d.]+)/g;
  const end = await readLinesFrom(filePath, from ?? START, (line, _lineNo, charIndex) => {
    for (const match of line.matchAll(costPattern)) {
      entries.push({
        key: `aider:history:${charIndex + match.index}`,
        provider: "unknown",
        model: "aider-session",
        inputTokens: Math.round(Number.parseFloat(match[1] ?? "0") * 1000),
        outputTokens: Math.round(Number.parseFloat(match[2] ?? "0") * 1000),
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        estimatedCostUsd: Number.parseFloat(match[3] ?? "0"),
        costSource: "reported",
        toolCallCount: 0,
        timestamp: Math.floor(Date.now() / 1000),
      });
    }
  });
  return { entries, end, carry: null };
}

/** The token cache is one small JSON object per model, rewritten whole */
function parseAiderCache(content: string): ParsedTokenEntry[] {
  const entries: ParsedTokenEntry[] = [];
  try {
    const cache = JSON.parse(content) as Record<
      string,
      { sent: number; received: number; cost: number; model?: string }
    >;
    for (const [model, usage] of Object.entries(cache)) {
      if (typeof usage.sent !== "number") continue;
      entries.push({
        key: `aider:cache:${model}`,
        provider: guessProvider(model),
        model,
        inputTokens: usage.sent,
        outputTokens: usage.received ?? 0,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        ...(typeof usage.cost === "number"
          ? { estimatedCostUsd: usage.cost, costSource: "reported" as const }
          : knownCost(model, usage.sent, usage.received ?? 0)),
        toolCallCount: 0,
        timestamp: Math.floor(Date.now() / 1000), // Cache doesn't have per-entry timestamps
      });
    }
  } catch {
    /* malformed cache */
  }
  return entries;
}

function guessProvider(model: string): string {
  if (model.startsWith("claude") || model.startsWith("anthropic")) return "anthropic";
  if (model.startsWith("gpt") || model.startsWith("o3") || model.startsWith("o4")) return "openai";
  if (model.startsWith("gemini")) return "google";
  return "unknown";
}
