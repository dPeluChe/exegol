import type { Dirent } from "node:fs";
import { basename, join } from "node:path";
import { claudeProjectDir } from "../history/providers/claude-code";
import { mapWithConcurrency } from "../lib/concurrency";
import {
  num,
  type ParsedTokenEntry,
  type ParseResult,
  SCAN_CONCURRENCY,
  safeReaddir,
} from "./log-entry";
import { claudeCost } from "./pricing";
import { type FileProgress, readLinesFrom, START } from "./scan-progress";

/** Only these lines can match extractClaudeTokenUsage; JSON.parse on the rest was most of the cost */
export function mayCarryClaudeUsage(line: string): boolean {
  return line.includes('"input_tokens"') || line.includes('"costUSD"');
}

export async function parseClaudeFile(
  path: string,
  since: number,
  from?: FileProgress,
): Promise<ParseResult> {
  const entries: ParsedTokenEntry[] = [];
  const seen = new Set<string>();
  // A message's content blocks are consecutive lines, so a read can start mid-message
  let lastKey = from?.carry as string | undefined;
  const end = await readLinesFrom(path, from ?? START, (line, lineNo) => {
    if (!mayCarryClaudeUsage(line)) return;
    try {
      const parsed = extractClaudeTokenUsage(
        JSON.parse(line),
        since,
        `${basename(path)}:${lineNo}`,
      );
      // One line per content block, each repeating the message's usage
      if (parsed && !seen.has(parsed.key) && parsed.key !== lastKey) {
        seen.add(parsed.key);
        entries.push(parsed);
      }
      if (parsed) lastKey = parsed.key;
    } catch {
      /* skip */
    }
  });
  return { entries, end, carry: lastKey };
}

const jsonlIn = (dir: string, entries: Dirent[]) =>
  entries.filter((f) => f.name.endsWith(".jsonl")).map((f) => join(dir, f.name));

/** Sessions, and their subagents in `<session>/subagents`, which bill apart. With roots, only the
 *  folders Claude names after them (or a subfolder of them) */
export async function listClaudeFiles(home: string, roots?: string[]): Promise<string[]> {
  const base = join(home, ".claude", "projects");
  // Claude cuts a long folder name at 200 characters and adds a hash after a dash
  const prefixes = roots?.map((root) => claudeProjectDir(root).slice(0, 200));
  const files: string[] = [];
  for (const dir of await safeReaddir(base)) {
    if (!dir.isDirectory()) continue;
    if (prefixes && !prefixes.some((p) => dir.name === p || dir.name.startsWith(`${p}-`))) {
      continue;
    }
    const entries = await safeReaddir(join(base, dir.name));
    const subagents = entries
      .filter((e) => e.isDirectory())
      .map((e) => join(base, dir.name, e.name, "subagents"));
    files.push(
      ...jsonlIn(join(base, dir.name), entries),
      ...(
        await mapWithConcurrency(subagents, SCAN_CONCURRENCY, async (d) =>
          jsonlIn(d, await safeReaddir(d)),
        )
      ).flat(),
    );
  }
  return files;
}

function extractClaudeTokenUsage(
  entry: Record<string, unknown>,
  since: number,
  fallbackKey: string,
): ParsedTokenEntry | null {
  const ts = getTimestamp(entry);
  if (ts < since) return null;

  // Transcripts nest it: { message: { id, model, usage, content }, requestId }; older logs had it top-level
  const message =
    typeof entry.message === "object" && entry.message !== null
      ? (entry.message as Record<string, unknown>)
      : undefined;
  const source = message?.usage ? message : entry;
  const usage = source.usage as Record<string, unknown> | undefined;
  const hasUsage = typeof usage?.input_tokens === "number";
  const hasCost = typeof entry.costUSD === "number" && typeof entry.inputTokens === "number";
  if (!hasUsage && !hasCost) return null;

  const model = typeof source.model === "string" ? source.model : "unknown";
  const id = typeof source.id === "string" ? source.id : (entry.uuid as string | undefined);
  const requestId = hasUsage && typeof entry.requestId === "string" ? `:${entry.requestId}` : "";
  const shared = {
    key: `claude:${id ? `${id}${requestId}` : fallbackKey}`,
    sessionId: typeof entry.sessionId === "string" ? entry.sessionId : undefined,
    cwd: typeof entry.cwd === "string" ? entry.cwd : undefined,
    provider: "anthropic",
    model,
    toolCallCount: countToolCalls(source),
    timestamp: ts,
  };
  if (usage && hasUsage) {
    const inputTokens = usage.input_tokens as number;
    const outputTokens = num(usage.output_tokens);
    return {
      ...shared,
      inputTokens,
      outputTokens,
      cacheReadTokens: num(usage.cache_read_input_tokens),
      cacheWriteTokens: num(usage.cache_creation_input_tokens),
      ...claudeCost(model, usage),
    };
  }
  // costUSD form (older logs)
  return {
    ...shared,
    inputTokens: entry.inputTokens as number,
    outputTokens: num(entry.outputTokens),
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    estimatedCostUsd: entry.costUSD as number,
    costSource: "reported",
  };
}

function getTimestamp(entry: Record<string, unknown>): number {
  if (typeof entry.timestamp === "number") return entry.timestamp;
  if (typeof entry.timestamp === "string") {
    const d = new Date(entry.timestamp);
    return Number.isNaN(d.getTime()) ? 0 : d.getTime() / 1000;
  }
  if (typeof entry.createdAt === "number") return entry.createdAt;
  return 0;
}

function countToolCalls(entry: Record<string, unknown>): number {
  const content = entry.content;
  if (Array.isArray(content)) {
    return content.filter(
      (c) =>
        typeof c === "object" && c !== null && (c as Record<string, unknown>).type === "tool_use",
    ).length;
  }
  if (typeof entry.toolCallCount === "number") return entry.toolCallCount;
  return 0;
}
