import { createPublicKey, verify } from "node:crypto";

// T238: release metadata (latest*.yml) is signed with an Ed25519 key whose public half ships here;
// an update whose metadata does not verify is never downloaded. Empty until the owner makes the
// key pair (docs/GUIDES/RELEASE.md, "Update signing"): checks are then skipped and logged.
export const UPDATE_PUBLIC_KEY = "";

const SPKI_ED25519 = Buffer.from("302a300506032b6570032100", "hex");

export function metadataFile(platform: NodeJS.Platform = process.platform): string {
  if (platform === "darwin") return "latest-mac.yml";
  if (platform === "win32") return "latest.yml";
  return "latest-linux.yml";
}

export function verifyMetadata(yml: string, signature: string, publicKey: string): boolean {
  try {
    const raw = Buffer.from(publicKey, "base64");
    if (raw.length !== 32) return false;
    const key = createPublicKey({
      key: Buffer.concat([SPKI_ED25519, raw]),
      format: "der",
      type: "spki",
    });
    return verify(null, Buffer.from(yml, "utf-8"), key, Buffer.from(signature.trim(), "base64"));
  } catch {
    return false;
  }
}

export interface OfferedUpdate {
  version: string;
  files: { sha512?: string }[];
  path?: string;
  sha512?: string;
  packages?: unknown;
}

/** The update electron-updater is about to fetch is the one the signed text names: version and
 *  every file hash (it checks the download against those hashes itself) */
export function matchesSigned(yml: string, info: OfferedUpdate): boolean {
  const lines = new Set(yml.split(/\r?\n/).map((l) => l.trim().replace(/^-\s*/, "")));
  if (!lines.has(`version: ${info.version}`)) return false;
  // A package (web installer) has its own hash this check does not bind: never accepted
  if (info.packages) return false;
  if (info.path && !lines.has(`path: ${info.path}`)) return false;
  if (info.sha512 && !lines.has(`sha512: ${info.sha512}`)) return false;
  return (
    info.files.length > 0 && info.files.every((f) => !!f.sha512 && lines.has(`sha512: ${f.sha512}`))
  );
}

type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export async function checkSignedUpdate(
  feed: string,
  info: OfferedUpdate,
  fetcher: Fetcher,
  publicKey: string = UPDATE_PUBLIC_KEY,
  platform: NodeJS.Platform = process.platform,
): Promise<{ ok: true } | { ok: false; reason: string; transient?: boolean }> {
  const url = `${feed}/${metadataFile(platform)}`;
  try {
    const [yml, sig] = await Promise.all([fetcher(url), fetcher(`${url}.sig`)]);
    if (!sig.ok) return { ok: false, reason: `no signature (${sig.status})` };
    if (!yml.ok) return { ok: false, reason: `metadata unavailable (${yml.status})` };
    const text = await yml.text();
    if (!verifyMetadata(text, await sig.text(), publicKey)) {
      return { ok: false, reason: "signature does not verify" };
    }
    if (!matchesSigned(text, info))
      return { ok: false, reason: "offered files differ from the signed ones" };
    return { ok: true };
  } catch (err) {
    const name = err instanceof Error ? err.name : "error";
    return { ok: false, reason: `could not read the metadata (${name})`, transient: true };
  }
}
