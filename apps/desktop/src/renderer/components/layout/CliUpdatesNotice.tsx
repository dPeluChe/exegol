import {
  type CliUpdateStatus,
  cliRestartNeeded,
  INSTALL_METHOD_LABEL,
  LIVE_STATUSES,
} from "@exegol/shared";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useState } from "react";
import { updateAndRestart, useCliUpdates } from "../../hooks/use-cli-updates";
import { useEnabledProviders } from "../../hooks/use-providers";
import { useAgentStore } from "../../stores/agents";
import { useAppStore } from "../../stores/app";
import { useCliRestartStore } from "../../stores/cli-restarts";
import { AgentIcon } from "../common/AgentIcon";
import { SessionChips } from "../common/SessionChips";

const DISMISSED_KEY = "exegol.cliUpdates.dismissed";
/** `cliType@version` of the CLIs left out of an update, comma separated */
const LEFT_OUT_KEY = "exegol.cliUpdates.leftOut";

interface Row {
  status: CliUpdateStatus;
  /** Its live sessions, and those already behind an installed update */
  sessions: string[];
  behind: string[];
}

/** One line per CLI in use: an update to install, or sessions still on an older version */
export function cliUpdateRows(
  statuses: Map<string, CliUpdateStatus>,
  agents: {
    id: string;
    cliType: string;
    status: string;
    cliVersion?: string | null;
    startedAt?: number | null;
  }[],
): Row[] {
  return [...statuses.values()]
    .map((status) => {
      const live = agents.filter(
        (a) => a.cliType === status.cliType && LIVE_STATUSES.has(a.status as never),
      );
      return {
        status,
        sessions: live.map((a) => a.id),
        behind: live.filter((a) => cliRestartNeeded(a, status)).map((a) => a.id),
      };
    })
    .filter((r) => (r.status.updateAvailable && r.status.updateCommand) || r.behind.length > 0);
}

const rowKey = (r: Pick<Row, "status">) =>
  `${r.status.cliType}@${r.status.latest ?? r.status.installed}`;

/** What closing the notice remembers, per version and not per session count (restarting one
 *  session from its pane must not reopen it): each CLI's last dismissed version, these rows over the
 *  earlier ones, so a CLI that left the list and came back on that version stays closed */
export function dismissedAfter(dismissed: string | null, rows: Pick<Row, "status">[]): string {
  const byCli = new Map<string, string>();
  for (const k of dismissed?.split(",") ?? []) if (k) byCli.set(k.split("@")[0] ?? k, k);
  for (const r of rows) byCli.set(r.status.cliType, rowKey(r));
  return [...byCli.values()].sort().join(",");
}

/** Open only for a CLI version not dismissed yet: once its other rows' sessions restart, what
 *  is left must not ask again for an update already running */
export function noticeOpen(rows: Pick<Row, "status">[], dismissed: string | null): boolean {
  const seen = new Set(dismissed?.split(",") ?? []);
  return rows.some((r) => !seen.has(rowKey(r)));
}

/** The rows still checked: a row is unchecked by its CLI and version, so a newer version offered
 *  later starts checked again */
export function pickedRows<T extends Pick<Row, "status">>(
  rows: T[],
  unchecked: ReadonlySet<string>,
): T[] {
  return rows.filter((r) => !unchecked.has(rowKey(r)));
}

function readKey(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function saveKey(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* the notice just comes back next launch */
  }
}

/** The CLIs left out earlier: the notice lists them again when another CLI has an update */
export const parseLeftOut = (stored: string | null): ReadonlySet<string> =>
  new Set(stored?.split(",").filter(Boolean));

/** After startup (never in the splash: the check needs the network, and updates can ask for a
 *  password): the CLIs in use with an update, and one step to install them and restart their
 *  sessions as each one is free, keeping conversation, model, YOLO, mode and name */
export function CliUpdatesNotice() {
  const statuses = useCliUpdates();
  const agents = useAgentStore((s) => s.agents);
  const providers = useEnabledProviders();
  const nameOf = (cliType: string) => providers.find((p) => p.id === cliType)?.name ?? cliType;
  const rows = cliUpdateRows(statuses, Object.values(agents));
  const [closedKey, setClosedKey] = useState<string | null>(() => readKey(DISMISSED_KEY));
  const open = noticeOpen(rows, closedKey);

  const [unchecked, setUnchecked] = useState(() => parseLeftOut(readKey(LEFT_OUT_KEY)));
  const picked = pickedRows(rows, unchecked);
  const toggle = (key: string) =>
    setUnchecked((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const close = () => {
    const next = dismissedAfter(closedKey, rows);
    setClosedKey(next);
    saveKey(DISMISSED_KEY, next);
  };

  const toUpdate = picked.filter((r) => r.status.updateAvailable && r.status.updateCommand);
  const behind = picked.flatMap((r) => r.behind);

  const apply = () => {
    const restarts = useCliRestartStore.getState();
    for (const id of behind) restarts.request(id);
    if (toUpdate.length > 0) {
      const projectId =
        useAppStore.getState().activeProjectId ?? agents[toUpdate[0]?.sessions[0] ?? ""]?.projectId;
      if (projectId) {
        updateAndRestart(
          projectId,
          toUpdate.map((r) => ({
            command: r.status.updateCommand ?? "",
            agentIds: r.sessions.filter((id) => !behind.includes(id)),
          })),
        ).catch((err) => console.error("[CliUpdates] Update failed to start:", err));
      }
    }
    saveKey(LEFT_OUT_KEY, [...unchecked].join(","));
    close();
  };

  return (
    <Dialog.Root open={open} onOpenChange={(v) => !v && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content className="fixed left-1/2 top-[15%] z-50 flex w-[calc(100%-2rem)] max-w-md max-h-[85vh] overflow-y-auto -translate-x-1/2 flex-col gap-3 rounded-xl border border-border bg-bg-secondary p-4 shadow-2xl">
          <div className="flex items-center justify-between gap-3">
            <Dialog.Title className="min-w-0 text-sm font-semibold text-text-primary">
              CLI updates
            </Dialog.Title>
            <Dialog.Close
              aria-label="Close"
              className="shrink-0 rounded p-1 text-text-muted hover:bg-white/10"
            >
              <X className="h-3.5 w-3.5" />
            </Dialog.Close>
          </div>
          <ul className="space-y-2">
            {rows.map((r) => (
              <li key={r.status.cliType} className="text-[11px]">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    aria-label={`Update ${nameOf(r.status.cliType)}`}
                    checked={!unchecked.has(rowKey(r))}
                    onChange={() => toggle(rowKey(r))}
                    className="accent-accent"
                  />
                  <AgentIcon provider={r.status.cliType} size={16} />
                  <span className="font-medium text-text-primary">{nameOf(r.status.cliType)}</span>
                  <span className="text-text-muted">
                    {r.status.updateAvailable
                      ? `${r.status.installed ?? "?"} → ${r.status.latest}`
                      : `${r.status.installed} installed`}
                    {" · "}
                    {r.behind.length > 0
                      ? `${r.behind.length} session${r.behind.length > 1 ? "s" : ""} on an older version`
                      : `${r.sessions.length} session${r.sessions.length > 1 ? "s" : ""}`}
                  </span>
                </label>
                {r.status.updateAvailable && r.status.updateCommand && (
                  <p className="mt-0.5 truncate pl-11 font-mono text-[10px] text-text-muted">
                    {r.status.installMethod && `${INSTALL_METHOD_LABEL[r.status.installMethod]}: `}
                    {r.status.updateCommand}
                  </p>
                )}
                {r.status.updateAvailable && r.status.updateNote && (
                  <p className="pl-11 text-[10px] text-amber-400">{r.status.updateNote}</p>
                )}
                <div className="mt-1 pl-11">
                  <SessionChips
                    sessions={(r.behind.length > 0 ? r.behind : r.sessions).flatMap((id) =>
                      agents[id] ? [agents[id]] : [],
                    )}
                  />
                </div>
              </li>
            ))}
          </ul>
          <p className="text-[10px] text-text-muted">
            {toUpdate.length > 0
              ? "The updates run in a new tab (answer there if one asks for a password). "
              : ""}
            Each session restarts on the new version when its turn ends and resumes its conversation
            with the same model, YOLO, mode and name.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={close}
              className="rounded-lg px-3 py-1.5 text-[11px] font-medium text-text-secondary hover:bg-white/5"
            >
              Later
            </button>
            <button
              type="button"
              onClick={apply}
              disabled={picked.length === 0}
              className="rounded-lg bg-accent px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-accent/90 disabled:opacity-40 disabled:hover:bg-accent"
            >
              {toUpdate.length > 0 ? "Update and restart" : "Restart sessions"}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
