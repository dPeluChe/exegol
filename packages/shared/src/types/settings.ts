import type { InterruptionLevel } from "./agent-signals";
import { DEFAULT_DICTATION_SETTINGS, type DictationSettings } from "./dictation";
import type { IdeType } from "./ide";

/** Menlo exists only on macOS; the bundled Meslo is its look elsewhere */
export const DEFAULT_TERMINAL_FONT = "Menlo, Monaco, MesloLGS NF, monospace";

export type AgentCliConfig = {
  cliType: string;
  command: string;
  args: string[];
  env: Record<string, string>;
};

/** One widget's placement; the array order is each zone's order */
export type StatusBarWidgetSetting = {
  id: string;
  on: boolean;
  /** Absent: the footer (every entry saved before the title bar had zones) */
  bar?: "footer" | "header";
  slot: "left" | "center" | "right";
  /** Resources widget: percentages, or used/total values for RAM */
  mode?: "percent" | "values";
};

/** Settings > General: suspend sessions idle this many hours; 0 = Off */
export const IDLE_SUSPEND_HOURS = [0, 6, 12, 24, 72, 168, 336] as const;
export type IdleSuspendHours = (typeof IDLE_SUSPEND_HOURS)[number];
const DEFAULT_IDLE_SUSPEND_HOURS: IdleSuspendHours = 12;

const isIdleSuspendHours = (h: unknown): h is IdleSuspendHours =>
  (IDLE_SUSPEND_HOURS as readonly unknown[]).includes(h);

/** The idle suspend setting from a saved row. Rows from before hours held `idleSuspendDays`,
 *  saved as 7 even when never touched: 7 takes the new default, any other choice is kept */
export function idleSuspendHoursOf(saved: {
  idleSuspendHours?: unknown;
  idleSuspendDays?: unknown;
}): IdleSuspendHours {
  if (isIdleSuspendHours(saved.idleSuspendHours)) return saved.idleSuspendHours;
  const days = saved.idleSuspendDays;
  const hours = typeof days === "number" && days !== 7 ? days * 24 : null;
  if (isIdleSuspendHours(hours)) return hours;
  return DEFAULT_IDLE_SUSPEND_HOURS;
}

/** Settings > General: restart an idle session onto a newer installed CLI after this many
 *  minutes without input or output; 0 = Off */
export const CLI_IDLE_RESTART_MINUTES = [0, 15, 30, 60, 120] as const;
export type CliIdleRestartMinutes = (typeof CLI_IDLE_RESTART_MINUTES)[number];

/** Settings > General: alert when a turn runs longer than this many minutes; 0 = Off */
export const STUCK_TURN_PRESETS = [0, 30, 60, 120, 240] as const;
export const SESSION_MEMORY_ALERT_GB = [0, 4, 8, 16, 32] as const;
export type SessionMemoryAlertGb = (typeof SESSION_MEMORY_ALERT_GB)[number];
/** Share of the machine's cores, in percent */
export const SESSION_CPU_ALERT_PERCENT = [0, 25, 50, 75] as const;
export type SessionCpuAlertPercent = (typeof SESSION_CPU_ALERT_PERCENT)[number];

/** What a click on a URL in a terminal does: Exegol's browser, the system's, or the link menu */
export const URL_CLICKS = ["exegol", "browser", "ask"] as const;
export type UrlClick = (typeof URL_CLICKS)[number];

export const STUCK_TURN_MIN = 5;
export const STUCK_TURN_MAX = 7 * 24 * 60;

export type Settings = {
  defaultIde: IdeType;
  customIdePath: string | null;
  theme: "dark" | "dark-black" | "light" | "system";
  agentClis: AgentCliConfig[];
  globalHotkey: string;
  terminalFontSize: number;
  terminalFontFamily: string;
  /** Send to a plain terminal also presses Enter (runs it); off = paste only */
  sendToRunTerminal: boolean;
  /** Send to an agent also presses Enter (submits it), never over a question on screen */
  sendToSubmitAgent: boolean;
  terminalUrlClick: UrlClick;
  notificationsEnabled: boolean;
  toastsEnabled: boolean;
  /** Commit and push a worktree's pending work to its branch when its agent ends or before a sweep */
  saveWorktreeWork: boolean;
  /** Daily: remove node_modules, build output and caches of Exegol worktrees idle for a day */
  worktreeJanitor: boolean;
  /** Warn once a day when closed sessions' worktrees pass this many GB; 0 is Off */
  worktreeWarnGb: number;
  /** T211: off, every launch empties each project browser's HTTP and code caches (logins stay) */
  keepBrowserCache: boolean;
  /** T205: no PTY output and no input for this many days suspends an agent or closes a shell */
  idleSuspendHours: IdleSuspendHours;
  /** Idle this many minutes with a newer CLI installed: restarted in the same conversation */
  cliIdleRestartMinutes: CliIdleRestartMinutes;
  /** T200.10: a turn running longer than this (or silent 10 min) raises an attention item; 0 = Off */
  stuckTurnAlertMinutes: number;
  /** A session's terminal processes past this many GB resident raise an alert; 0 = Off */
  sessionMemoryAlertGb: SessionMemoryAlertGb;
  /** A session's (or a project's) processes over this share of the cores for 5 min; 0 = Off */
  sessionCpuAlertPercent: SessionCpuAlertPercent;
  /** T155.7: per-channel notification kill switches (NotificationMuteChannel ids) */
  mutedNotificationChannels: string[];
  /** Per project; a project left out is "all" */
  projectInterruption: Record<string, InterruptionLevel>;
  /** Ollama server URL for local embeddings */
  ollamaUrl: string;
  /** Ollama embedding model name */
  ollamaModel: string;
  /** T163: write per-call Exegol MCP server lines to the backend log. The
   *  in-app activity view works regardless — this is the noisy channel. */
  mcpVerboseLogging: boolean;
  /** Empty: the built-in widgets at their defaults */
  statusBarWidgets: StatusBarWidgetSetting[];
  /** Local voice dictation (Settings > Dictation) */
  dictation: DictationSettings;
};

export const DEFAULT_SETTINGS: Settings = {
  defaultIde: "vscode",
  customIdePath: null,
  theme: "dark",
  agentClis: [
    { cliType: "claude-code", command: "claude", args: [], env: {} },
    { cliType: "codex", command: "codex", args: [], env: {} },
    { cliType: "aider", command: "aider", args: [], env: {} },
    { cliType: "gemini", command: "gemini", args: [], env: {} },
  ],
  globalHotkey: "CommandOrControl+Shift+E",
  terminalFontSize: 14,
  terminalFontFamily: DEFAULT_TERMINAL_FONT,
  sendToRunTerminal: false,
  sendToSubmitAgent: false,
  terminalUrlClick: "exegol",
  notificationsEnabled: true,
  toastsEnabled: true,
  saveWorktreeWork: true,
  worktreeJanitor: true,
  worktreeWarnGb: 5,
  keepBrowserCache: false,
  idleSuspendHours: DEFAULT_IDLE_SUSPEND_HOURS,
  cliIdleRestartMinutes: 30,
  stuckTurnAlertMinutes: 0,
  sessionMemoryAlertGb: 8,
  sessionCpuAlertPercent: 50,
  mutedNotificationChannels: [],
  projectInterruption: {},
  ollamaUrl: "http://localhost:11434",
  ollamaModel: "nomic-embed-text",
  mcpVerboseLogging: false,
  statusBarWidgets: [],
  dictation: DEFAULT_DICTATION_SETTINGS,
};
