import type { Dirent } from "node:fs";
import { readdir } from "node:fs/promises";
import type { CostSource } from "./pricing";
import type { FileProgress, LineCursor } from "./scan-progress";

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

export interface ParseResult {
  entries: ParsedTokenEntry[];
  end: LineCursor;
  carry: unknown;
}

export type FileParser = (path: string, since: number, from?: FileProgress) => Promise<ParseResult>;

/** Few enough open streams that parsing still interleaves with PTY output */
export const SCAN_CONCURRENCY = 4;

export const num = (v: unknown): number => (typeof v === "number" ? v : 0);

export async function safeReaddir(dir: string): Promise<Dirent[]> {
  try {
    return await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}
