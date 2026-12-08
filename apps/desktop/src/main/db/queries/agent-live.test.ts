import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { liveSiblingOf } from "./agent-live";

const root = mkdtempSync(join(tmpdir(), "exegol-live-"));
const sub = join(root, "sub");
mkdirSync(sub);
symlinkSync(sub, join(root, "alias"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("liveSiblingOf", () => {
  it("finds a sibling in the same folder however it is spelled, never the agent itself", () => {
    const rows = [
      { id: "self", cwd: sub },
      { id: "b", cwd: `${sub}/` },
    ];
    expect(liveSiblingOf(rows, sub, "self")).toBe("b");
    expect(liveSiblingOf([{ id: "b", cwd: join(root, "alias") }], sub, "self")).toBe("b");
    expect(liveSiblingOf([{ id: "self", cwd: sub }], sub, "self")).toBeNull();
  });

  it("does not count an agent at the root for a subfolder", () => {
    expect(liveSiblingOf([{ id: "b", cwd: root }], sub, "self")).toBeNull();
  });
});
