/** opencode 2's shared background service starts every session's MCP servers with the env and
 *  config of the session that started it; `--standalone` gives each its own. 1.x refuses the flag */
export function opencodeArgs(args: string[], version: string | null): string[] {
  const major = Number.parseInt(version ?? "", 10);
  if (!(major >= 2) || args.some((a) => a === "--standalone" || a.startsWith("--server"))) {
    return args;
  }
  return [...args, "--standalone"];
}
