/** One window's render monitor summary (T237): labels and numbers only, never content */
export interface PerfRegionStat {
  id: string;
  commits: number;
  ms: number;
  maxMs: number;
}

export interface PerfCount {
  label: string;
  count: number;
  /** Pushes that changed the store; absent when the channel does not say */
  applied?: number;
}

export interface PerfReport {
  windowMs: number;
  /** False on a build without React's profiling bundle: region times are then not measured */
  profiling: boolean;
  regions: PerfRegionStat[];
  pushes: PerfCount[];
  frames: {
    long: number;
    blockingMs: number;
    worstMs: number;
    by: { label: string; ms: number }[];
  };
  terminal: { writes: number; bytes: number };
}
