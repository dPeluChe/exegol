import { MODEL_ID_PATTERN, MODEL_LAUNCH, pathBase, YOLO_FLAGS } from "@exegol/shared";
import { providerBinaries } from "../agents/cli-catalog";
import { getProviderRegistry } from "../agents/registry";
import type { ProcRow } from "./process-table";

export { type ProcRow, readProcessTable } from "./process-table";

/** Interpreters whose script (the next token) names the CLI: `node .../codex` */
const RUNTIMES = new Set(["node", "bun", "deno", "python", "python3"]);

/** A runtime's flags that take the code itself: the program is then the runtime */
const INLINE_CODE = new Set(["-c", "-e", "-p", "--eval", "--print"]);

/** A program's name: Windows lists `node.exe` running `codex.js` */
const base = (path: string) => pathBase(path).replace(/\.(exe|cmd|bat|[cm]?js)$/i, "");

/** The command line from the program on: `node /x/codex --y` → [`codex`, `--y`]. A quoted path
 *  is one token (`"C:\Program Files\nodejs\node.exe" ...` on Windows) */
export function programTokens(args: string): string[] {
  const tokens = [...args.trim().matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2] ?? "");
  const runtime = base(tokens[0] ?? "");
  if (!RUNTIMES.has(runtime)) return [base(tokens[0] ?? ""), ...tokens.slice(1)];
  // The runtime's own flags (`--max-old-space-size=…`, `--env-file=…`) come before the script
  let i = 1;
  while (tokens[i]?.startsWith("-")) {
    if (INLINE_CODE.has(tokens[i] ?? "")) return [runtime, ...tokens.slice(1)];
    i++;
  }
  return tokens[i] === undefined
    ? [runtime, ...tokens.slice(1)]
    : [base(tokens[i] ?? ""), ...tokens.slice(i + 1)];
}

/** `opencode upgrade`, `claude --version`: the CLI runs, but no session does */
const MAINTENANCE = new Set([
  "upgrade",
  "update",
  "install",
  "uninstall",
  "version",
  "--version",
  "-v",
  "-V",
  "help",
  "--help",
  "-h",
  "doctor",
  "login",
  "logout",
  "auth",
]);

function cliNames(args: string): string[] {
  const [name, first] = programTokens(args);
  return first && MAINTENANCE.has(first) ? [] : [name ?? ""];
}

/** For each shell, the command its terminal runs in the foreground; null at the prompt */
export function foregroundCommands(
  shells: { id: string; pid: number }[],
  rows: ProcRow[],
): Record<string, string | null> {
  const byPid = new Map(rows.map((r) => [r.pid, r]));
  const out: Record<string, string | null> = {};
  for (const shell of shells) {
    const row = byPid.get(shell.pid);
    const leader = row?.tpgid && row.tpgid !== row.pgid ? byPid.get(row.tpgid) : undefined;
    out[shell.id] = leader ? programTokens(leader.args).join(" ").slice(0, 60) : null;
  }
  return out;
}

/** ppid → its child processes */
export function childrenByParent(rows: ProcRow[]): Map<number, ProcRow[]> {
  const children = new Map<number, ProcRow[]>();
  for (const r of rows) {
    const siblings = children.get(r.ppid);
    if (siblings) siblings.push(r);
    else children.set(r.ppid, [r]);
  }
  return children;
}

/** For each shell, the first CLI (by provider command) running anywhere below it */
export function matchShellClis(
  shells: { id: string; pid: number }[],
  rows: ProcRow[],
  commandToProvider: Map<string, string>,
  /** Filled with the matched CLI's command line, per shell (the flags it was typed with) */
  argsOut?: Record<string, string>,
): Record<string, string> {
  const children = childrenByParent(rows);
  const found: Record<string, string> = {};
  for (const shell of shells) {
    let level = children.get(shell.pid) ?? [];
    for (let depth = 0; depth < 6 && level.length > 0 && !found[shell.id]; depth++) {
      for (const r of level) {
        const provider = cliNames(r.args)
          .map((n) => commandToProvider.get(n))
          .find(Boolean);
        if (provider) {
          found[shell.id] = provider;
          if (argsOut) argsOut[shell.id] = r.args;
          break;
        }
      }
      level = level.flatMap((r) => children.get(r.pid) ?? []);
    }
  }
  return found;
}

/** The launch choices a CLI typed by hand carries, so a resume keeps them: its YOLO flag and a
 *  model given by flag (`--model x` or `--model=x`) */
export function launchFlagsFromArgs(
  cliType: string,
  args: string,
): { yolo: boolean; model: string | null } {
  const tokens = args.trim().split(/\s+/);
  const yoloFlag = YOLO_FLAGS[cliType];
  const launch = MODEL_LAUNCH[cliType];
  let model: string | null = null;
  if (launch && "flag" in launch) {
    const at = tokens.indexOf(launch.flag);
    const inline = tokens.find((t) => t.startsWith(`${launch.flag}=`));
    const value = at >= 0 ? tokens[at + 1] : inline?.slice(launch.flag.length + 1);
    if (value && MODEL_ID_PATTERN.test(value)) model = value;
  }
  return { yolo: !!yoloFlag && tokens.includes(yoloFlag), model };
}

/** Binary name → provider id. Renamed binaries count too: `kilo` in a shell is Kilo Code */
export function providerCommands(): Map<string, string> {
  return new Map(
    getProviderRegistry()
      .list()
      .filter((p) => p.id !== "shell" && p.command && !p.command.startsWith("__"))
      .flatMap((p) => providerBinaries(p.command).map((c) => [c, p.id] as const)),
  );
}
