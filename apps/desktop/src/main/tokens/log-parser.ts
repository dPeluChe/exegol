import type { Dirent } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { claudeProjectDir } from "../history/providers/claude-code";
import { dayDirs } from "../history/providers/codex";
import { mapWithConcurrency } from "../lib/concurrency";
import { isInside } from "../system/ports";
import { type CostSource, claudeCost, knownCost } from "./pricing";
import {
  type FileInfo,
  type FileProgress,
  filePrints,
  type LineCursor,
  readLinesFrom,
  resumeMode,
  START,
  stillAppendOnly,
} from "./scan-progress";

// ─── Types ──────────────────────────────────────────────────────────────────

export interface ParsedTokenEntry {
  /** Stable per source record, so a rescan updates the row instead of adding one */
  key: string;
  /** The CLI's session, what its resume takes; aider logs have none */
  sessionId?: string;
  /** Working directory the record came from (Claude, Codex); aider logs have none */
  cwd?: string;
  provider: string;
  model: string;
  /** Uncached input: cache reads and writes are counted apart */
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  estimatedCostUsd: number;
  costSource: CostSource;
  toolCallCount: number;
  timestamp: number;
}

// ─── Per-file progress ──────────────────────────────────────────────────────

// Transcripts reach hundreds of MB and only grow: an import reads from where the last
// one stopped. Only offsets and parser state are kept, never the parsed records.
const progress = new Map<string, FileProgress>();

interface ParseResult {
  entries: ParsedTokenEntry[];
  end: LineCursor;
  carry: unknown;
}

type FileParser = (path: string, since: number, from?: FileProgress) => Promise<ParseResult>;

interface ScanStats {
  /** Files read, not skipped as unchanged */
  parsedFiles: number;
  seen: Set<string>;
  /** Files untouched since then were imported before: skip them, but keep their progress */
  modifiedSince: number;
  /** Progress to keep once the caller has stored the entries; null for a full read */
  staged: Map<string, FileProgress> | null;
}

/** Forget every file's progress: the next import reads modified files from the start */
export function resetScanProgress(): void {
  progress.clear();
}

async function scanFile(
  path: string,
  since: number,
  parse: FileParser,
  stats: ScanStats,
): Promise<ParsedTokenEntry[]> {
  let info: FileInfo;
  try {
    info = await stat(path);
  } catch {
    return [];
  }
  if (info.mtimeMs / 1000 < since) return [];
  stats.seen.add(path);
  if (info.mtimeMs / 1000 < stats.modifiedSince) return [];
  let prev = stats.staged ? progress.get(path) : undefined;
  const mode = resumeMode(prev, info);
  if (mode === "same") return [];
  stats.parsedFiles++;
  try {
    if (prev && (mode === "reset" || !(await stillAppendOnly(path, prev)))) prev = undefined;
    const { entries, end, carry } = await parse(path, since, prev);
    if (stats.staged) {
      const { dev, ino, size, mtimeMs } = info;
      const prints = await filePrints(path, end.offset);
      stats.staged.set(path, { dev, ino, size, mtimeMs, ...end, ...prints, carry });
    }
    return entries;
  } catch {
    /* unreadable file: its last progress stays */
    return [];
  }
}

// ─── Claude Code JSONL Parser ───────────────────────────────────────────────

/** Only these lines can match extractClaudeTokenUsage; JSON.parse on the rest was most of the cost */
export function mayCarryClaudeUsage(line: string): boolean {
  return line.includes('"input_tokens"') || line.includes('"costUSD"');
}

async function parseClaudeFile(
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
async function listClaudeFiles(home: string, roots?: string[]): Promise<string[]> {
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

const num = (v: unknown): number => (typeof v === "number" ? v : 0);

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

// ─── Codex JSONL Parser (T03) ───────────────────────────────────────────────

/**
 * Codex (OpenAI) session logs from ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl.
 * Token data is in entries with payload.type === "token_count" with
 * payload.info.total_token_usage.{input_tokens, output_tokens}; the model and
 * provider come from the session_meta entry.
 */
async function listCodexFiles(home: string, since: number): Promise<string[]> {
  const dirs = await dayDirs(join(home, ".codex", "sessions"), since);
  const perDay = await Promise.all(
    dirs.map(async (dir) =>
      (await safeReaddir(dir))
        .filter((f) => f.name.endsWith(".jsonl"))
        .map((f) => join(dir, f.name)),
    ),
  );
  return perDay.flat();
}

interface CodexState {
  metaSeen: boolean;
  metaModel: string | null;
  fallbackModel: string | null;
  sessionProvider: string;
  sessionTimestamp: number;
  cwd?: string;
  last: { usage: Record<string, number>; timestamp?: string } | null;
}

/** Codex reports cumulative totals: only the LAST token_count (the session total) counts */
export async function parseCodexSessionFile(
  path: string,
  since: number,
  from?: FileProgress,
): Promise<ParseResult> {
  const st: CodexState = from
    ? { ...(from.carry as CodexState) }
    : {
        metaSeen: false,
        metaModel: null,
        fallbackModel: null,
        sessionProvider: "openai",
        sessionTimestamp: 0,
        last: null,
      };

  const end = await readLinesFrom(path, from ?? START, (line) => {
    const isMeta = !st.metaSeen && line.includes('"session_meta"');
    const isCount = line.includes('"token_count"');
    if (!isMeta && !isCount && !(st.fallbackModel === null && line.includes('"model"'))) return;
    let d: { timestamp?: string; type?: string; payload?: Record<string, unknown> };
    try {
      d = JSON.parse(line);
    } catch {
      return;
    }
    const payload = d.payload;
    if (
      st.fallbackModel === null &&
      typeof payload?.model === "string" &&
      payload.model.length > 0
    ) {
      st.fallbackModel = payload.model;
    }
    if (!st.metaSeen && d.type === "session_meta" && payload) {
      st.metaSeen = true;
      st.metaModel = (payload.model as string) ?? null;
      st.sessionProvider = (payload.model_provider as string) ?? "openai";
      if (typeof payload.cwd === "string") st.cwd = payload.cwd;
      if (payload.timestamp) {
        const t = new Date(payload.timestamp as string);
        st.sessionTimestamp = Number.isNaN(t.getTime()) ? 0 : t.getTime() / 1000;
      }
      return;
    }
    if (payload?.type !== "token_count") return;
    const info = payload.info as Record<string, unknown> | undefined;
    const usage = info?.total_token_usage as Record<string, number> | undefined;
    if (usage && typeof usage.input_tokens === "number") {
      st.last = { usage, timestamp: d.timestamp };
    }
  });
  return { entries: codexEntry(path, since, st), end, carry: st };
}

/** rollout-<date>-<session id>.jsonl */
const codexSessionId = (path: string): string =>
  /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?=\.jsonl$)/.exec(path)?.[0] ?? basename(path);

function codexEntry(path: string, since: number, st: CodexState): ParsedTokenEntry[] {
  if (st.sessionTimestamp < since || !st.last) return [];
  const { usage, timestamp } = st.last;
  // OpenAI's input_tokens includes the cached part; the cost keeps billing it all as input
  const totalInput = num(usage.input_tokens);
  const cacheReadTokens = Math.min(num(usage.cached_input_tokens), totalInput);
  const outputTokens = num(usage.output_tokens);
  const ts = timestamp ? new Date(timestamp).getTime() / 1000 : st.sessionTimestamp;
  if (ts < since) return [];
  const model = st.metaModel ?? st.fallbackModel ?? "unknown";
  return [
    {
      key: `codex:${basename(path)}`,
      sessionId: codexSessionId(path),
      cwd: st.cwd,
      provider: st.sessionProvider,
      model,
      inputTokens: totalInput - cacheReadTokens,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens: num(usage.cache_write_input_tokens),
      ...knownCost(model, totalInput, outputTokens),
      toolCallCount: 0,
      timestamp: ts,
    },
  ];
}

// ─── Aider Log Parser (T03) ────────────────────────────────────────────────

/**
 * Aider usage from ~/.aider.chat.history.md and its token cache. The history
 * logs cost lines like: > Tokens: 12.3k sent, 1.2k received. Cost: $0.04
 */
function aiderFiles(home: string): string[] {
  return [join(home, ".aider.chat.history.md"), join(home, ".aider.token.usage.cache.v1")];
}

async function parseAiderFile(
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

// ─── Helpers ────────────────────────────────────────────────────────────────

function guessProvider(model: string): string {
  if (model.startsWith("claude") || model.startsWith("anthropic")) return "anthropic";
  if (model.startsWith("gpt") || model.startsWith("o3") || model.startsWith("o4")) return "openai";
  if (model.startsWith("gemini")) return "google";
  return "unknown";
}

async function safeReaddir(dir: string) {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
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

// ─── Aggregate Scanner ──────────────────────────────────────────────────────

/** Few enough open streams that parsing still interleaves with PTY output */
const SCAN_CONCURRENCY = 4;

export interface ScanResult {
  entries: ParsedTokenEntry[];
  parsedFiles: number;
  /** Keeps the read positions: call it once the entries are stored, so a failed write reads them again */
  commit: () => void;
}

/**
 * With roots (a project and its worktrees), only records whose cwd is inside one of them,
 * every file read whole. Without, an incremental import: only files written since
 * modifiedSince, each from where the last committed scan stopped.
 */
export async function scanAllLogs(
  sinceTimestamp: number,
  home = homedir(),
  roots?: string[],
  modifiedSince = 0,
): Promise<ScanResult> {
  const stats: ScanStats = {
    parsedFiles: 0,
    seen: new Set(),
    modifiedSince,
    staged: roots ? null : new Map(),
  };
  const [claudeFiles, codexFiles] = await Promise.all([
    listClaudeFiles(home, roots),
    listCodexFiles(home, sinceTimestamp),
  ]);
  const jobs: [string, FileParser][] = [
    ...claudeFiles.map((f): [string, FileParser] => [f, parseClaudeFile]),
    ...codexFiles.map((f): [string, FileParser] => [f, parseCodexSessionFile]),
    // Aider logs carry no cwd, so they cannot belong to a project
    ...(roots ? [] : aiderFiles(home)).map((f): [string, FileParser] => [f, parseAiderFile]),
  ];
  const results = await mapWithConcurrency(jobs, SCAN_CONCURRENCY, ([path, parse]) =>
    scanFile(path, sinceTimestamp, parse, stats),
  );
  const entries = results.flat();
  const staged = stats.staged;
  return {
    entries: roots ? entries.filter((e) => roots.some((r) => isInside(e.cwd, r))) : entries,
    parsedFiles: stats.parsedFiles,
    commit: () => {
      if (!staged) return;
      for (const path of progress.keys()) if (!stats.seen.has(path)) progress.delete(path);
      for (const [path, p] of staged) progress.set(path, p);
    },
  };
}
