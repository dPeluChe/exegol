/**
 * T100: Background project indexer.
 *
 * Scans a project's files, chunks them, generates embeddings via Ollama,
 * and stores everything in the file_index + file_chunks tables. Supports
 * incremental indexing: only re-indexes files whose SHA-256 hash changed.
 *
 * This is v1 (line-based chunking). v2 will use Tree-sitter AST-aware
 * chunking via core-rust for significantly better retrieval quality.
 */

import type { Dirent } from "node:fs";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type Database from "libsql";
import { nanoid } from "nanoid";
import { logger } from "../lib/logger";
import { chunkFileContent, computeFileHash, detectLanguage, shouldExclude } from "./chunker";
import { generateEmbeddingsBatch, type OllamaConfig } from "./ollama-client";

const MAX_FILE_SIZE = 1024 * 1024; // 1MB — skip very large files

interface IndexingProgress {
  projectId: string;
  totalFiles: number;
  indexedFiles: number;
  skippedFiles: number;
  status: "idle" | "scanning" | "indexing" | "done" | "error";
  error?: string;
}

type ProgressCallback = (progress: IndexingProgress) => void;

/** Walk a directory recursively, yielding relative file paths (async to avoid blocking main) */
export async function walkDir(rootPath: string, excludePatterns: string[]): Promise<string[]> {
  const files: string[] = [];

  async function walk(dir: string): Promise<void> {
    let entries: Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return; // permission denied or similar
    }
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      // Forward slashes on every OS: shouldExclude matches "/node_modules/", the index stores them
      const relPath = relative(rootPath, fullPath).split(sep).join("/");

      if (shouldExclude(relPath, excludePatterns)) continue;

      // The entry already says what it is: stat only files, for their size. Symlinks are not
      // followed (a link to a parent looped the walk, a linked folder was indexed twice)
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile()) {
        try {
          if ((await stat(fullPath)).size <= MAX_FILE_SIZE) files.push(relPath);
        } catch {
          // skip unreadable files
        }
      }
    }
  }

  await walk(rootPath);
  return files;
}

const runs = new Map<string, Promise<IndexingProgress>>();

/**
 * Index a project. Scans files, compares hashes, chunks changed files,
 * generates embeddings, and stores in DB. Safe to call repeatedly — only
 * re-indexes files that changed since the last run. Runs for one project wait for each other:
 * two at once would read the same rows before either wrote
 */
export function indexProject(
  db: Database.Database,
  projectId: string,
  projectPath: string,
  ollamaConfig: OllamaConfig,
  excludePatterns: string[],
  onProgress?: ProgressCallback,
): Promise<IndexingProgress> {
  const start = () =>
    runIndex(db, projectId, projectPath, ollamaConfig, excludePatterns, onProgress);
  const run = (runs.get(projectId) ?? Promise.resolve()).then(start, start);
  runs.set(projectId, run);
  const forget = () => {
    if (runs.get(projectId) === run) runs.delete(projectId);
  };
  run.then(forget, forget);
  return run;
}

async function runIndex(
  db: Database.Database,
  projectId: string,
  projectPath: string,
  ollamaConfig: OllamaConfig,
  excludePatterns: string[],
  onProgress?: ProgressCallback,
): Promise<IndexingProgress> {
  const progress: IndexingProgress = {
    projectId,
    totalFiles: 0,
    indexedFiles: 0,
    skippedFiles: 0,
    status: "scanning",
  };

  try {
    onProgress?.(progress);

    // Step 1: Scan project files (async to avoid blocking main process)
    const files = await walkDir(projectPath, excludePatterns);
    progress.totalFiles = files.length;
    logger.info(`[Indexer] Scanning ${projectPath}: ${files.length} files`);

    progress.status = "indexing";
    onProgress?.(progress);

    // Prepare DB statements
    const getFileStmt = db.prepare(
      "SELECT id, hash FROM file_index WHERE project_id = ? AND path = ?",
    );
    const upsertFileStmt = db.prepare(
      `INSERT INTO file_index (id, project_id, path, hash, language, chunk_count, indexed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id, path) DO UPDATE SET
         hash = excluded.hash, language = excluded.language,
         chunk_count = excluded.chunk_count, indexed_at = excluded.indexed_at
       RETURNING id`,
    );
    const deleteChunksStmt = db.prepare("DELETE FROM file_chunks WHERE file_id = ?");
    const insertChunkStmt = db.prepare(
      `INSERT INTO file_chunks (id, file_id, content, embedding, start_line, end_line, chunk_type)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );

    // Step 2: Index changed files
    for (const filePath of files) {
      const fullPath = join(projectPath, filePath);
      let content: string;
      try {
        content = await readFile(fullPath, "utf-8");
      } catch {
        progress.skippedFiles++;
        continue;
      }

      const hash = computeFileHash(content);

      // Check if file already indexed with same hash
      const existing = getFileStmt.get(projectId, filePath) as
        | { id: string; hash: string }
        | undefined;
      if (existing?.hash === hash) {
        progress.skippedFiles++;
        continue; // Unchanged — skip
      }

      // File changed or new — chunk and embed
      const chunks = chunkFileContent(content);
      const language = detectLanguage(filePath);
      const now = Math.floor(Date.now() / 1000);

      // One Ollama request per file, not per chunk
      const embeddings = chunks.length
        ? await generateEmbeddingsBatch(
            chunks.map((c) => c.content),
            ollamaConfig,
          )
        : [];
      // One transaction per file, once its embeddings are back: no await inside it
      db.transaction(() => {
        // The id the row holds: a row written meanwhile keeps its own
        const { id: fileId } = upsertFileStmt.get(
          existing?.id ?? nanoid(),
          projectId,
          filePath,
          hash,
          language,
          chunks.length,
          now,
        ) as { id: string };
        deleteChunksStmt.run(fileId);
        chunks.forEach((chunk, i) => {
          const embedding = embeddings[i];
          const embeddingBlob = embedding ? Buffer.from(new Float32Array(embedding).buffer) : null;
          insertChunkStmt.run(
            nanoid(),
            fileId,
            chunk.content,
            embeddingBlob,
            chunk.startLine,
            chunk.endLine,
            chunk.chunkType,
          );
        });
      })();

      progress.indexedFiles++;
      // Report progress every 10 files
      if (progress.indexedFiles % 10 === 0) {
        onProgress?.(progress);
        logger.info(
          `[Indexer] Progress: ${progress.indexedFiles}/${progress.totalFiles} (${progress.skippedFiles} skipped)`,
        );
      }
    }

    // Step 3: Remove files from index that no longer exist on disk
    const indexedFiles = db
      .prepare("SELECT id, path FROM file_index WHERE project_id = ?")
      .all(projectId) as Array<{ id: string; path: string }>;

    const diskFiles = new Set(files);
    const gone = indexedFiles.filter((f) => !diskFiles.has(f.path));
    const deleteFileStmt = db.prepare("DELETE FROM file_index WHERE id = ?");
    db.transaction(() => {
      for (const indexed of gone) {
        deleteChunksStmt.run(indexed.id);
        deleteFileStmt.run(indexed.id);
      }
    })();
    if (gone.length > 0) logger.info(`[Indexer] Removed ${gone.length} deleted file(s) from index`);

    progress.status = "done";
    onProgress?.(progress);
    logger.info(
      `[Indexer] Done: ${progress.indexedFiles} indexed, ${progress.skippedFiles} unchanged, ${progress.totalFiles} total`,
    );

    return progress;
  } catch (err) {
    progress.status = "error";
    progress.error = err instanceof Error ? err.message : String(err);
    onProgress?.(progress);
    logger.error(`[Indexer] Failed:`, err);
    return progress;
  }
}
