/** T145: the Exegol MCP tool handlers. Identity and access rules: exegol-identity.ts */

import { resolve } from "node:path";
import { acceptsFollowUps, otherCliName } from "@exegol/shared";
import type Database from "libsql";
import { HOLD_NOTE } from "../agents/agent-message-queue";
import {
  AgentMessagingError,
  assertReachable,
  cancelQueuedMessage,
  checkAgentMessages,
  getMessageDeliveryState,
  noteAgentHasLink,
  resolveTargetAgent,
  sendAgentMessage,
} from "../agents/agent-messaging";
import { messageHistory } from "../agents/message-history";
import { callBrowserTool, isBrowserTool } from "../browser/agent-browser-tools";
import { commanderAutonomy, isCommander } from "../commander/home";
import { recorded } from "../commander/log";
import { callCommanderTool, projectNamed } from "../commander/tools";
import { getProject } from "../db/queries";
import {
  AGENT_LINK_ROLES,
  type AgentLinkRole,
  createAgentLink,
  reverseLinkExists,
} from "../db/queries/agent-links";
import { getAgent, listActiveAgents } from "../db/queries/agents";
import { claimPaths, listProjectClaims, releasePaths } from "../db/queries/path-claims";
import { getWorktreeByAgentId } from "../db/queries/worktrees";
import { callGenUiTool } from "../gen-ui/tools";
import { trackTask } from "../lib/main-stalls";
import { sameName, text } from "../lib/names";
import { requestIdOf } from "../lib/request-idempotency";
import { isPathInside, realpathSafeSync } from "../security/path-guard";
import { isCommanderTool } from "./commander-tool-defs";
import { callInboxTool } from "./exegol-inbox-tools";
import { callNotesTool } from "./exegol-notes-tools";
import { type ExegolToolContext, ExegolToolError, type ExegolToolName } from "./exegol-protocol";
import { EXEGOL_TOOL_NAMES, NON_WRITE_TOOLS } from "./exegol-tool-defs";
import { isGenUiTool } from "./gen-ui-tool-defs";
import { isInboxTool } from "./inbox-tool-defs";
import { isNotesTool } from "./notes-tool-defs";
import { toolArguments } from "./tool-arguments";

export { ExegolToolError };

function requireWriteAccess(tool: ExegolToolName, context: ExegolToolContext): void {
  if (NON_WRITE_TOOLS.has(tool)) return;
  if (context.accessMode !== "write") {
    throw new ExegolToolError(
      `Tool "${tool}" requires write access (agent is in "${context.accessMode}" mode)`,
      -32001,
    );
  }
}

type Listed = ReturnType<typeof listActiveAgents>;

function agentsAsked(others: Listed, args: Record<string, unknown>, projectId: string): Listed {
  const wanted = text(args.project).trim();
  if (!wanted) {
    return args.all_projects === true ? others : others.filter((a) => a.projectId === projectId);
  }
  const listed = others.filter((a) => sameName(a.projectName, wanted));
  if (listed.length > 0) return listed;
  const names = [...new Set(others.map((a) => a.projectName))].join(", ") || "none";
  throw new ExegolToolError(
    `No live agent in a project named ${JSON.stringify(wanted)}. With live agents: ${names}`,
    -32602,
  );
}

/** Also the caller's OWN identity: agents did not know their session name */
function handleAgentsList(
  db: Database.Database,
  args: Record<string, unknown>,
  context: ExegolToolContext,
) {
  const all = listActiveAgents(db);
  const me = all.find((a) => a.id === context.agentId);
  const others = all.filter((a) => a.id !== context.agentId && acceptsFollowUps(a));
  const listed = agentsAsked(others, args, context.projectId);
  // Shape is a CONTRACT: `self` and `agents` are always present, so a client
  // can destructure without guarding (a caller crashed when an early response
  // omitted `self` — Juanito, 2026-08-13).
  return {
    self: {
      id: context.agentId,
      name: me?.alias ?? null,
      cli_name: me ? otherCliName(me) : null,
      note: "This is YOU. Sign messages with this name; others reach you via agent_send with it. Your id does not change for the rest of this session; the name changes only if the person renames you.",
    },
    agents: listed.map((a) => ({
      id: a.id,
      name: a.alias ?? null,
      cli_name: otherCliName(a),
      provider: a.cliType,
      project: a.projectName,
      status: a.status,
      task: a.taskDescription.slice(0, 120),
    })),
    inOtherProjects: others.length - listed.length,
  };
}

/** T157: sender identity comes from context (token-derived) — never from args. */
function handleAgentSend(
  db: Database.Database,
  args: Record<string, unknown>,
  context: ExegolToolContext,
) {
  // `target` (name or id) is canonical; `target_id` accepted for compatibility.
  const targetId = String(args.target ?? "");
  const message = String(args.message ?? "");
  if (!targetId) throw new ExegolToolError("agent_send requires target (name or id)", -32602);
  if (isCommander(db, context) && commanderAutonomy(db) === "ask") {
    throw new ExegolToolError(
      "The person set you to ask first: show them the message and the session it is for, and let them send it.",
      -32010,
    );
  }
  const result = sendAgentMessage(db, {
    fromAgentId: context.agentId,
    toAgentId: targetId,
    text: message,
    expectsReply: args.expects_reply !== false,
    clientKey: requestIdOf(args.request_id ?? args.message_id) ?? undefined,
    inReplyTo: typeof args.in_reply_to === "string" ? args.in_reply_to : undefined,
  });
  const held = result.delivered
    ? undefined
    : getMessageDeliveryState(db, result.messageId, context.agentId).heldBy;
  return {
    messageId: result.messageId,
    status: result.delivered ? "delivered" : "queued_for_next_turn_boundary",
    ...(held ? { held_by: HOLD_NOTE[held] } : {}),
    ...(result.duplicate
      ? { duplicate: true, note: "Already sent earlier with this request_id — not re-sent." }
      : {}),
  };
}

/** T165: make delivery observable, so an ambiguous timeout isn't guessed at. */
function handleMessageStatus(
  db: Database.Database,
  args: Record<string, unknown>,
  context: ExegolToolContext,
) {
  const messageId = String(args.message_id ?? "");
  if (!messageId) throw new ExegolToolError("message_status requires message_id", -32602);
  const { heldBy, ...state } = getMessageDeliveryState(db, messageId, context.agentId);
  return heldBy ? { ...state, held_by: HOLD_NOTE[heldBy] } : state;
}

/** T172: a queued message is still ours — withdrawing it beats sending a
 *  correction and hoping both are read in order. */
function handleMessageCancel(
  db: Database.Database,
  args: Record<string, unknown>,
  context: ExegolToolContext,
) {
  const messageId = String(args.message_id ?? "");
  if (!messageId) throw new ExegolToolError("message_cancel requires message_id", -32602);
  return cancelQueuedMessage(db, messageId, context.agentId);
}

// ─── T172: path claims ───────────────────────────────────────────────────────

/** Claims are stored absolute so agents in separate worktrees never collide;
 *  agents think in paths relative to where they are working. */
function resolveAgentPaths(
  db: Database.Database,
  context: ExegolToolContext,
  raw: unknown,
): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new ExegolToolError("paths must be a non-empty array of files or directories", -32602);
  }
  const worktree = getWorktreeByAgentId(db, context.agentId);
  const project = getProject(db, context.projectId);
  // Stored through realpath so a claim and the guard's later question are the
  // same string. Without it a project under a symlinked path (macOS /tmp, a
  // ~/code symlink) has no enforcement at all, and nothing says so.
  const rawBase = worktree?.path ?? project?.path;
  // Checked BEFORE resolving: realpath of "" is the main process's own cwd, so
  // resolving first would silently anchor every claim there instead of failing.
  if (!rawBase) throw new ExegolToolError("cannot resolve this agent's working directory", -32603);
  const base = realpathSafeSync(rawBase);
  return raw.map((p) => {
    const path = String(p).trim();
    if (!path) throw new ExegolToolError("paths must not contain empty entries", -32602);
    // Normalize away trailing slashes and ".." so `src/` and `src` are one
    // claim — then refuse anything that escaped: `../..` resolves above the
    // project and, under the prefix rule, would overlap every path in it.
    const resolved = realpathSafeSync(resolve(base, path));
    if (resolved !== base && !isPathInside(base, resolved)) {
      throw new ExegolToolError(`path is outside your working directory: ${path}`, -32602);
    }
    if (resolved === base) {
      throw new ExegolToolError(
        "claiming the whole working directory would lock out every other session — claim the files or directories you will actually edit",
        -32602,
      );
    }
    return resolved;
  });
}

function handleClaimPaths(
  db: Database.Database,
  args: Record<string, unknown>,
  context: ExegolToolContext,
) {
  const paths = resolveAgentPaths(db, context, args.paths);
  const result = claimPaths(db, {
    agentId: context.agentId,
    projectId: context.projectId,
    paths,
    note: typeof args.note === "string" ? args.note.slice(0, 300) : null,
  });
  const enforcement = describeEnforcement(db, context);
  if (result.conflicts.length > 0) {
    return {
      granted: false,
      conflicts: result.conflicts.map((c) => ({
        path: c.path,
        heldBy: c.heldByName ?? c.heldBy,
        note: c.note,
      })),
      hint: "Nothing was claimed. Pick different files, or message the holder with agent_send to agree who takes what.",
      ...enforcement,
    };
  }
  return { granted: true, paths: result.granted, ...enforcement };
}

/**
 * Who this claim can actually stop. Enforcement needs a per-session hook file,
 * which only claude-code has — for every other provider a claim is a signal the
 * sibling has to choose to read. Saying "so two agents never write the same
 * file" without this would have an agent trusting a lock three of its four
 * siblings walk straight through.
 */
function describeEnforcement(db: Database.Database, context: ExegolToolContext) {
  const others = listActiveAgents(db).filter(
    (a) => a.id !== context.agentId && a.projectId === context.projectId,
  );
  const label = (a: (typeof others)[number]) => `${a.alias ?? a.id} (${a.cliType})`;
  const enforcedAgainst = others.filter((a) => a.cliType === "claude-code").map(label);
  const advisoryFor = others.filter((a) => a.cliType !== "claude-code").map(label);
  if (advisoryFor.length === 0) return { enforcedAgainst };
  return {
    enforcedAgainst,
    advisoryFor,
    hint:
      "Exegol blocks file-editing tools for the enforced sessions. The others only see " +
      "your claim if they call list_claims — tell them with agent_send if it matters.",
  };
}

function handleReleasePaths(
  db: Database.Database,
  args: Record<string, unknown>,
  context: ExegolToolContext,
) {
  // An empty array means the same as omitting it — the description promises
  // "omit `paths` to release everything", and a caller passing [] means that.
  const requested = Array.isArray(args.paths) && args.paths.length === 0 ? undefined : args.paths;
  const paths = requested === undefined ? undefined : resolveAgentPaths(db, context, requested);
  return releasePaths(db, context.agentId, paths);
}

function handleListClaims(db: Database.Database, context: ExegolToolContext) {
  return {
    ...describeEnforcement(db, context),
    claims: listProjectClaims(db, context.projectId).map((c) => ({
      path: c.path,
      heldBy: c.heldByName ?? c.agentId,
      isYours: c.agentId === context.agentId,
      note: c.note,
    })),
  };
}

/** T162: register an Exegol-enforced link FROM the caller (identity from token). */
function handleAgentLink(
  db: Database.Database,
  args: Record<string, unknown>,
  context: ExegolToolContext,
) {
  const targetRaw = String(args.target ?? "");
  if (!targetRaw) throw new ExegolToolError("agent_link requires target (name or id)", -32602);
  const role = (AGENT_LINK_ROLES as readonly string[]).includes(String(args.role))
    ? (String(args.role) as AgentLinkRole)
    : "notify";
  const target = resolveTargetAgent(db, targetRaw);
  if (target.id === context.agentId) {
    throw new ExegolToolError("cannot link to yourself", -32602);
  }
  assertReachable(target);
  const once = args.once !== false;
  // Cycle guard: a recurring (once:false) link whose reverse already exists is
  // a perpetual A↔B notify machine (simplify A7). One-shots are self-limiting.
  if (!once && reverseLinkExists(db, context.agentId, target.id)) {
    throw new ExegolToolError(
      "a recurring link in the reverse direction already exists — would loop forever",
      -32015,
    );
  }
  const link = createAgentLink(db, {
    fromAgentId: context.agentId,
    toAgentId: target.id,
    role,
    note: typeof args.note === "string" ? args.note.slice(0, 500) : null,
    once,
  });
  noteAgentHasLink(context.agentId);
  return {
    linkId: link.id,
    firesWhen: "your current turn ends",
    target: target.alias ?? target.id,
    role: link.role,
    once: link.once,
  };
}

/** Dispatch a tool call, enforcing access-mode gating before running the handler. */
export async function callExegolTool(
  db: Database.Database,
  tool: string,
  given: unknown,
  context: ExegolToolContext,
): Promise<unknown> {
  if (!(EXEGOL_TOOL_NAMES as readonly string[]).includes(tool)) {
    throw new ExegolToolError(`Unknown tool: ${tool}`, -32601);
  }
  const toolName = tool as ExegolToolName;
  return trackTask(`mcp ${toolName}`, () => runTool(db, toolName, given, context));
}

async function runTool(
  db: Database.Database,
  toolName: ExegolToolName,
  given: unknown,
  context: ExegolToolContext,
): Promise<unknown> {
  requireWriteAccess(toolName, context);
  const args = toolArguments(toolName, given);
  if (isBrowserTool(toolName)) return callBrowserTool(db, toolName, args, context);
  if (isCommander(db, context)) {
    return recorded(db, context.agentId, toolName, args, () =>
      dispatch(db, toolName, args, context, true),
    );
  }
  return dispatch(db, toolName, args, context, false);
}

async function dispatch(
  db: Database.Database,
  toolName: ExegolToolName,
  args: Record<string, unknown>,
  context: ExegolToolContext,
  commander: boolean,
): Promise<unknown> {
  if (isCommanderTool(toolName)) {
    if (!commander) throw new ExegolToolError(`Unknown tool: ${toolName}`, -32601);
    return callCommanderTool(db, toolName, args, context);
  }
  // The Commander acts in the project it names; anyone else's `project` is ignored
  const acting =
    commander && args.project
      ? { ...context, projectId: projectNamed(db, args.project).id }
      : context;
  if (isInboxTool(toolName)) return callInboxTool(db, toolName, args, acting);
  if (isNotesTool(toolName)) return callNotesTool(db, toolName, args, acting);
  if (isGenUiTool(toolName)) return callGenUiTool(db, toolName, args, context);

  // Single translation point: messaging throws AgentMessagingError (its own
  // JSON-RPC codes), which the socket layer surfaces to the agent verbatim.
  try {
    switch (toolName) {
      case "agents_list":
        return handleAgentsList(db, args, context);
      case "agent_send":
        return handleAgentSend(db, args, context);
      case "message_status":
        return handleMessageStatus(db, args, context);
      case "message_cancel":
        return handleMessageCancel(db, args, context);
      case "messages_check":
        return checkAgentMessages(db, context.agentId);
      case "messages_list":
        return messageHistory(db, getAgent(db, context.agentId) ?? { id: context.agentId }, args);
      case "claim_paths":
        return handleClaimPaths(db, args, context);
      case "release_paths":
        return handleReleasePaths(db, args, context);
      case "list_claims":
        return handleListClaims(db, context);
      case "agent_link":
        return handleAgentLink(db, args, context);
    }
  } catch (err) {
    if (err instanceof AgentMessagingError) throw new ExegolToolError(err.message, err.code);
    throw err;
  }
}
