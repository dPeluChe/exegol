// A sidecar that outlived a macOS login session keeps the old session's services: its terminals
// cannot reach the pasteboard, the DNS configuration or the keychain. Only a new sidecar fixes it.
import { type ProcSummary, readProcessSummaries } from "../system/process-table";

/** True when `pid` is older than the user's newest loginwindow. A sidecar is spawned by the app,
 *  so one older than the login is from a past one */
export function startedBeforeLogin(procs: ProcSummary[], uid: number, pid: number): boolean {
  let own: number | null = null;
  let login: number | null = null;
  for (const { ageSec: age, comm, ...proc } of procs) {
    if (proc.uid !== uid || age === null) continue;
    if (proc.pid === pid) own = age;
    else if (/\/loginwindow$/.test(comm)) login = login === null ? age : Math.min(login, age);
  }
  return own !== null && login !== null && own > login;
}

export async function sidecarOutlivedLogin(pid: number): Promise<boolean> {
  if (process.platform !== "darwin" || !process.getuid) return false;
  return startedBeforeLogin(await readProcessSummaries(), process.getuid(), pid);
}
