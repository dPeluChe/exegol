import { describe, expect, it } from "vitest";
import { backgroundPrograms } from "./background-work";
import type { ProcRow } from "./process-table";

const row = (pid: number, ppid: number, args: string, extra: Partial<ProcRow> = {}): ProcRow => ({
  pid,
  ppid,
  pgid: pid,
  tpgid: 11,
  tty: "s1",
  rss: 1,
  args,
  ...extra,
});

describe("backgroundPrograms", () => {
  const shell = row(10, 1, "/bin/zsh -ic claude", { pgid: 10 });
  const claude = row(11, 10, "claude", { pgid: 11 });

  it("names a job the CLI left running and a server below it, never the CLI or its port", () => {
    const vite = row(12, 11, "/usr/local/bin/node vite --port 5173");
    const tail = row(13, 11, "tail -f log");
    const rows = [shell, claude, vite, tail];
    const s = { pid: 10, cliType: "claude-code" };
    expect(backgroundPrograms(s, rows, [], new Set([11, 12]))).toEqual(["tail", "vite"]);
    expect(backgroundPrograms(s, [shell, claude], [], new Set([11]))).toEqual([]);
  });
});
