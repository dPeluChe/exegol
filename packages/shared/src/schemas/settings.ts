import { z } from "zod";
import { INTERRUPTION_LEVELS } from "../types/agent-signals";
import {
  DEFAULT_DICTATION_SETTINGS,
  DICTATION_AUTO_INSERT_SECONDS,
  DICTATION_LANGUAGE_IDS,
  DICTATION_OVERLAY_POSITIONS,
  DICTATION_RECORDING_RETENTION_DAYS,
  DICTATION_TERM_MAX,
  DICTATION_VOCABULARY_MAX,
  type DictationAutoInsertSeconds,
  type DictationRecordingRetentionDays,
  parseChord,
} from "../types/dictation";
import { IDE_IDS } from "../types/ide";
import {
  CLI_IDLE_RESTART_MINUTES,
  type CliIdleRestartMinutes,
  DEFAULT_SETTINGS,
  DEFAULT_TERMINAL_FONT,
  IDLE_SUSPEND_HOURS,
  type IdleSuspendHours,
  SESSION_CPU_ALERT_PERCENT,
  SESSION_MEMORY_ALERT_GB,
  type SessionCpuAlertPercent,
  type SessionMemoryAlertGb,
  STUCK_TURN_MAX,
  STUCK_TURN_MIN,
  URL_CLICKS,
} from "../types/settings";

export const ideTypeSchema = z.enum(IDE_IDS);

export const agentCliConfigSchema = z.object({
  cliType: z.string().min(1),
  command: z.string().min(1),
  args: z.array(z.string()),
  env: z.record(z.string(), z.string()),
});

export const dictationSettingsSchema = z.object({
  enabled: z.boolean(),
  shortcut: z
    .string()
    .max(40)
    .refine((s) => parseChord(s) !== null, "a shortcut needs Cmd or Ctrl and one key"),
  pressEnter: z.boolean(),
  pauseMedia: z.boolean(),
  pauseMediaDirect: z.boolean(),
  idleUnloadMinutes: z.number().int().min(1).max(240),
  maxSeconds: z.number().int().min(10).max(600),
  // Legacy, read only by dictationSettingsOf: an old row still parses
  autoStopSilenceSec: z.number().int().min(0).max(60).optional(),
  autoInsert: z.boolean().default(false),
  autoInsertSilenceSec: z
    .number()
    .refine((s): s is DictationAutoInsertSeconds =>
      (DICTATION_AUTO_INSERT_SECONDS as readonly number[]).includes(s),
    )
    .default(DEFAULT_DICTATION_SETTINGS.autoInsertSilenceSec),
  retentionDays: z.number().int().min(1).max(3650),
  retentionMax: z.number().int().min(10).max(10_000),
  overlayPosition: z.enum(DICTATION_OVERLAY_POSITIONS).default("pane"),
  language: z.enum(DICTATION_LANGUAGE_IDS).default("en"),
  keepRecordings: z.boolean().default(false),
  recordingsRetentionDays: z
    .number()
    .refine((d): d is DictationRecordingRetentionDays =>
      (DICTATION_RECORDING_RETENTION_DAYS as readonly number[]).includes(d),
    )
    .default(DEFAULT_DICTATION_SETTINGS.recordingsRetentionDays),
  inputDeviceId: z.string().max(256).nullable().default(null),
  inputDeviceLabel: z.string().max(256).nullable().default(null),
  inputDeviceGroupId: z.string().max(256).nullable().default(null),
  vocabulary: z
    .array(z.string().max(DICTATION_TERM_MAX))
    .max(DICTATION_VOCABULARY_MAX)
    .default([...DEFAULT_DICTATION_SETTINGS.vocabulary]),
  projectVocabulary: z
    .record(
      z.string().max(64),
      z.array(z.string().max(DICTATION_TERM_MAX)).max(DICTATION_VOCABULARY_MAX),
    )
    .refine((r) => Object.keys(r).length <= 500, "too many projects")
    .default({}),
  vocabularyBoost: z.number().min(0.5).max(10).default(DEFAULT_DICTATION_SETTINGS.vocabularyBoost),
  spokenPunctuation: z.boolean().default(true),
});

export const settingsSchema = z.object({
  defaultIde: ideTypeSchema.default("vscode"),
  customIdePath: z.string().nullable().default(null),
  theme: z.enum(["dark", "dark-black", "light", "system"]).default("dark"),
  agentClis: z.array(agentCliConfigSchema).default([]),
  globalHotkey: z.string().default("CommandOrControl+Shift+E"),
  terminalFontSize: z.number().int().min(8).max(32).default(14),
  terminalFontFamily: z.string().default(DEFAULT_TERMINAL_FONT),
  sendToRunTerminal: z.boolean().default(false),
  sendToSubmitAgent: z.boolean().default(false),
  terminalUrlClick: z.enum(URL_CLICKS).default("exegol"),
  notificationsEnabled: z.boolean().default(true),
  toastsEnabled: z.boolean().default(true),
  saveWorktreeWork: z.boolean().default(true),
  worktreeJanitor: z.boolean().default(true),
  worktreeWarnGb: z.number().int().min(0).max(1000).default(DEFAULT_SETTINGS.worktreeWarnGb),
  keepBrowserCache: z.boolean().default(false),
  idleSuspendHours: z
    .number()
    .refine((h): h is IdleSuspendHours => (IDLE_SUSPEND_HOURS as readonly number[]).includes(h))
    .default(DEFAULT_SETTINGS.idleSuspendHours),
  // Legacy, read only by idleSuspendHoursOf: an old row still parses
  idleSuspendDays: z.number().optional(),
  cliIdleRestartMinutes: z
    .number()
    .refine((m): m is CliIdleRestartMinutes =>
      (CLI_IDLE_RESTART_MINUTES as readonly number[]).includes(m),
    )
    .default(DEFAULT_SETTINGS.cliIdleRestartMinutes),
  stuckTurnAlertMinutes: z
    .number()
    .int()
    .refine((m) => m === 0 || (m >= STUCK_TURN_MIN && m <= STUCK_TURN_MAX))
    .default(DEFAULT_SETTINGS.stuckTurnAlertMinutes),
  sessionMemoryAlertGb: z
    .number()
    .refine((g): g is SessionMemoryAlertGb =>
      (SESSION_MEMORY_ALERT_GB as readonly number[]).includes(g),
    )
    .default(DEFAULT_SETTINGS.sessionMemoryAlertGb),
  sessionCpuAlertPercent: z
    .number()
    .refine((p): p is SessionCpuAlertPercent =>
      (SESSION_CPU_ALERT_PERCENT as readonly number[]).includes(p),
    )
    .default(DEFAULT_SETTINGS.sessionCpuAlertPercent),
  mutedNotificationChannels: z.array(z.string()).default([]),
  projectInterruption: z.record(z.string(), z.enum(INTERRUPTION_LEVELS)).default({}),
  ollamaUrl: z.string().default(DEFAULT_SETTINGS.ollamaUrl),
  ollamaModel: z.string().default(DEFAULT_SETTINGS.ollamaModel),
  mcpVerboseLogging: z.boolean().default(false),
  statusBarWidgets: z
    .array(
      z.object({
        id: z.string().regex(/^[a-z][a-z-]{0,39}$/),
        on: z.boolean(),
        bar: z.enum(["footer", "header"]).optional(),
        slot: z.enum(["left", "center", "right"]),
        mode: z.enum(["percent", "values"]).optional(),
      }),
    )
    .max(50)
    .default([]),
  dictation: dictationSettingsSchema.default(DEFAULT_DICTATION_SETTINGS),
});

export type SettingsSchema = z.infer<typeof settingsSchema>;

/** What an edit sends: only its keys. Zod 4's `.partial()` fills in every default, so changing one
 *  setting would reset the rest */
export const settingsUpdateSchema = z.object(
  Object.fromEntries(
    Object.entries(settingsSchema.shape).map(([key, field]) => [
      key,
      (field instanceof z.ZodDefault ? field.unwrap() : field).optional(),
    ]),
  ),
) as unknown as z.ZodType<Partial<SettingsSchema>, Partial<SettingsSchema>>;
