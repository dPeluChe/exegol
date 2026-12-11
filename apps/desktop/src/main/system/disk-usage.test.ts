import { describe, expect, it } from "vitest";
import { diskUsageOf } from "./disk-usage";

describe("diskUsageOf", () => {
  it("counts reserved blocks as used, as df's total minus available did", () => {
    const d = diskUsageOf({ blocks: 1000, bavail: 250, bsize: 4096 });
    expect(d).toEqual({ total: 4_096_000, used: 3_072_000, free: 1_024_000, usagePercent: 75 });
  });

  it("an empty volume reports 0%", () => {
    expect(diskUsageOf({ blocks: 0, bavail: 0, bsize: 4096 }).usagePercent).toBe(0);
  });
});
