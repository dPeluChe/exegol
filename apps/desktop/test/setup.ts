import { afterAll, afterEach, beforeEach } from "vitest";
import { openDatabases } from "./libsql";

// On Windows libsql can crash the process that drops an open database (tursodatabase/libsql-js#231).
// Each test closes the ones it opened; one opened outside a test stays until the file ends
let before = new Set(openDatabases);

beforeEach(() => {
  before = new Set(openDatabases);
});

afterEach(() => {
  for (const db of [...openDatabases]) if (!before.has(db)) db.close();
});

afterAll(() => {
  for (const db of [...openDatabases]) db.close();
});
