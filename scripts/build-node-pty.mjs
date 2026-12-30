// Builds node-pty from its patched source (patches/node-pty@*.patch) and removes the unpatched
// macOS/Linux prebuilds, so no binary that leaks ptys can load. Windows keeps its conpty prebuilds
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

if (process.platform === "win32") process.exit(0);
const root = join(import.meta.dirname, "..");
const dir = join(root, "node_modules", "node-pty");
const patch = readdirSync(join(root, "patches")).find((f) => f.startsWith("node-pty@"));
const digest = createHash("sha256")
  .update(readFileSync(join(root, "patches", patch)))
  .digest("hex");
const stamp = join(dir, "build", "exegol-patch.sha256");

for (const p of readdirSync(join(dir, "prebuilds"), { withFileTypes: true })) {
  if (!p.name.startsWith("win32")) rmSync(join(dir, "prebuilds", p.name), { recursive: true });
}
const built = existsSync(join(dir, "build", "Release", "pty.node"));
if (built && existsSync(stamp) && readFileSync(stamp, "utf8") === digest) process.exit(0);
execFileSync(process.execPath, [join(root, "node_modules", "node-gyp", "bin", "node-gyp.js"), "rebuild"], {
  cwd: dir,
  stdio: "inherit",
});
writeFileSync(stamp, digest);
