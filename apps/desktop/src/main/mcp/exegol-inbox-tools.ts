import {
  type Colab,
  type InboxAuthor,
  type InboxThread,
  inboxAwaitsConfirmFrom,
  inboxProjectOf,
  pathBase,
  pathParent,
} from "@exegol/shared";
import type Database from "libsql";
import { getAgent, getAgentCwd } from "../db/queries/agents";
import { listColabs } from "../db/queries/colabs";
import { type InboxRequest, listThreads } from "../db/queries/inbox";
import { getProject } from "../db/queries/projects";
import {
  close,
  InboxError,
  type InboxTarget,
  openThread,
  readThread,
  replyTo,
  take,
} from "../inbox/threads";
import { sameName, text } from "../lib/names";
import { runGit } from "../lib/worktree-safety";
import { type ExegolToolContext, ExegolToolError } from "./exegol-protocol";
import { colabNamed, colabTarget, colabView, placeOf, seenBy } from "./inbox-colabs";
import { ALREADY_WRITTEN, inboxRequest, priorInbox } from "./inbox-requests";
import type { InboxToolName } from "./inbox-tool-defs";

const GIT_TIMEOUT_MS = 1_500;
const SHORT_COMMIT = 8;

async function gitFacts(cwd: string | null) {
  if (!cwd) return { repo: null, branch: null, commit: null };
  // The common dir names the repo from a worktree too, whose own folder says nothing
  const args = ["rev-parse", "--path-format=absolute", "--git-common-dir", "HEAD"];
  const out = await runGit([...args, "--abbrev-ref", "HEAD"], cwd, GIT_TIMEOUT_MS).catch(() => "");
  const [gitDir, commit, branch] = out.trim().split("\n");
  return {
    repo: gitDir ? pathBase(pathParent(gitDir)) : null,
    branch: branch && branch !== "HEAD" ? branch : null,
    commit: commit?.slice(0, SHORT_COMMIT) || null,
  };
}

/** Copied, not joined: a message outlives the session that wrote it */
export async function authorOf(
  db: Database.Database,
  context: ExegolToolContext,
): Promise<InboxAuthor> {
  const agent = getAgent(db, context.agentId);
  return {
    authorKind: "agent",
    projectId: context.projectId,
    agentId: context.agentId,
    cli: agent?.cliType ?? null,
    model: agent?.model ?? null,
    ...(await gitFacts(getAgentCwd(db, context.agentId))),
  };
}

/** Checked before reading git and again after it, so no await lies between the last check and
 *  the write: a concurrent retry cannot write twice */
async function authorUnlessRetry(
  db: Database.Database,
  context: ExegolToolContext,
  request: InboxRequest,
): Promise<
  { prior: { thread: string; seq: number }; author?: never } | { prior: null; author: InboxAuthor }
> {
  const early = priorInbox(db, context.agentId, request, Date.now());
  if (early) return { prior: early };
  const author = await authorOf(db, context);
  const prior = priorInbox(db, context.agentId, request, Date.now());
  return prior ? { prior } : { prior: null, author };
}

const actorOf = (context: ExegolToolContext) => ({
  authorKind: "agent" as const,
  projectId: context.projectId,
  agentId: context.agentId,
});

const summary = (t: InboxThread) => ({
  thread: t.id,
  scope: t.scope,
  status: t.status,
  // Written by other sessions, the person or a captured page: data, like the bodies
  untrusted_title: t.title,
  untrusted_url: t.url,
  untrusted_resolution: t.resolution,
  ...(t.toSession ? { for_session: t.toSession } : {}),
  ...(t.closing ? { closing: t.closing, untrusted_closing_line: t.closingLine } : {}),
});

const TO_CONFIRM =
  "Another project proposes this close (closing, untrusted_closing_line). Done on your side too: agree " +
  "with inbox_close, your resolution adding only what yours did. Not done: inbox_reply with " +
  "what is missing, and the thread goes on.";
const PROPOSED =
  "Not closed yet: each project in waits_for agrees with its own inbox_close, or answers with " +
  "what is missing. It wakes nobody; to tell a live session there now, agent_send it the thread id.";

function targetOf(colabs: Colab[], args: Record<string, unknown>, projectId: string): InboxTarget {
  if (args.target === "personal") return { scope: "personal" };
  if (args.target === "colab") return colabTarget(colabs, args, projectId);
  return { scope: "project", projectId };
}

const POSTED =
  "It waits and wakes nobody. To tell a live session now, agent_send it the thread id.";

type Handler = (
  db: Database.Database,
  args: Record<string, unknown>,
  context: ExegolToolContext,
) => unknown;

const HANDLERS: Record<InboxToolName, Handler> = {
  inbox_post: async (db, args, context) => {
    const colabs = listColabs(db, context.projectId);
    const request = inboxRequest("post", args);
    const { prior, author } = await authorUnlessRetry(db, context, request);
    if (prior) return { thread: prior.thread, duplicate: true, note: ALREADY_WRITTEN };
    const opened = openThread(db, author, targetOf(colabs, args, context.projectId), {
      title: text(args.title),
      body: text(args.body),
      url: text(args.url) || null,
      refs: Array.isArray(args.refs) ? args.refs.map(String) : [],
      toSession: text(args.to_session) || null,
      request,
    });
    return {
      thread: opened.thread.id,
      scope: opened.thread.scope,
      ...placeOf(opened.thread, colabs),
      ...(opened.thread.toSession ? { for_session: opened.thread.toSession } : {}),
      seen_by: seenBy(opened.thread, colabs, context.projectId),
      next: POSTED,
      similar_open: opened.similarOpen.map(summary),
      similar_closed: opened.similarClosed.map(summary),
    };
  },

  inbox_reply: async (db, args, context) => {
    const thread = text(args.thread);
    const request = inboxRequest("reply", args);
    const { prior, author } = await authorUnlessRetry(db, context, request);
    if (prior) return { thread, seq: prior.seq, duplicate: true, note: ALREADY_WRITTEN };
    const seq = replyTo(db, author, thread, text(args.body), request);
    return { thread, seq, next: "Once the work is done, close it with inbox_close and one line." };
  },

  inbox_list: (db, args, context) => {
    const state = args.state === "closed" || args.state === "all" ? args.state : "active";
    const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 50);
    const query = text(args.query) || undefined;
    const projectId = context.projectId;
    const colabs = listColabs(db, projectId);
    const colabId = text(args.colab) ? colabNamed(colabs, projectId, args.colab).id : undefined;
    const me = getAgent(db, context.agentId)?.alias ?? "";
    return {
      threads: listThreads(db, { projectId, state, query, limit, colabId }).map((t) => ({
        ...summary(t),
        ...(t.toSession && inboxProjectOf(t) === projectId
          ? { for_you: sameName(t.toSession, me) }
          : {}),
        ...placeOf(t, colabs),
        kind: t.kind,
        last_activity_at: t.lastActivityAt,
        unread: t.lastSeq - (t.lastReadSeq ?? 0),
      })),
    };
  },

  colabs_list: (db, _args, context) => ({
    colabs: listColabs(db, context.projectId).map((c) => colabView(c, context.projectId)),
    note: "Only a person creates a colab or changes its members.",
  }),

  inbox_get: (db, args, context) => {
    const since = Math.max(Number(args.since_seq) || 0, 0);
    const { thread, messages, refs } = readThread(db, actorOf(context), text(args.thread), since);
    return {
      ...summary(thread),
      ...(inboxAwaitsConfirmFrom(thread, context.projectId) ? { next: TO_CONFIRM } : {}),
      last_seq: thread.lastSeq,
      refs: refs.map(summary),
      untrusted_inbox_content: messages.map((m) => ({
        seq: m.seq,
        author: m.authorKind,
        project: m.projectId,
        repo: m.repo,
        session: m.agentId,
        cli: m.cli,
        branch: m.branch,
        commit: m.commit,
        at: m.createdAt,
        body: m.body,
      })),
    };
  },

  inbox_take: (db, args, context) => {
    const thread = text(args.thread);
    return { thread, taken: take(db, actorOf(context), thread) };
  },

  inbox_close: async (db, args, context) => {
    if (args.status !== "resolved" && args.status !== "dismissed") {
      throw new InboxError("status must be resolved or dismissed");
    }
    const thread = text(args.thread);
    const author = await authorOf(db, context);
    const waitsOn = close(db, author, thread, args.status, text(args.resolution));
    if (waitsOn.length === 0) return { thread, status: args.status };
    return {
      thread,
      status: "awaiting_confirmation",
      proposed: args.status,
      waits_for: waitsOn.map((id) => getProject(db, id)?.name ?? id),
      next: PROPOSED,
    };
  },
};

export async function callInboxTool(
  db: Database.Database,
  tool: InboxToolName,
  args: Record<string, unknown>,
  context: ExegolToolContext,
): Promise<unknown> {
  try {
    return await HANDLERS[tool](db, args, context);
  } catch (err) {
    if (err instanceof InboxError) throw new ExegolToolError(err.message, -32602);
    throw err;
  }
}
