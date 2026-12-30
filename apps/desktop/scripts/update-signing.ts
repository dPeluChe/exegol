// T238: Ed25519 signing of the update metadata (latest*.yml). Docs: docs/GUIDES/RELEASE.md.
//   bun scripts/update-signing.ts keygen <private-key.pem>   writes the key (0600), prints the public half
//   EXEGOL_UPDATE_KEY_FILE=<private-key.pem> bun scripts/update-signing.ts sign <latest*.yml>...
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

function fail(message: string): never {
  console.error(`[update-signing] ${message}`);
  process.exit(1);
}

const [command, ...args] = process.argv.slice(2);

if (command === "keygen") {
  const out = args[0] ?? fail("keygen needs the path for the private key");
  if (existsSync(out)) fail(`${out} exists; refusing to overwrite a key`);
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  writeFileSync(out, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  const raw = publicKey.export({ type: "spki", format: "der" }).subarray(-32);
  console.log(`[update-signing] private key written to ${out}; keep it out of the repo`);
  console.log(`UPDATE_PUBLIC_KEY = "${raw.toString("base64")}"`);
} else if (command === "sign") {
  const keyFile = process.env.EXEGOL_UPDATE_KEY_FILE ?? fail("set EXEGOL_UPDATE_KEY_FILE");
  if (args.length === 0) fail("sign needs at least one latest*.yml");
  const key = createPrivateKey(readFileSync(keyFile));
  const pub = createPublicKey(key).export({ type: "spki", format: "der" }).subarray(-32);
  for (const file of args) {
    writeFileSync(`${file}.sig`, `${sign(null, readFileSync(file), key).toString("base64")}\n`);
    console.log(`[update-signing] ${file}.sig`);
  }
  console.log(
    `[update-signing] public key ${pub.toString("base64")} (must equal UPDATE_PUBLIC_KEY)`,
  );
} else {
  fail("usage: keygen <private-key.pem> | sign <latest*.yml>...");
}
