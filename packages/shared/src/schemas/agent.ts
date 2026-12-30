import { z } from "zod";
import { AGENT_ACCESS_MODES, AGENT_CLI_TYPES, AGENT_STATUSES } from "../types/agent";
import { MODEL_ID_PATTERN } from "../types/agent-models";

export const agentCliTypeSchema = z.enum(AGENT_CLI_TYPES);
export const agentStatusSchema = z.enum(AGENT_STATUSES);
export const agentAccessModeSchema = z.enum(AGENT_ACCESS_MODES);

export const agentSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  worktreeId: z.string().nullable(),
  branchName: z.string().nullable().optional(),
  cliType: agentCliTypeSchema,
  status: agentStatusSchema,
  taskDescription: z.string().min(1, "Task description is required"),
  currentStep: z.string().nullable(),
  pid: z.number().int().positive().nullable(),
  startedAt: z.number().nullable(),
  stoppedAt: z.number().nullable(),
  accessMode: agentAccessModeSchema.optional(),
});

export const agentCreateSchema = z.object({
  projectId: z.string().min(1),
  cliType: agentCliTypeSchema,
  /** Optional on the way IN — a launch can be just "say hello". `createAgent`
   *  fills a label so no agent is nameless in the UI; the stored row is never
   *  blank, which is why `agentSchema` still requires it. */
  taskDescription: z.string().optional(),
  useWorktree: z.boolean().optional(),
  branchName: z.string().optional(),
  skillNames: z.array(z.string()).optional(),
  cwdOverride: z.string().optional(),
  /** T66: Resume a previous session (appends provider's resumeFlag to command) */
  resumeSession: z.boolean().optional(),
  /** T101: ID of the agent whose claude_session_id should be used for --resume */
  resumeFromAgentId: z.string().optional(),
  /** The task stays on the row but is not sent: it already ran in a conversation that is gone */
  skipTask: z.boolean().optional(),
  /** A Claude Code session from its own store (picked by name or title): `--resume <id>` */
  resumeLocalSessionId: z
    .string()
    .regex(/^[\w-]{8,64}$/)
    .optional(),
  /** T58: read = explore-only, write = full access (default), plan = analysis-only */
  accessMode: agentAccessModeSchema.optional(),
  /** T161: per-launch override of the provider's YOLO setting. Undefined keeps
   *  whatever Settings > CLIs has configured. */
  yolo: z.boolean().optional(),
  /** T177: branch/ref the worktree is cut from. Undefined means the repo's HEAD. */
  baseBranch: z.string().optional(),
  /** A repo inside the project to cut the worktree from. Undefined means the project root. */
  worktreeRepo: z.string().optional(),
  /** Model for this launch, passed the way MODEL_LAUNCH says for its CLI */
  model: z.string().regex(MODEL_ID_PATTERN).optional(),
  /** Role models for this launch, keyed by MODEL_ROLES id */
  modelRoles: z
    .record(z.string().regex(/^[a-z]{1,20}$/), z.string().regex(MODEL_ID_PATTERN))
    .optional(),
  /** The session's name (alias); empty picks a codename */
  name: z.string().trim().max(40).optional(),
});

export type AgentSchema = z.infer<typeof agentSchema>;
export type AgentCreateSchema = z.infer<typeof agentCreateSchema>;
