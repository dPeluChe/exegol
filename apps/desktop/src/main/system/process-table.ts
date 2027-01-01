import { execFileSync } from "node:child_process";
import { loadCoreRust } from "../lib/core-rust";
import { execFileAsync } from "../lib/exec-file";
import { parseEtime } from "../lib/ps-etime";

export interface ProcRow {
  pid: number;
  ppid: number;
  /** Process group, and the foreground group of its terminal (0 without one). Not on Windows */
  pgid?: number;
  tpgid?: number;
  /** Controlling terminal (`ttys003`), "??" without one. Not on Windows */
  tty?: string;
  /** Memory in KB: the physical footprint on macOS (resident size counts shared framework
   *  pages in every process, so a sum over a session read about twice the real use), else resident */
  rss?: number;
  /** ps %cpu: per core, so up to 100 x cores. Not on Windows */
  cpu?: number;
  /** CPU time used since the process started, in seconds */
  cpuSec?: number;
  /** Seconds since it started. Windows only, where there is no `cpu` */
  ageSec?: number;
  args: string;
}

class ProcessReadError extends Error {}

/** Never the exec error itself: it carries the output of `ps`, every process's command line */
function readFailure(err: unknown): Error {
  if (err instanceof ProcessReadError) return err;
  const { killed, code } = err as { killed?: boolean; code?: unknown };
  const why = killed ? "timed out" : `failed (${code ?? "unknown"})`;
  return new ProcessReadError(`process table: ${why}`);
}

/** Every `ps` of the app but `parentPidSync`'s */
async function ps(args: string[], timeout = 5000): Promise<string> {
  try {
    return (await execFileAsync("ps", args, { timeout, maxBuffer: 8 * 1024 * 1024 })).stdout;
  } catch (err) {
    throw readFailure(err);
  }
}

/** Reads the table through `read`: callers at the same time share one read, and one that passes
 *  `maxAgeMs` takes the last result while it is that recent. `recent` never reads; `measuredAt` is the
 *  middle of the last read: a slow one looks at the processes well after it started */
export function createProcessTableReader(read: () => Promise<ProcRow[]>, now = Date.now) {
  let inFlight: Promise<ProcRow[]> | null = null;
  let last: { at: number; middle: number; rows: ProcRow[] } | null = null;
  const recent = (maxAgeMs: number): ProcRow[] | null =>
    last && now() - last.at <= maxAgeMs ? last.rows : null;
  const reader = (opts?: { maxAgeMs?: number }): Promise<ProcRow[]> => {
    const cached = opts?.maxAgeMs === undefined ? null : recent(opts.maxAgeMs);
    if (cached) return Promise.resolve(cached);
    if (!inFlight) {
      const at = now();
      inFlight = read()
        .then((rows) => {
          last = { at, middle: (at + now()) / 2, rows };
          return rows;
        })
        .catch((err) => {
          throw readFailure(err);
        })
        .finally(() => {
          inFlight = null;
        });
    }
    return inFlight;
  };
  return Object.assign(reader, { recent, measuredAt: () => last?.middle ?? 0 });
}

/** Every process on the machine, one `ps` for all the terminals watched. Callers at the same
 *  time (a tab closing several terminals, the promotion poll) share one read; the promotion poll
 *  and the metrics collector also share a recent one (`maxAgeMs`) */
export const readProcessTable = createProcessTableReader(() =>
  process.platform === "win32" ? readWin32Table() : readTable(),
);

const PATIENT_MS = 40_000;
/** For a watcher of the load itself: on a saturated machine `ps` has taken 12 s, past the limit the
 *  shared read keeps for callers that cannot wait */
export const readProcessTablePatiently = createProcessTableReader(() =>
  process.platform === "win32" ? readWin32Table(PATIENT_MS) : readTable(PATIENT_MS),
);

async function readTable(timeout?: number): Promise<ProcRow[]> {
  const columns = "pid=,ppid=,pgid=,tpgid=,tty=,rss=,%cpu=,time=,args=";
  return withFootprints(parsePsTable(await ps(["-A", "-o", columns], timeout)));
}

/** macOS: each row's footprint replaces ps's resident size; a pid it cannot read keeps it */
export function applyFootprints(rows: ProcRow[], footprints: readonly number[]): ProcRow[] {
  rows.forEach((row, i) => {
    const bytes = footprints[i] ?? -1;
    if (bytes >= 0) row.rss = Math.round(bytes / 1024);
  });
  return rows;
}

/** macOS physical footprint in bytes per pid (-1 unreadable); empty elsewhere or with a native
 *  module built before this export */
export function readFootprints(pids: number[]): number[] {
  if (process.platform !== "darwin") return [];
  const rust = loadCoreRust();
  if (!rust?.physFootprints) return [];
  try {
    return rust.physFootprints(pids);
  } catch {
    return [];
  }
}

function withFootprints(rows: ProcRow[]): ProcRow[] {
  return applyFootprints(rows, readFootprints(rows.map((r) => r.pid)));
}

/** pid, ppid, rss and %cpu of every process: no `args`, a few KB where the full table is
 *  hundreds. For callers that only sum usage and find no recent full table */
export async function readProcessUsage(): Promise<ProcRow[]> {
  return withFootprints(parsePsUsage(await ps(["-A", "-o", "pid=,ppid=,rss=,%cpu="])));
}

export function parsePsUsage(stdout: string): ProcRow[] {
  const rows: ProcRow[] = [];
  for (const line of stdout.split("\n")) {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(\d+(?:[.,]\d+)?)$/);
    if (m) {
      rows.push({
        pid: Number(m[1]),
        ppid: Number(m[2]),
        rss: Number(m[3]),
        cpu: Number((m[4] ?? "0").replace(",", ".")),
        args: "",
      });
    }
  }
  return rows;
}

/** ps `time`: `min:sec.cc` on macOS, `[days-]hh:mm:ss` on Linux */
export function parseCpuTime(text: string): number | undefined {
  const m = text.replace(",", ".").match(/^(?:(\d+)-)?([\d:]+(?:\.\d+)?)$/);
  if (!m) return undefined;
  const seconds = (m[2] ?? "").split(":").reduce((sum, part) => sum * 60 + Number(part), 0);
  return Number(m[1] ?? 0) * 86_400 + seconds;
}

export function parsePsTable(stdout: string): ProcRow[] {
  const rows: ProcRow[] = [];
  for (const line of stdout.split("\n")) {
    const m = line
      .trim()
      .match(
        /^(\d+)\s+(\d+)\s+(\d+)\s+(-?\d+)\s+(\S+)\s+(\d+)\s+(\d+(?:[.,]\d+)?)\s+(\S+)\s+(.*)$/,
      );
    if (m) {
      rows.push({
        pid: Number(m[1]),
        ppid: Number(m[2]),
        pgid: Number(m[3]),
        tpgid: Number(m[4]),
        tty: m[5],
        rss: Number(m[6]),
        // A comma locale prints 1,5
        cpu: Number((m[7] ?? "0").replace(",", ".")),
        cpuSec: parseCpuTime(m[8] ?? ""),
        args: m[9] ?? "",
      });
    }
  }
  return rows;
}

/** A process without its command line. `comm` is the executable: its path on macOS */
export interface ProcSummary {
  uid: number;
  pid: number;
  ppid: number;
  ageSec: number | null;
  comm: string;
}

export function parsePsSummaries(stdout: string): ProcSummary[] {
  return stdout.split("\n").flatMap((line) => {
    // comm last: it may contain spaces. macOS prints nobody's uid as -2
    const m = line.trim().match(/^(-?\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/);
    if (!m) return [];
    const [uid, pid, ppid] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return [{ uid, pid, ppid, ageSec: parseEtime(m[4] ?? ""), comm: m[5] ?? "" }];
  });
}

/** Every process's owner, parent, age and executable. macOS and Linux */
export const readProcessSummaries = async (): Promise<ProcSummary[]> =>
  parsePsSummaries(await ps(["-A", "-o", "uid=,pid=,ppid=,etime=,comm="]));

/** The command lines of these processes only, by pid; a pid that is gone has none */
export async function readCommandLines(pids: number[]): Promise<Map<number, string>> {
  if (process.platform === "win32") {
    const rows = await readProcessTable();
    return new Map(rows.filter((r) => pids.includes(r.pid)).map((r) => [r.pid, r.args]));
  }
  const lines = new Map<number, string>();
  for (const line of (await ps(["-o", "pid=,args=", "-p", pids.join(",")])).split("\n")) {
    const m = line.trim().match(/^(\d+)\s+(.*)$/);
    if (m?.[1] && m[2]) lines.set(Number(m[1]), m[2]);
  }
  return lines;
}

/** When it started, as `ps` prints it: the same pid with another start is another process. Null
 *  when it is gone, and on Windows */
export const readStartTime = (pid: number): Promise<string | null> =>
  ps(["-o", "lstart=", "-p", String(pid)], 3000).then(
    (out) => out.trim() || null,
    () => null,
  );

export interface ProcessMetrics {
  cpu: number;
  /** RSS in bytes */
  memory: number;
}

/** `ps -o pid=,pcpu=,rss=` output, by pid */
export function parsePsMetrics(stdout: string): Map<number, ProcessMetrics> {
  const metrics = new Map<number, ProcessMetrics>();
  for (const line of stdout.trim().split("\n")) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 3) continue;
    const pid = Number.parseInt(parts[0] ?? "0", 10);
    const cpu = Number.parseFloat(parts[1] ?? "0");
    const rss = Number.parseInt(parts[2] ?? "0", 10) * 1024;
    if (pid > 0) metrics.set(pid, { cpu, memory: rss });
  }
  return metrics;
}

/** One `ps` for every pid; throws when ps fails (exit 1 when none of them runs) */
export async function readProcessMetrics(pids: number[]): Promise<Map<number, ProcessMetrics>> {
  // No ps on Windows: per-process CPU there needs two samples; not measured yet
  if (process.platform === "win32") return new Map();
  return parsePsMetrics(await ps(["-o", "pid=,pcpu=,rss=", "-p", pids.join(",")], 3000));
}

/** One parent hop that blocks the main process, so its limit is short: for a caller that must
 *  answer in the same call. Null on Windows, where PowerShell would block for seconds */
export function parentPidSync(pid: number): number | null {
  if (process.platform === "win32") return null;
  try {
    const out = execFileSync("ps", ["-o", "ppid=", "-p", String(pid)], {
      encoding: "utf-8",
      timeout: 500,
    });
    const parsed = Number.parseInt(out.trim(), 10);
    return Number.isFinite(parsed) && parsed > 1 ? parsed : null;
  } catch {
    return null;
  }
}

// Windows has no ps; tasklist has no parent pid. CIM has both (and the command line)
const WIN32_QUERY =
  "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,WorkingSetSize,KernelModeTime,UserModeTime,CommandLine,@{n='AgeSec';e={((Get-Date)-$_.CreationDate).TotalSeconds}} | ConvertTo-Json -Compress";

async function readWin32Table(timeout = 10_000): Promise<ProcRow[]> {
  const { stdout } = await execFileAsync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", WIN32_QUERY],
    { timeout, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
  );
  return parseWin32Processes(stdout);
}

interface Win32Process {
  ProcessId?: number;
  ParentProcessId?: number;
  WorkingSetSize?: number;
  /** In 100 ns units */
  KernelModeTime?: number;
  UserModeTime?: number;
  AgeSec?: number | null;
  CommandLine?: string | null;
}

/** ConvertTo-Json output: an array, or a bare object for a single process */
export function parseWin32Processes(json: string): ProcRow[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json.trim() || "[]");
  } catch {
    return [];
  }
  const list = (Array.isArray(parsed) ? parsed : [parsed]) as Win32Process[];
  return list.flatMap((p) =>
    typeof p?.ProcessId === "number"
      ? [
          {
            pid: p.ProcessId,
            ppid: p.ParentProcessId ?? 0,
            rss: Math.round((p.WorkingSetSize ?? 0) / 1024),
            cpuSec: ((p.KernelModeTime ?? 0) + (p.UserModeTime ?? 0)) / 1e7,
            ...(p.AgeSec ? { ageSec: p.AgeSec } : {}),
            args: p.CommandLine ?? "",
          },
        ]
      : [],
  );
}
