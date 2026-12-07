// Where a local JSON-RPC server listens: a Unix socket file in ~/.exegol, or on Windows a named
// pipe (Node has no Unix sockets there), named per user so two accounts never share one.
// Bundled by the PTY sidecar and the MCP shim bins: no imports beyond node.
import { createHash } from "node:crypto";
import { userInfo } from "node:os";
import { join } from "node:path";
import { DATA_DIR_OVERRIDE, EXEGOL_HOME } from "./data-dir";

export function ipcEndpoint(
  name: string,
  platform: NodeJS.Platform = process.platform,
  dir: string = EXEGOL_HOME,
  user: () => string = () => userInfo().username,
  side: string | null = DATA_DIR_OVERRIDE,
): string {
  if (platform !== "win32") return join(dir, `${name}.sock`);
  let account = "";
  try {
    account = user();
  } catch {
    /* no account name: the pipe is still per session */
  }
  const safe = account.replace(/[^A-Za-z0-9_.-]/g, "_") || "user";
  // A side instance (EXEGOL_DATA_DIR) gets its own pipes, as it gets its own socket files
  const own = side ? `-${createHash("sha256").update(side).digest("hex").slice(0, 8)}` : "";
  return `\\\\.\\pipe\\exegol-${safe}${own}-${name}`;
}

/** A named pipe vanishes with its server: no file to chmod, stat or unlink */
export function isNamedPipe(endpoint: string): boolean {
  return endpoint.startsWith("\\\\.\\pipe\\");
}
