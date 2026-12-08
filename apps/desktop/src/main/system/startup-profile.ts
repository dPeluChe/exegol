import { existsSync, rmSync, writeFileSync } from "node:fs";
import { Session } from "node:inspector";
import { join } from "node:path";
import { EXEGOL_HOME } from "../lib/data-dir";
import { logger } from "../lib/logger";

// T237: one CPU profile of main's first seconds, asked for by creating ~/.exegol/profile-startup
// (removed on use). Function names and bundle paths only; it stays on this machine.

const FLAG = join(EXEGOL_HOME, "profile-startup");
const PROFILE_MS = 15_000;

export function profileStartupIfAsked(): void {
  if (!existsSync(FLAG)) return;
  rmSync(FLAG, { force: true });
  try {
    const session = new Session();
    session.connect();
    session.post("Profiler.enable", () => {
      session.post("Profiler.setSamplingInterval", { interval: 500 }, () => {
        session.post("Profiler.start", () => {
          setTimeout(() => {
            session.post("Profiler.stop", (err, res) => {
              session.disconnect();
              if (err || !res?.profile) {
                logger.warn("[Startup] CPU profile failed");
                return;
              }
              writeFileSync(
                join(EXEGOL_HOME, "logs", "startup.cpuprofile"),
                JSON.stringify(res.profile),
              );
              logger.info(
                `[Startup] CPU profile of the first ${PROFILE_MS / 1000}s saved to logs/startup.cpuprofile`,
              );
            });
          }, PROFILE_MS).unref?.();
        });
      });
    });
  } catch (err) {
    logger.warn("[Startup] CPU profile unavailable:", err);
  }
}
