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
  /** Deliveries to terminal views and their UTF-16 length (a pane and its mirror both count) */
  terminal: { deliveries: number; chars: number };
}

// Main logs only these labels: the line reaches public bug reports
const PANES = "terminal|browser|files|git|views|empty";
const MODES = "commander|company|combined|colabs|watching|all";
const SECTIONS =
  "tasks|history|notes|prompts-skills|pipelines|parallel-runs|qa-tests|usage|resources-tokens|scoring";
export const PERF_REGION_LABEL = new RegExp(
  `^(titlebar|sidebar|tabs|agents|statusbar|section:(${SECTIONS})|dashboard:(${MODES})|pane:(${PANES}))$`,
);
export const PERF_PUSH_LABEL = /^agent:(status|activity|renamed)$/;
/** PerformanceScriptTiming.invokerType values */
export const PERF_FRAME_LABEL =
  /^(user-callback|event-listener|resolve-promise|reject-promise|classic-script|module-script|other)$/;
