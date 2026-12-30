import { createRequire } from "node:module";
import type Libsql from "libsql";

const RealDatabase = createRequire(import.meta.url)("libsql") as typeof Libsql;

// On globalThis: vi.resetModules() loads this file again, and the hooks must see its databases too
const shared = globalThis as typeof globalThis & { __openDatabases?: Set<Libsql.Database> };
shared.__openDatabases ??= new Set();
export const openDatabases = shared.__openDatabases;

/** What tests get for `libsql` (alias in vitest.config.ts): the same class, listed while open */
export default class TrackedDatabase extends RealDatabase {
  constructor(...args: ConstructorParameters<typeof RealDatabase>) {
    super(...args);
    openDatabases.add(this);
  }

  override close() {
    openDatabases.delete(this);
    return super.close();
  }
}
