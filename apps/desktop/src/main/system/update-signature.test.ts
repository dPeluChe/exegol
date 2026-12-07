import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { checkSignedUpdate, matchesSigned, metadataFile, verifyMetadata } from "./update-signature";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const pub = publicKey.export({ type: "spki", format: "der" }).subarray(-32).toString("base64");
const yml = [
  "version: 0.6.2",
  "files:",
  "  - url: Exegol-0.6.2-arm64-mac.zip",
  "    sha512: abc==",
  "    size: 10",
  "path: Exegol-0.6.2-arm64-mac.zip",
  "sha512: abc==",
].join("\n");
const sig = sign(null, Buffer.from(yml), privateKey).toString("base64");
const offered = { version: "0.6.2", files: [{ sha512: "abc==" }] };

const serve = (files: Record<string, string>) => async (url: string) => {
  const name = url.slice(url.lastIndexOf("/") + 1);
  const body = files[name];
  return {
    ok: body !== undefined,
    status: body === undefined ? 404 : 200,
    text: async () => body ?? "",
  };
};

describe("update metadata signature", () => {
  it("accepts metadata signed with the shipped key that names the offered files", async () => {
    expect(verifyMetadata(yml, sig, pub)).toBe(true);
    expect(matchesSigned(yml, offered)).toBe(true);
    const fetcher = serve({ "latest-mac.yml": yml, "latest-mac.yml.sig": sig });
    expect(await checkSignedUpdate("https://x/feed", offered, fetcher, pub, "darwin")).toEqual({
      ok: true,
    });
  });

  it("refuses edited metadata, another key, a missing signature or other files", async () => {
    expect(verifyMetadata(yml.replace("0.6.2", "0.6.3"), sig, pub)).toBe(false);
    const other = generateKeyPairSync("ed25519").publicKey.export({ type: "spki", format: "der" });
    expect(verifyMetadata(yml, sig, other.subarray(-32).toString("base64"))).toBe(false);
    expect(matchesSigned(yml, { version: "0.6.2", files: [{ sha512: "zzz==" }] })).toBe(false);
    const unsigned = await checkSignedUpdate(
      "https://x/feed",
      offered,
      serve({ "latest-mac.yml": yml }),
      pub,
      "darwin",
    );
    expect(unsigned).toMatchObject({ ok: false, reason: "no signature (404)" });
  });

  it("treats a failed request as try later, not as a bad update", async () => {
    const down = async () => {
      throw new TypeError("net");
    };
    expect(await checkSignedUpdate("https://x", offered, down, pub)).toMatchObject({
      ok: false,
      transient: true,
    });
  });

  it("reads the feed file each platform's updater reads", () => {
    expect(metadataFile("darwin")).toBe("latest-mac.yml");
    expect(metadataFile("win32")).toBe("latest.yml");
    expect(metadataFile("linux")).toBe("latest-linux.yml");
  });
});

describe("update metadata binding", () => {
  it("refuses a package the signed text does not bind, and checks the top-level file", () => {
    const base = { version: "0.6.2", files: [{ sha512: "abc==" }] };
    expect(matchesSigned(yml, { ...base, packages: { x64: { path: "p.7z" } } })).toBe(false);
    expect(
      matchesSigned(yml, { ...base, path: "Exegol-0.6.2-arm64-mac.zip", sha512: "abc==" }),
    ).toBe(true);
    expect(matchesSigned(yml, { ...base, path: "other.zip" })).toBe(false);
  });
});
