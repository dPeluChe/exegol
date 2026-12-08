import { existsSync, rmSync, statSync } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { type Session as InspectorSession, Session } from "node:inspector";
import { join } from "node:path";
import { EXEGOL_HOME } from "../lib/data-dir";
import { logger } from "../lib/logger";

// T237: one CPU profile of main's first seconds, asked for by creating ~/.exegol/profile-startup
// (removed on use). Function names and module paths; 0600, never attached to a bug report.

const FLAG = join(EXEGOL_HOME, "profile-startup");
const OUT = join(EXEGOL_HOME, "logs", "startup.cpuprofile");
const PROFILE_MS = 15_000;

function post(session: InspectorSession, method: string, params?: object): Promise<unknown> {
  return new Promise((resolve, reject) =>
    session.post(method, params ?? {}, (err, res) => (err ? reject(err) : resolve(res))),
  );
}

async function run(): Promise<void> {
  const session = new Session();
  session.connect();
  try {
    await post(session, "Profiler.enable");
    await post(session, "Profiler.setSamplingInterval", { interval: 500 });
    await post(session, "Profiler.start");
    await new Promise((resolve) => setTimeout(resolve, PROFILE_MS).unref?.());
    const res = (await post(session, "Profiler.stop")) as { profile?: unknown };
    if (!res.profile) throw new Error("no profile");
    // mode applies only to a new file
    await rm(OUT, { force: true });
    await writeFile(OUT, JSON.stringify(res.profile), { mode: 0o600 });
    logger.info(
      `[Startup] CPU profile of the first ${PROFILE_MS / 1000}s saved to logs/startup.cpuprofile`,
    );
  } finally {
    session.disconnect();
  }
}

/** Never in the way of a launch: any failure is one warning */
export function profileStartupIfAsked(): void {
  try {
    if (!existsSync(FLAG)) return;
    if (!statSync(FLAG).isFile()) return;
    rmSync(FLAG, { force: true });
  } catch (err) {
    logger.warn("[Startup] CPU profile flag unreadable:", err);
    return;
  }
  run().catch((err) => logger.warn("[Startup] CPU profile failed:", err));
}
