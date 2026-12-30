import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { mapWithConcurrency } from "../lib/concurrency";
import { isInside } from "../system/ports";
import { aiderFiles, parseAiderFile } from "./aider-log";
import { listClaudeFiles, parseClaudeFile } from "./claude-log";
import { listCodexFiles, parseCodexSessionFile } from "./codex-log";
import { type FileParser, type ParsedTokenEntry, SCAN_CONCURRENCY } from "./log-entry";
import {
  type FileInfo,
  type FileProgress,
  filePrints,
  resumeMode,
  stillAppendOnly,
} from "./scan-progress";

// Transcripts reach hundreds of MB and only grow: an import reads from where the last
// one stopped. Only offsets and parser state are kept, never the parsed records.
const progress = new Map<string, FileProgress>();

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
