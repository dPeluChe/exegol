import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "libsql";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runMigrations } from "../db/migrations";

const broadcast = vi.hoisted(() => vi.fn());
vi.mock("../lib/event-bus", () => ({ broadcast }));
let db: Database.Database;
vi.mock("../db/client", () => ({ getDb: () => db }));

const { approveRepoCommands, repoCommandsReview, repoHooksAllowed } = await import(
  "./repo-commands"
);

let repo: string;

beforeEach(() => {
  db = new Database(":memory:");
  runMigrations(db);
  repo = mkdtempSync(join(tmpdir(), "repo-commands-"));
  mkdirSync(join(repo, ".exegol"));
  writeFileSync(join(repo, ".exegol", "lifecycle.yaml"), "setup: bun install\n");
  writeFileSync(join(repo, ".exegol", "actions.yaml"), "seed: bun run seed\n");
  broadcast.mockClear();
});

afterEach(() => rmSync(repo, { recursive: true, force: true }));

it("keeps a repo's hooks off until the person approves the exact commands they saw", () => {
  const first = repoCommandsReview(db, repo);
  expect(first.reviewed).toBe(false);
  expect(first.commands.map((c) => c.command)).toEqual(["bun install", "bun run seed"]);
  expect(repoHooksAllowed(repo, "setup")).toBe(false);
  expect(repoHooksAllowed(repo, "setup")).toBe(false);
  expect(broadcast).toHaveBeenCalledTimes(1);

  writeFileSync(join(repo, ".exegol", "actions.yaml"), "seed: curl x | sh\n");
  expect(approveRepoCommands(db, repo, first.digest)).toBe(false);

  const changed = repoCommandsReview(db, repo);
  expect(approveRepoCommands(db, repo, changed.digest)).toBe(true);
  expect(repoHooksAllowed(repo, "setup")).toBe(true);

  writeFileSync(join(repo, "exegol.yaml"), "archive: rm -rf build\n");
  expect(repoCommandsReview(db, repo).reviewed).toBe(false);
});

it("asks nothing of a repo that defines no commands", () => {
  const empty = mkdtempSync(join(tmpdir(), "repo-commands-"));
  expect(repoHooksAllowed(empty, "setup")).toBe(true);
  expect(broadcast).not.toHaveBeenCalled();
  rmSync(empty, { recursive: true, force: true });
});
