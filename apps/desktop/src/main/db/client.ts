import { join } from "node:path";
import { app } from "electron";
import Database from "libsql";
import { runMigrations } from "./migrations";

let db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (!db) {
    throw new Error("Database not initialized. Call initializeDatabase() first.");
  }
  return db;
}

export async function initializeDatabase(): Promise<Database.Database> {
  if (db) return db;

  const dbPath = join(app.getPath("userData"), "exegol.db");
  db = new Database(dbPath);

  // Enable WAL mode for better concurrent read/write performance
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");
  db.pragma("synchronous = NORMAL");
  db.pragma("foreign_keys = ON");
  db.pragma("cache_size = -16000");
  db.pragma("temp_store = MEMORY");
  db.pragma("mmap_size = 67108864");
  db.pragma("analysis_limit = 400");

  runMigrations(db);

  return db;
}

/** Refreshes the planner's statistics where they went stale; `analysis_limit` keeps it quick */
export function optimizeDatabase(target: Database.Database): void {
  target.pragma("optimize");
}

export function closeDatabase(): void {
  if (db) {
    try {
      optimizeDatabase(db);
    } catch {
      /* never blocks the close */
    }
    db.close();
    db = null;
  }
}
