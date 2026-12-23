import { type ResumableSession, SESSION_NAME_MAX } from "@exegol/shared";
import { cn } from "@exegol/ui";
import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { useProject } from "../../hooks/use-trpc";
import { formatTimeAgo } from "../../lib/format";
import {
  localSessionLabel,
  type NamedLocalSession,
  sessionAbout,
  sessionNameDisplay,
} from "../../lib/launch-form";
import { sessionsInFolder } from "../../lib/launcher-sessions";
import { trpcInvoke } from "../../lib/trpc-client";
import { INPUT_CLASS, SpawnChip } from "./SpawnOptions";
import type { SessionChoice } from "./use-spawn-form";

interface LocalSession extends NamedLocalSession {
  endedAt: number | null;
}

const CHIP_COUNT = 5;

/** The project's past sessions with a resume handle, newest first, each with its folder */
export function useResumableSessions(projectId: string | null | undefined) {
  return useQuery({
    queryKey: ["resumableSessions", projectId],
    queryFn: () => trpcInvoke<ResumableSession[]>("agents.listResumable", { projectId, limit: 50 }),
    enabled: !!projectId,
    staleTime: 10_000,
  });
}

/** What each past session is called inside its own CLI, by agent id. A second query: the list shows
 *  at once and names fill in once the CLI's store is read */
export function useCliSessionNames(
  projectId: string | null | undefined,
  agentIds: string[],
): Record<string, string> {
  const { data = {} } = useQuery({
    queryKey: ["resumableSessionNames", projectId, agentIds],
    queryFn: () =>
      trpcInvoke<Record<string, string>>("agents.sessionNames", { projectId, agentIds }),
    enabled: !!projectId && agentIds.length > 0,
    staleTime: 30_000,
  });
  return data;
}

/** T161: start fresh, continue the CLI's own last session, or pick one; T204: those of the
 *  launcher's folder (`folder`, the project root when absent) */
export function SpawnSessionPicker({
  projectId,
  providerId,
  providerName,
  resumeFlag,
  useWorktree,
  folder,
  session,
  onSession,
  localSessionId,
  onLocalSession,
  name,
  onName,
}: {
  projectId: string;
  providerId: string;
  providerName?: string;
  resumeFlag: string | undefined;
  useWorktree: boolean;
  folder?: string;
  session: SessionChoice;
  onSession: (choice: SessionChoice) => void;
  localSessionId: string | null;
  onLocalSession: (id: string | null) => void;
  name: string;
  onName: (name: string) => void;
}) {
  const { data: project } = useProject(projectId);
  const { data: resumable = [] } = useResumableSessions(projectId);
  const projectPath = project?.path ?? "";
  // Only this provider's sessions (`claude --resume` cannot open a codex session), in this folder
  const { sessions: resumableHere, scope } = sessionsInFolder(resumable, {
    providerId,
    folder: folder ?? projectPath,
    projectPath,
  });
  const chipIds = resumableHere.slice(0, CHIP_COUNT).map((r) => r.agentId);
  const cliNames = useCliSessionNames(projectId, chipIds);

  const { data: localSessions = [] } = useQuery({
    queryKey: ["history", "resumableLocal", projectId, folder],
    queryFn: () =>
      trpcInvoke<LocalSession[]>("history.resumableLocal", {
        projectId,
        provider: "claude-code",
        cwd: folder,
      }),
    enabled: providerId === "claude-code",
    staleTime: 10_000,
  });

  // An isolated worktree is a new folder: there is nothing in it to continue
  const canContinue = !!resumeFlag && !useWorktree;
  const { data: last } = useQuery({
    queryKey: ["history", "lastLocal", projectId, providerId, folder],
    queryFn: () =>
      trpcInvoke<{ session: NamedLocalSession | null } | null>("history.lastLocal", {
        projectId,
        provider: providerId,
        cwd: folder,
      }),
    enabled: canContinue,
    staleTime: 10_000,
  });
  // Once known, so it never appears and vanishes. No session: nothing here. null: no way to check
  const showContinue = canContinue && last !== undefined && last?.session !== null;

  const hasChoices = resumableHere.length > 0 || showContinue;
  const display = sessionNameDisplay({
    session,
    localSessionId,
    cliNames,
    localSessions,
    lastSession: last?.session ?? null,
  });
  return (
    <div className="flex flex-col gap-1.5">
      {hasChoices && (
        <>
          <span className="text-[11px] font-medium text-text-muted">Session</span>
          <div className="flex flex-wrap gap-1.5">
            <SpawnChip
              selected={
                (session === null || (session === "last" && !showContinue)) && !localSessionId
              }
              onClick={() => onSession(null)}
            >
              New
            </SpawnChip>
            {/* Works without a captured handle: it is the provider's own
            flag, which is what the user would type by hand. */}
            {showContinue && (
              <SpawnChip
                selected={session === "last"}
                onClick={() => onSession("last")}
                title={
                  last === null
                    ? `Launches with ${resumeFlag}. Exegol cannot check for a previous session of this CLI here; if it finds none, a new one starts`
                    : last?.session
                      ? `Continues ${localSessionLabel(last.session)}`
                      : `Launches with ${resumeFlag}`
                }
                className="flex min-w-0 max-w-full items-center gap-1.5"
              >
                <History className="h-3 w-3 shrink-0" />
                <span className="shrink-0">Continue last</span>
                {last?.session ? (
                  <span className="max-w-[260px] truncate font-semibold text-accent">
                    · {localSessionLabel(last.session)}
                  </span>
                ) : (
                  <code className="text-text-muted">{resumeFlag}</code>
                )}
              </SpawnChip>
            )}
            {resumableHere.slice(0, CHIP_COUNT).map((past) => {
              // What the CLI itself calls it (Claude's /rename), so it matches its own resume list
              const about = sessionAbout(past, cliNames[past.agentId]);
              return (
                <SpawnChip
                  key={past.agentId}
                  selected={session !== "last" && session?.agentId === past.agentId}
                  onClick={() => onSession(past)}
                  title={[past.alias, cliNames[past.agentId], past.taskDescription]
                    .filter(Boolean)
                    .join("\n")}
                  className="flex min-w-0 max-w-full items-center gap-1.5"
                >
                  <History className="h-3 w-3 shrink-0" />
                  {(past.alias || !about) && (
                    <span className="max-w-[150px] shrink-0 truncate">
                      {past.alias ?? past.cliType}
                    </span>
                  )}
                  {about && about !== past.alias && (
                    <span
                      className={cn(
                        "max-w-[160px] truncate",
                        cliNames[past.agentId]
                          ? "font-semibold text-accent"
                          : "text-text-secondary",
                      )}
                    >
                      {past.alias && "· "}
                      {about}
                    </span>
                  )}
                  <span className="text-text-muted">{formatTimeAgo(past.endedAt)}</span>
                </SpawnChip>
              );
            })}
          </div>
          {scope === "project" && resumableHere.length > 0 && (
            <span className="text-[10px] text-text-muted">
              No {providerName ?? "session"} session in this folder yet: these ran elsewhere in the
              project and resume where they ran
            </span>
          )}
          {showContinue && last === null && (
            <span className="text-[10px] text-text-muted">
              Continue last: Exegol cannot read this CLI's history here, so it may start a new one
            </span>
          )}
          {providerId === "claude-code" && !useWorktree && localSessions.length > 0 && (
            <LocalSessionSelect
              sessions={localSessions}
              value={localSessionId}
              onChange={onLocalSession}
            />
          )}
        </>
      )}
      <SessionName display={display} name={name} onName={onName} />
    </div>
  );
}

function LocalSessionSelect({
  sessions,
  value,
  onChange,
}: {
  sessions: LocalSession[];
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  return (
    <select
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value || null)}
      className={cn(
        "rounded-lg border bg-bg-secondary px-2 py-1.5 text-[11px] outline-none",
        value ? "border-accent/50 text-accent" : "border-border text-text-secondary",
      )}
      title="Resume a specific Claude session in this folder (claude --resume <id>)"
    >
      <option value="">Resume a session by name...</option>
      {sessions.map((l) => (
        <option key={l.sessionId} value={l.sessionId}>
          {localSessionLabel(l).slice(0, 60)}
          {l.endedAt ? ` · ${formatTimeAgo(l.endedAt)}` : ""}
        </option>
      ))}
    </select>
  );
}

/** A new session takes a name; a resumed one shows the name it already has, in the accent color,
 *  since that is what the user recognizes it by */
function SessionName({
  display,
  name,
  onName,
}: {
  display: ReturnType<typeof sessionNameDisplay>;
  name: string;
  onName: (name: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-medium text-text-muted">
        Name {display.input && <span className="text-text-muted">(optional)</span>}
      </span>
      {display.input ? (
        <input
          aria-label="Session name"
          value={name}
          maxLength={SESSION_NAME_MAX}
          onChange={(e) => onName(e.target.value)}
          placeholder="A codename if empty"
          className={INPUT_CLASS}
        />
      ) : (
        <span className="truncate rounded-lg border border-accent/40 bg-accent/10 px-2.5 py-1.5 text-[11px] font-semibold text-accent">
          {display.name}
        </span>
      )}
    </div>
  );
}
