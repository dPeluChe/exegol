/** The PTY sidecar's health as main sees it, pushed on `sidecar:health` */
export interface SidecarHealth {
  /** Pings to the sidecar stopped answering */
  stalled: boolean;
  /** Epoch ms the stall began (oldest unanswered call), null while healthy */
  since: number | null;
  /** The sidecar is from before this macOS login: its terminals lost the pasteboard, DNS, keychain */
  oldLogin: boolean;
}

export const SIDECAR_HEALTHY: SidecarHealth = { stalled: false, since: null, oldLogin: false };

/** A program a restart ends that nothing brings back: a name and its TCP ports, never its args */
export interface RestartLostProgram {
  name: string;
  count: number;
  ports: number[];
}

export interface RestartSession {
  id: string;
  projectId: string;
  projectName: string;
  /** Alias, else the CLI's display name */
  name: string;
  /** turn: mid-turn; waiting: at its prompt or on a question; shell: a plain terminal */
  kind: "turn" | "waiting" | "shell";
  /** Within auto-resume's idle rule (`splitLost`); pins and panes are the renderer's */
  recent: boolean;
  programs: RestartLostProgram[];
}

/** What Restart terminals would end, read by `sidecar.restartImpact` */
export interface RestartImpact {
  sidecar: {
    pid: number | null;
    version: string | null;
    /** This app's SIDECAR_VERSION */
    appVersion: string;
    upSeconds: number | null;
    /** Folder the sidecar runs from, `~` for home; null when unknown */
    runsFrom: string | null;
    thisApp: string;
    /** Started before this app's sidecar script was built or installed */
    olderBuild: boolean | null;
  };
  sessions: RestartSession[];
  /** Auto-resume takes sessions active within this many days */
  resumeWithinDays: number;
  /** false when the process table could not be read */
  processesKnown: boolean;
}
