import { statSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import type { AgentStatus, RestartImpact } from "@exegol/shared";
import type Database from "libsql";
import { AUTO_RESUME_MAX_IDLE_MS, lastActiveOf } from "../agents/auto-resume";
import { displayName } from "../agents/idle-suspend-sweep";
import { LOST_ON_RESTART_SQL } from "../db/queries/agent-recovery";
import { withTimeout } from "../lib/timeout";
import { getPtyHost } from "../terminal/pty-host";
import { isProcessAlive, readPidFile, resolveSidecarPath } from "../terminal/pty-sidecar-discovery";
import { type PingResult, SIDECAR_VERSION } from "../terminal/pty-sidecar-protocol";
import { appRoot } from "./app-location";
import { listTcpListeners } from "./ports";
import { type ProcRow, readProcessTable } from "./process-table";
import {
  homeShort,
  type LiveRow,
  olderBuild,
  processView,
  restartSessions,
  sidecarRoot,
} from "./restart-impact";
import { knownServersIn } from "./session-processes-read";

const TABLE_MAX_AGE_MS = 5_000;
const PING_TIMEOUT_MS = 2_000;
const DAY_MS = 86_400_000;

type Row = {
  id: string;
  project_id: string;
  project_name: string | null;
  project_path: string | null;
  alias: string | null;
  cli_type: string;
  status: AgentStatus;
  launched_in_shell: number | null;
  pid: number | null;
} & Parameters<typeof lastActiveOf>[0];

function liveRows(db: Database.Database): LiveRow[] {
  const rows = db
    .prepare(
      `SELECT id, project_id, alias, cli_type, status, launched_in_shell, pid,
              last_activity_at, status_changed_at, started_at,
              (SELECT name FROM projects WHERE projects.id = agents.project_id) AS project_name,
              (SELECT path FROM projects WHERE projects.id = agents.project_id) AS project_path
       FROM agents WHERE ${LOST_ON_RESTART_SQL}
       ORDER BY started_at DESC`,
    )
    .all() as Row[];
  const host = getPtyHost();
  return rows.map((r) => ({
    id: r.id,
    projectId: r.project_id,
    projectName: r.project_name ?? "",
    projectPath: r.project_path,
    name: displayName({ alias: r.alias, cliType: r.cli_type }),
    cliType: r.cli_type,
    status: r.status,
    launchedInShell: r.launched_in_shell === 1,
    pid: host.getPid(r.id) ?? r.pid,
    lastActiveAt: lastActiveOf(r),
  }));
}

/** No lsof (Windows) or a failed read: no ports, and only programs off the CLI count */
async function listenerPorts(): Promise<Map<number, number[]>> {
  const ports = new Map<number, number[]>();
  const listeners = await listTcpListeners(String(userInfo().uid)).catch(() => []);
  for (const l of listeners) ports.set(l.pid, [...(ports.get(l.pid) ?? []), l.port]);
  return ports;
}

async function ping(): Promise<PingResult | null> {
  const client = getPtyHost().getSidecarClient();
  if (!client) return null;
  return withTimeout(client.ping(), PING_TIMEOUT_MS, "Sidecar ping").catch(() => null);
}

function builtAt(): number | null {
  try {
    return statSync(resolveSidecarPath()).mtimeMs;
  } catch {
    return null;
  }
}

export async function readRestartImpact(db: Database.Database): Promise<RestartImpact> {
  const pidFile = readPidFile();
  const pid = pidFile && isProcessAlive(pidFile.pid) ? pidFile.pid : null;
  const live = liveRows(db);
  const [rows, ports, answer, knownIn] = await Promise.all([
    readProcessTable({ maxAgeMs: TABLE_MAX_AGE_MS }).catch((): ProcRow[] | null => null),
    listenerPorts(),
    pid ? ping() : Promise.resolve(null),
    knownServersIn(live.map((r) => r.projectPath)).catch(() => new Map()),
  ]);
  const now = Date.now();
  const home = homedir();
  const thisRoot = appRoot({ execPath: process.execPath, appImage: process.env.APPIMAGE });
  const args = (pid && rows?.find((r) => r.pid === pid)?.args) || "";
  const root = sidecarRoot(args, thisRoot);
  const upSeconds = answer?.uptime ?? null;
  return {
    sidecar: {
      pid,
      version: pid ? (answer?.version ?? pidFile?.version ?? null) : null,
      appVersion: SIDECAR_VERSION,
      upSeconds,
      runsFrom: root ? homeShort(root, home) : null,
      thisApp: homeShort(thisRoot, home),
      olderBuild: olderBuild(upSeconds, builtAt(), now),
    },
    sessions: restartSessions(live, processView(rows ?? [], ports), now, knownIn),
    resumeWithinDays: AUTO_RESUME_MAX_IDLE_MS / DAY_MS,
    processesKnown: rows !== null,
  };
}
