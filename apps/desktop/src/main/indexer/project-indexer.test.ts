import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "libsql";
import { describe, expect, it, vi } from "vitest";
import { runMigrations } from "../db/migrations";

vi.mock("./ollama-client", () => ({
  // A slow embedding lets a second run start while the first one waits
  generateEmbeddingsBatch: vi.fn(
    (texts: string[]) => new Promise((done) => setTimeout(() => done(texts.map(() => [1])), 20)),
  ),
}));
const { indexProject, walkDir } = await import("./project-indexer");

describe("walkDir", () => {
  it("lists files under nested folders, skips excluded ones, never follows symlinks", async () => {
    const root = mkdtempSync(join(tmpdir(), "exegol-walk-"));
    mkdirSync(join(root, "src", "lib"), { recursive: true });
    mkdirSync(join(root, "node_modules"));
    writeFileSync(join(root, "src", "a.ts"), "a");
    writeFileSync(join(root, "src", "lib", "b.ts"), "b");
    writeFileSync(join(root, "node_modules", "x.js"), "x");
    // A link back to the root looped the walk
    symlinkSync(root, join(root, "src", "loop"));
    symlinkSync(join(root, "src", "a.ts"), join(root, "linked.ts"));

    const files = await walkDir(root, ["node_modules"]);
    expect(files.sort()).toEqual(["src/a.ts", "src/lib/b.ts"]);
  });
});

describe("indexProject", () => {
  it("two runs at once for a project leave every chunk on its file's row", async () => {
    const root = mkdtempSync(join(tmpdir(), "exegol-index-"));
    writeFileSync(join(root, "a.ts"), "const a = 1;\n");
    writeFileSync(join(root, "b.ts"), "const b = 2;\n");
    const db = new Database(":memory:");
    runMigrations(db);
    db.prepare("INSERT INTO projects (id, name, path) VALUES ('p1', 'p1', ?)").run(root);
    const config = { url: "http://127.0.0.1:1", model: "m" };

    const [first, second] = await Promise.all([
      indexProject(db, "p1", root, config, []),
      indexProject(db, "p1", root, config, []),
    ]);

    expect([first.indexedFiles, second.indexedFiles, second.skippedFiles]).toEqual([2, 0, 2]);
    const orphans = db
      .prepare(
        "SELECT COUNT(*) AS n FROM file_chunks WHERE file_id NOT IN (SELECT id FROM file_index)",
      )
      .get() as { n: number };
    expect(orphans.n).toBe(0);
    const perFile = db
      .prepare(
        "SELECT f.path, COUNT(c.id) AS n FROM file_index f JOIN file_chunks c ON c.file_id = f.id GROUP BY f.path ORDER BY f.path",
      )
      .all();
    expect(perFile).toEqual([
      { path: "a.ts", n: 1 },
      { path: "b.ts", n: 1 },
    ]);
  });
});
