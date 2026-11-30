import {
  type AgentCliType,
  atInboxTurnLimit,
  INBOX_BODY_MAX,
  INBOX_RESOLUTION_MAX,
  INBOX_TURN_LIMIT,
  type InboxCloseStatus,
  type InboxMessage,
  type InboxThread,
  inboxCloseWaitsOn,
  inboxProjectOf,
  isInboxClosed,
} from "@exegol/shared";
import { Button, cn } from "@exegol/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useColabs } from "../../../hooks/use-inbox";
import { useLaunchableProviders } from "../../../hooks/use-providers";
import { useProjects } from "../../../hooks/use-trpc";
import { useGitHubOverview } from "../../../hooks/use-trpc-github";
import { startInNewTab, takesPrompt } from "../../../lib/github-handoff";
import { sessionsInRepoFirst, sessionsOfNamedRepo } from "../../../lib/github-repos";
import { openInBrowser } from "../../../lib/open-in-browser";
import { plural } from "../../../lib/plural";
import { isOpenSession } from "../../../lib/sidebar-views";
import { trpcInvoke } from "../../../lib/trpc-client";
import { useAgentStore } from "../../../stores/agents";
import { toastError, useToastStore } from "../../../stores/toasts";
import { INPUT_CLASS, PICKER_CLASS, PICKER_LABEL_CLASS } from "../../agents/SpawnOptions";
import type { ProjectMeta } from "../../common/ProjectChip";
import { groupTargets, type SendTarget, sendLabel } from "../../terminal/send-targets";
import { useCliSessionNames } from "../../terminal/use-send-to";
import { inboxPlace, nameOf } from "../inbox-place";
import { InboxForSession } from "./InboxForSession";
import { InboxMessages } from "./InboxMessages";
import { InboxMoreActions, useThreadAct } from "./InboxMoreActions";

interface ThreadData {
  thread: InboxThread;
  messages: InboxMessage[];
  refs: InboxThread[];
}

/** Every action here names the thread */
function SendToSession({
  thread,
  repo,
  homeProject,
}: {
  thread: InboxThread;
  repo: string | null;
  homeProject: string | null;
}) {
  const colabs = useColabs();
  // A colab thread goes to a session in any member project, its own project first
  const projectId = inboxProjectOf(thread);
  const members =
    thread.scope === "colab"
      ? new Set(colabs.find((c) => c.id === thread.scopeId)?.members.map((m) => m.projectId))
      : null;
  const sessions = useAgentStore(
    useShallow((s) =>
      Object.values(s.agents).filter(
        (a) =>
          isOpenSession(a) &&
          (members ? members.has(a.projectId) : !projectId || a.projectId === projectId),
      ),
    ),
  );
  const { busy, act } = useThreadAct(thread.id);
  const tabProject = projectId ?? homeProject;
  const clis = useLaunchableProviders().filter(takesPrompt);
  const { data: overview } = useGitHubOverview(repo ? projectId : null);
  const ordered = sessionsInRepoFirst(sessions, sessionsOfNamedRepo(overview?.repos ?? [], repo));
  const { data: projects = [] } = useProjects();
  const groups = groupTargets(ordered, new Map(projects.map((p) => [p.id, p.name])));
  const cliNames = useCliSessionNames(groups);
  const several = groups.length > 1;

  const startInTab = async (cliType: AgentCliType) => {
    if (!tabProject) return;
    const started = await act<{ prompt: string; branch: string; useWorktree: boolean }>(
      "inbox.startSession",
      { projectId: tabProject },
    );
    if (!started) return;
    const { prompt, branch, useWorktree } = started.value;
    await startInNewTab(tabProject, cliType, {
      taskDescription: prompt,
      useWorktree,
      branchName: branch,
    }).catch(toastError(`${thread.id}: session not started`));
  };

  const send = async (target: SendTarget, label: string) => {
    const sent = await act<{ delivered: boolean }>("inbox.sendToSession", {
      agentId: target.id,
    });
    if (!sent) return;
    const { delivered } = sent.value;
    useToastStore.getState().addToast({
      type: "info",
      title: `${thread.id} ${delivered ? "sent to" : "queued for"} ${label}`,
    });
  };

  const targets = groups.flatMap((g) => g.targets.map((target) => ({ target, group: g })));
  const run = (value: string) => {
    const hit = targets.find(({ target }) => target.id === value);
    if (hit) {
      const name = sendLabel(hit.target, cliNames[hit.target.id]);
      void send(hit.target, several ? `${name} · ${hit.group.projectName}` : name);
    } else if (value) void startInTab(value as AgentCliType);
  };

  return (
    <label className={PICKER_LABEL_CLASS} title="Pastes the thread into that session now">
      Send to
      <select
        value=""
        disabled={busy}
        onChange={(e) => run(e.target.value)}
        className={PICKER_CLASS}
      >
        <option value="">{groups.length > 0 ? "Pick a session" : "No open session here"}</option>
        {groups.map((group) => (
          <optgroup key={group.projectId} label={group.projectName}>
            {group.targets.map((target) => (
              <option key={target.id} value={target.id}>
                {sendLabel(target, cliNames[target.id])}
              </option>
            ))}
          </optgroup>
        ))}
        {tabProject && (
          <optgroup label="A new tab with">
            {clis.map((cli) => (
              <option key={cli.id} value={cli.id}>
                {cli.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </label>
  );
}

function Actions({
  thread,
  repo,
  homeProject,
  projectMeta,
}: {
  thread: InboxThread;
  repo: string | null;
  homeProject: string | null;
  projectMeta: ReadonlyMap<string, ProjectMeta>;
}) {
  const { busy, act } = useThreadAct(thread.id);
  const [reply, setReply] = useState("");
  const [line, setLine] = useState("");
  const [closing, setClosing] = useState(false);
  const atLimit = atInboxTurnLimit(thread);
  const forProject = inboxProjectOf(thread);
  const named = (ids: string[]) => ids.map((id) => nameOf(projectMeta, id)).join(", ");
  const sendReply = async () => {
    if (await act("inbox.reply", { body: reply })) setReply("");
  };
  const closeAs = (status: InboxCloseStatus, resolution = line) =>
    act("inbox.close", { status, resolution });

  return (
    <footer className="flex flex-col gap-1.5 border-t border-border p-2">
      {thread.closing && (
        <ThreadNotice tone="text-warning">
          <span className="min-w-0 flex-1">
            Close proposed ({thread.closing}): {thread.closingLine}. Agreed:{" "}
            {named(thread.closingBy)}. Waits for: {named(inboxCloseWaitsOn(thread))}.
          </span>
          <Button
            size="sm"
            disabled={busy}
            onClick={() => thread.closing && void closeAs(thread.closing, "")}
          >
            Confirm
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void act("inbox.keepOpen", {})}
          >
            Keep open
          </Button>
        </ThreadNotice>
      )}
      {atLimit ? (
        <ThreadNotice tone="text-warning">
          <span className="min-w-0 flex-1">
            {INBOX_TURN_LIMIT} agent messages in a row: reply to go on, close it or give one last
            turn.
          </span>
          <Button size="sm" disabled={busy} onClick={() => void act("inbox.lastTurn", {})}>
            One last turn
          </Button>
        </ThreadNotice>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {forProject && <InboxForSession thread={thread} projectId={forProject} />}
        {!atLimit && <SendToSession thread={thread} repo={repo} homeProject={homeProject} />}
      </div>
      <div className="flex items-end gap-1.5">
        <textarea
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          rows={reply.includes("\n") ? 3 : 1}
          maxLength={INBOX_BODY_MAX}
          placeholder="Reply, read when a session opens the thread"
          className={cn(INPUT_CLASS, "min-w-0 flex-1 resize-none")}
        />
        <Button size="sm" disabled={busy || !reply.trim()} onClick={() => void sendReply()}>
          Reply
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-pressed={closing}
          onClick={() => setClosing(!closing)}
        >
          Close
        </Button>
      </div>
      {closing && (
        <div className="flex items-center gap-1.5">
          <input
            // biome-ignore lint/a11y/noAutofocus: opened by the Close button to type the line
            autoFocus
            value={line}
            onChange={(e) => setLine(e.target.value)}
            maxLength={INBOX_RESOLUTION_MAX}
            placeholder="One line on how it ended"
            className={cn(INPUT_CLASS, "min-w-0 flex-1")}
          />
          <Button
            size="sm"
            disabled={busy || !line.trim()}
            onClick={() => void closeAs("resolved")}
          >
            Resolve
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy || !line.trim()}
            onClick={() => void closeAs("dismissed")}
          >
            Dismiss
          </Button>
        </div>
      )}
    </footer>
  );
}

const ThreadNotice = ({ tone, children }: { tone: string; children: React.ReactNode }) => (
  <div className={cn("flex items-center gap-2 text-xs", tone)}>{children}</div>
);

/** How it ended, and the person's way back: a session never reopens one */
function ClosedLine({ thread }: { thread: InboxThread }) {
  const { busy, act } = useThreadAct(thread.id);
  return (
    <ThreadNotice tone="text-text-secondary">
      <p className="min-w-0 flex-1">
        {thread.status} on {new Date(thread.lastActivityAt * 1000).toLocaleDateString()}:{" "}
        {thread.resolution}
      </p>
      <Button
        size="sm"
        variant="ghost"
        disabled={busy}
        onClick={() => void act("inbox.reopen", {})}
      >
        Reopen
      </Button>
    </ThreadNotice>
  );
}

export function InboxThreadView({
  id,
  projectMeta,
  homeProject = null,
  onOpen,
}: {
  id: string;
  projectMeta: ReadonlyMap<string, ProjectMeta>;
  /** Where New tab starts a personal thread, which belongs to no project */
  homeProject?: string | null;
  onOpen: (id: string) => void;
}) {
  const { data } = useQuery({
    queryKey: ["inbox", "thread", id],
    queryFn: () => trpcInvoke<ThreadData>("inbox.get", { id }),
  });
  if (!data) return null;
  const { thread, messages, refs } = data;
  const closed = isInboxClosed(thread.status);
  const url = thread.url;

  return (
    <div className="flex max-h-full min-h-0 flex-col">
      <header className="border-b border-border px-3 py-2">
        <h3 className="truncate text-xs font-semibold text-text-primary">{thread.title}</h3>
        <p className="truncate text-[10px] text-text-muted">
          {thread.id}, {inboxPlace(thread, projectMeta)}, {plural(thread.lastSeq, "message")},{" "}
          {thread.agentTurns} of {INBOX_TURN_LIMIT} agent messages in a row
        </p>
        {url && (
          <button
            type="button"
            onClick={() => openInBrowser(url)}
            className="block max-w-full truncate text-[10px] text-accent hover:underline"
          >
            {url}
          </button>
        )}
        {thread.forwardedFrom && (
          <button
            type="button"
            onClick={() => thread.forwardedFrom && onOpen(thread.forwardedFrom)}
            className="block max-w-full truncate text-[10px] text-text-secondary hover:underline"
          >
            Forwarded from {thread.forwardedFrom}
          </button>
        )}
        {refs.map((ref) => (
          <button
            key={ref.id}
            type="button"
            onClick={() => onOpen(ref.id)}
            className="block max-w-full truncate text-[10px] text-text-secondary hover:underline"
          >
            {ref.id} {ref.title}: {ref.resolution ?? ref.status}
          </button>
        ))}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <InboxMessages key={thread.id} messages={messages}>
          {closed && <ClosedLine thread={thread} />}
        </InboxMessages>
      </div>
      <InboxMoreActions
        thread={thread}
        lastBody={messages.at(-1)?.body ?? ""}
        projectMeta={projectMeta}
        onOpen={onOpen}
      />
      {!closed && (
        <Actions
          thread={thread}
          repo={messages[0]?.repo ?? null}
          homeProject={homeProject}
          projectMeta={projectMeta}
        />
      )}
    </div>
  );
}
