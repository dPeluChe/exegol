import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { savePastedImage, sweepPastedImages } from "./pasted-images";

describe("pasted images", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "exegol-pastes-test-"));
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("are saved where only this user can read them, each in its own folder", async () => {
    const [a, b] = [
      await savePastedImage(Buffer.from("one"), root),
      await savePastedImage(Buffer.from("two"), root),
    ];
    expect(dirname(a)).not.toBe(dirname(b));
    expect(readFileSync(a, "utf-8")).toBe("one");
    if (process.platform === "win32") return;
    expect(statSync(a).mode & 0o777).toBe(0o600);
    expect(statSync(dirname(a)).mode & 0o777).toBe(0o700);
  });

  it("are removed after a week, and nothing else is", async () => {
    const now = Date.now();
    const age = (path: string, days: number) => {
      const at = (now - days * 24 * 3_600_000) / 1000;
      utimesSync(path, at, at);
    };
    const old = dirname(await savePastedImage(Buffer.from("old"), root));
    const fresh = dirname(await savePastedImage(Buffer.from("fresh"), root));
    const loose = join(root, "exegol-paste-1767225600000.png");
    writeFileSync(loose, "from an older build");
    mkdirSync(join(root, "exegol-paste-of-mine"));
    writeFileSync(join(root, "notes.png"), "");
    writeFileSync(join(root, "exegol-paste-script"), "");
    writeFileSync(join(root, "exegol-paste-backup"), "");
    mkdirSync(join(root, "exegol-paste-photos"));
    writeFileSync(join(root, "exegol-paste-photos", "image.png"), "");
    writeFileSync(join(root, "exegol-paste-photos", "more.png"), "");
    for (const name of readdirSync(root)) age(join(root, name), 8);
    age(fresh, 6);

    expect(await sweepPastedImages(root, now)).toBe(2);
    expect(existsSync(old)).toBe(false);
    expect(existsSync(loose)).toBe(false);
    expect(readdirSync(root)).toHaveLength(6);
    expect(readdirSync(join(root, "exegol-paste-photos"))).toHaveLength(2);
    expect(await sweepPastedImages(join(root, "missing"), now)).toBe(0);
  });
});
