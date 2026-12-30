import { existsSync } from "node:fs";
import { statfs } from "node:fs/promises";
import * as os from "node:os";

export interface DiskUsage {
  total: number;
  used: number;
  free: number;
  usagePercent: number;
}

const NO_DISK: DiskUsage = { total: 0, used: 0, free: 0, usagePercent: 0 };

/** Where the user's data lives. macOS: `/` is the sealed system snapshot (a few %), data is on the
 *  Data volume. Linux: home can be its own partition, so measure that */
const DATA_VOLUME = existsSync("/System/Volumes/Data")
  ? "/System/Volumes/Data"
  : process.platform === "linux"
    ? os.homedir()
    : "/";

/** Pure: the numbers `df -k` printed. Free is what a user can write (bavail); APFS volumes share
 *  one container, so used is total - free, never the volume's own blocks */
export function diskUsageOf(fs: { blocks: number; bavail: number; bsize: number }): DiskUsage {
  const total = fs.blocks * fs.bsize;
  const free = fs.bavail * fs.bsize;
  const used = total - free;
  return {
    total,
    used,
    free,
    usagePercent: total > 0 ? Math.round((used / total) * 1000) / 10 : 0,
  };
}

export async function getDiskMetrics(): Promise<DiskUsage> {
  try {
    return diskUsageOf(await statfs(DATA_VOLUME));
  } catch {
    return NO_DISK;
  }
}
