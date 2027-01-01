import { describe, expect, it, vi } from "vitest";
import {
  applyFootprints,
  createProcessTableReader,
  parsePsMetrics,
  parsePsSummaries,
  parsePsTable,
  parsePsUsage,
  parseWin32Processes,
} from "./process-table";

describe("parsePsTable", () => {
  it("reads %cpu, a comma locale included, and keeps args with spaces", () => {
    const out =
      "  101     1   101   101 ttys001   2048  12.5 1231:16.17 /bin/zsh -il\n 102 101 102 -1 ?? 512 0,7 02-01:00:05 node a b\nbad\n";
    expect(parsePsTable(out)).toEqual([
      {
        pid: 101,
        ppid: 1,
        pgid: 101,
        tpgid: 101,
        tty: "ttys001",
        rss: 2048,
        cpu: 12.5,
        cpuSec: 73_876.17,
        args: "/bin/zsh -il",
      },
      {
        pid: 102,
        ppid: 101,
        pgid: 102,
        tpgid: -1,
        tty: "??",
        rss: 512,
        cpu: 0.7,
        cpuSec: 176_405,
        args: "node a b",
      },
    ]);
  });
});

describe("createProcessTableReader", () => {
  const row = (pid: number) => [{ pid, ppid: 1, args: "x" }];

  it("shares one read between callers at the same time", async () => {
    let resolve: (rows: ReturnType<typeof row>) => void = () => {};
    const read = vi.fn(
      () =>
        new Promise<ReturnType<typeof row>>((r) => {
          resolve = r;
        }),
    );
    const reader = createProcessTableReader(read);
    const a = reader();
    const b = reader({ maxAgeMs: 1_000 });
    resolve(row(1));
    expect(await a).toBe(await b);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("reuses a read only while it is within maxAgeMs, timed from its start", async () => {
    let t = 0;
    let n = 0;
    const read = vi.fn(async () => row(++n));
    const reader = createProcessTableReader(read, () => t);
    await reader();
    t = 1_500;
    expect((await reader({ maxAgeMs: 1_500 }))[0]?.pid).toBe(1);
    expect((await reader({ maxAgeMs: 1_499 }))[0]?.pid).toBe(2);
    // No maxAgeMs: always a new read
    expect((await reader())[0]?.pid).toBe(3);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("recent returns the last read while fresh, and never reads", async () => {
    let t = 0;
    const read = vi.fn(async () => row(1));
    const reader = createProcessTableReader(read, () => t);
    expect(reader.recent(4_000)).toBeNull();
    await reader();
    t = 4_000;
    expect(reader.recent(4_000)?.[0]?.pid).toBe(1);
    expect(reader.recent(3_999)).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("keeps nothing from a failed read", async () => {
    const read = vi.fn().mockRejectedValueOnce(new Error("ps")).mockResolvedValueOnce(row(5));
    const reader = createProcessTableReader(read);
    await expect(reader({ maxAgeMs: 10_000 })).rejects.toThrow("process table");
    expect((await reader({ maxAgeMs: 10_000 }))[0]?.pid).toBe(5);
  });
});

describe("a failed read", () => {
  it("says why, without the output of ps", async () => {
    const failed = Object.assign(new Error("Command failed"), { killed: true, stdout: "secret" });
    const reader = createProcessTableReader(() => Promise.reject(failed));
    const error = await reader().catch((err: Error) => err);
    expect(error).toMatchObject({ message: "process table: timed out" });
    expect(error).not.toHaveProperty("stdout");
    await expect(createProcessTableReader(() => reader())()).rejects.toThrow("timed out");
  });
});

describe("applyFootprints", () => {
  it("a readable footprint replaces the resident size, an unreadable pid keeps it", () => {
    const rows = parsePsUsage(" 1 0 4096 0.0\n 2 1 8192 1.0\n");
    applyFootprints(rows, [1024 * 1024, -1]);
    expect(rows.map((r) => r.rss)).toEqual([1024, 8192]);
  });
});

describe("parsePsUsage", () => {
  it("reads pid, ppid, rss and cpu (comma locale too)", () => {
    expect(parsePsUsage("  12     1  2048  3.5\n  40    12   512 0,7\nbad\n")).toEqual([
      { pid: 12, ppid: 1, rss: 2048, cpu: 3.5, args: "" },
      { pid: 40, ppid: 12, rss: 512, cpu: 0.7, args: "" },
    ]);
  });
});

describe("parseWin32Processes", () => {
  it("reads Win32_Process rows (pid, parent, KB, command line)", () => {
    const json = JSON.stringify([
      { ProcessId: 0, ParentProcessId: 0, WorkingSetSize: 8192, CommandLine: null },
      {
        ProcessId: 4120,
        ParentProcessId: 900,
        WorkingSetSize: 10_485_760,
        KernelModeTime: 10_000_000,
        UserModeTime: 25_000_000,
        AgeSec: 12.5,
        CommandLine: '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoLogo',
      },
    ]);
    expect(parseWin32Processes(json)).toEqual([
      { pid: 0, ppid: 0, rss: 8, cpuSec: 0, args: "" },
      {
        pid: 4120,
        ppid: 900,
        rss: 10_240,
        cpuSec: 3.5,
        ageSec: 12.5,
        args: '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoLogo',
      },
    ]);
  });

  it("takes a single object, and nothing from empty or broken output", () => {
    expect(parseWin32Processes('{"ProcessId":7,"ParentProcessId":1}')).toEqual([
      { pid: 7, ppid: 1, rss: 0, cpuSec: 0, args: "" },
    ]);
    expect(parseWin32Processes("")).toEqual([]);
    expect(parseWin32Processes("Get-CimInstance : Access denied")).toEqual([]);
  });
});

describe("parsePsSummaries", () => {
  it("keeps an executable path with spaces whole and reads the age", () => {
    const rows = parsePsSummaries(
      "  501  42  1 01-00:00:05 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome\n junk\n",
    );
    expect(rows).toEqual([
      {
        uid: 501,
        pid: 42,
        ppid: 1,
        ageSec: 86_405,
        comm: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      },
    ]);
  });

  it("keeps a process of nobody, whose uid macOS prints as -2", () => {
    expect(parsePsSummaries("   -2 99521 1 10:00 /usr/libexec/dhcp6d\n")[0]).toMatchObject({
      uid: -2,
      pid: 99_521,
    });
  });
});

describe("parsePsMetrics", () => {
  it("reads pid, %CPU and RSS (KB to bytes), skipping short lines", () => {
    const m = parsePsMetrics("  42  98.7  524288\n 7 0.0 1024\n garbage\n");
    expect(m.get(42)).toEqual({ cpu: 98.7, memory: 524288 * 1024 });
    expect(m.get(7)).toEqual({ cpu: 0, memory: 1024 * 1024 });
    expect(m.size).toBe(2);
  });
});
