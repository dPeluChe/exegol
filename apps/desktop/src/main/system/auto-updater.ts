// Auto-updater — checks GitHub Releases for new versions (T44).
// Uses electron-updater with generic provider.
// Silent on network errors, auto-downloads, installs on quit.

import { testBuildOf } from "@exegol/shared";
import { app, BrowserWindow, net } from "electron";
import type { AppUpdater } from "electron-updater";
import { prerelease } from "semver";
import { logger } from "../lib/logger";
import { trackTask } from "../lib/main-stalls";
import { EXEGOL_REPO_URL } from "../lib/repo";
import { getPtyHost } from "../terminal/pty-host";
import { stopSidecarProcess } from "../terminal/pty-sidecar-discovery";
import { noteUpdateInstalling, skippedVersion } from "./update-health";
import { checkSignedUpdate, type OfferedUpdate, UPDATE_PUBLIC_KEY } from "./update-signature";
import { setUpdateStatus, type UpdateStatus } from "./update-status";
import { allowQuit, confirmUpdateRestart } from "./work-guard";

const UPDATE_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 hours
let checkTimer: ReturnType<typeof setInterval> | null = null;
// Loaded on first use: the library costs ~100 ms of startup and dev never needs it
let autoUpdater: AppUpdater | null = null;

/** "0.2.0-canary.20260320" → canary. A local test build (`-test.<sha>`) follows stable with no
 *  downgrade: semver puts it below the next release, so only that one is offered */
export function updateChannel(version: string): "stable" | "canary" {
  return prerelease(version) !== null && !testBuildOf(version) ? "canary" : "stable";
}

const IS_PRERELEASE = updateChannel(app.getVersion()) === "canary";

const STABLE_FEED = `${EXEGOL_REPO_URL}/releases/latest/download`;
const CANARY_FEED = `${EXEGOL_REPO_URL}/releases/download/desktop-canary`;

const UPDATE_FEED_URL = IS_PRERELEASE ? CANARY_FEED : STABLE_FEED;

/**
 * Errors the user cannot act on, and what to call them in the log.
 *
 * ONE table: two lists both claiming a 404 made the classification undecidable
 * — `SILENT_ERRORS` already carried `HttpError: 404` and ran first, so a second
 * list leading with the bare substring `404` could never win. And `404` alone
 * matches a version, a port or a path just as happily.
 */
const SILENCED: Array<{ reason: string; needles: string[] }> = [
  {
    reason: "Network error (will retry later)",
    needles: [
      "net::ERR_INTERNET_DISCONNECTED",
      // Chromium's generic failure (a dropped or blocked request); the 4h check retries it
      "net::ERR_FAILED",
      "net::ERR_NETWORK_CHANGED",
      "net::ERR_CONNECTION_REFUSED",
      "net::ERR_CONNECTION_RESET",
      "net::ERR_NAME_NOT_RESOLVED",
      "ENOTFOUND",
      "ECONNREFUSED",
      "ECONNRESET",
      "ETIMEDOUT",
    ],
  },
  {
    // A repo with no release answers 404 for the feed, at launch and every four
    // hours after. "Nothing has been published yet" is not a broken updater.
    reason: "No published release to update from — staying on this build",
    needles: [
      // electron-updater 6: `Cannot find channel "latest-mac.yml" update info: HttpError: 404`
      'Cannot find channel "latest',
      "Cannot find latest-mac.yml",
      "Cannot find latest.yml",
      "No published versions",
      "latest-mac.yml in the latest release artifacts",
    ],
  },
];

/** Codes worth more than the library's prose. A missing feed file arrives
 *  wrapped (code set, no statusCode): the raw-404 check alone never saw it,
 *  and "Update error" reached users of a repo with no release yet. */
function isNoRelease(error: Error): boolean {
  const e = error as Error & { statusCode?: number; code?: string };
  return e.statusCode === 404 || e.code === "ERR_UPDATER_CHANNEL_FILE_NOT_FOUND";
}

/** The log reason when this error must not reach the user, else null. */
export function silencedReason(error: Error): string | null {
  if (isNoRelease(error)) return "No published release to update from";
  const msg = error.message ?? "";
  return SILENCED.find((s) => s.needles.some((n) => msg.includes(n)))?.reason ?? null;
}

function broadcastUpdateStatus(status: string, info: UpdateStatus["info"] = {}): void {
  const next = setUpdateStatus(status, info);
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send("updater:status", next);
  }
}

/** Initialize the auto-updater. Call once after app is ready. */
export async function initAutoUpdater(): Promise<void> {
  // Don't run in dev mode
  if (!app.isPackaged) {
    logger.info("[AutoUpdater] Skipping — app is not packaged (dev mode)");
    return;
  }
  // From `default` (module.exports): Node's CJS export scan misses the library's lazy getter
  const updater = (await import("electron-updater")).default.autoUpdater;
  autoUpdater = updater;

  // Configure
  // Downloads only after `admitUpdate`: a skipped version or unsigned metadata stops it there
  updater.autoDownload = false;
  // Full installers only: a web installer fetches a package the signed metadata does not bind
  updater.disableWebInstaller = true;
  updater.autoInstallOnAppQuit = true;
  updater.allowDowngrade = IS_PRERELEASE; // Allow canary → stable downgrade

  try {
    updater.setFeedURL({ provider: "generic", url: UPDATE_FEED_URL });
  } catch (err) {
    logger.warn("[AutoUpdater] Failed to set feed URL:", err);
    return;
  }

  // ── Event handlers ──────────────────────────────────────────────────

  updater.on("checking-for-update", () => {
    logger.info("[AutoUpdater] Checking for update...");
    broadcastUpdateStatus("checking");
  });

  updater.on("update-available", (info) => {
    logger.info("[AutoUpdater] Update available:", info.version);
    broadcastUpdateStatus("available", { version: info.version });
    void admitUpdate(info);
  });

  updater.on("update-not-available", () => {
    logger.info("[AutoUpdater] No update available");
    broadcastUpdateStatus("up-to-date");
  });

  updater.on("download-progress", (progress) => {
    broadcastUpdateStatus("downloading", {
      percent: Math.round(progress.percent),
      transferred: progress.transferred,
      total: progress.total,
    });
  });

  updater.on("update-downloaded", (info) => {
    logger.info("[AutoUpdater] Update downloaded:", info.version);
    noteUpdateInstalling(info.version);
    broadcastUpdateStatus("ready", { version: info.version });
  });

  updater.on("error", (error) => {
    // First line only: the rest is response headers, GitHub session cookies
    // included, and the log ends up in public bug reports
    const firstLine = error.message.split("\n")[0]?.slice(0, 300) ?? "";
    const silenced = silencedReason(error);
    if (silenced) {
      logger.info(`[AutoUpdater] ${silenced}: ${firstLine}`);
      broadcastUpdateStatus("idle");
      return;
    }
    logger.error(`[AutoUpdater] Error: ${firstLine}`);
    broadcastUpdateStatus("error", { message: firstLine.slice(0, 200) });
  });

  // ── Initial check + periodic interval ─────────────────────────────

  // Delay initial check by 10s (let app finish startup)
  setTimeout(check, 10_000);
  checkTimer = setInterval(() => trackTask("update check", check), UPDATE_CHECK_INTERVAL_MS);

  logger.info(
    `[AutoUpdater] Initialized (channel: ${IS_PRERELEASE ? "canary" : "stable"}, feed: ${UPDATE_FEED_URL}, metadata signature: ${UPDATE_PUBLIC_KEY ? "checked" : "not checked, no key in this build"})`,
  );
}

// While an offer is checked no new check runs: a second one would replace the offer that
// downloadUpdate reads (electron-updater keeps one, `updateInfoAndProvider`)
let admitting = false;

function check(): void {
  if (admitting || !autoUpdater) return;
  autoUpdater.checkForUpdates().catch(() => {});
}

function stillOffered(info: OfferedUpdate): boolean {
  const held = (autoUpdater as unknown as { updateInfoAndProvider?: { info?: unknown } | null })
    .updateInfoAndProvider;
  return held?.info === info;
}

async function admitUpdate(info: OfferedUpdate): Promise<void> {
  admitting = true;
  try {
    await admit(info);
  } finally {
    admitting = false;
  }
}

async function admit(info: OfferedUpdate): Promise<void> {
  if (info.version === skippedVersion()) {
    logger.info(`[AutoUpdater] ${info.version} skipped: it did not start here before`);
    broadcastUpdateStatus("idle");
    return;
  }
  if (UPDATE_PUBLIC_KEY) {
    const check = await checkSignedUpdate(UPDATE_FEED_URL, info, (url) => net.fetch(url));
    if (!check.ok) {
      if (check.transient) {
        logger.info(`[AutoUpdater] ${info.version} not checked yet: ${check.reason}`);
        broadcastUpdateStatus("idle");
        return;
      }
      logger.warn(`[AutoUpdater] ${info.version} refused: ${check.reason}`);
      broadcastUpdateStatus("error", {
        message: "Update refused: not signed by Exegol's release key",
      });
      return;
    }
    logger.info(`[AutoUpdater] ${info.version} metadata signature verified`);
  }
  if (!stillOffered(info)) {
    logger.info(`[AutoUpdater] ${info.version} no longer the offer; the next check decides`);
    return;
  }
  autoUpdater?.downloadUpdate().catch(() => {});
}

/** Stop the periodic check timer. Call on app quit. */
export function stopAutoUpdater(): void {
  if (checkTimer) {
    clearInterval(checkTimer);
    checkTimer = null;
  }
}

/** Manually trigger an update check (from UI). */
export function checkForUpdatesManual(): void {
  check();
}

/** Install a downloaded update now (restarts the app). */
export async function installUpdate(): Promise<void> {
  const updater = autoUpdater;
  if (!updater) return;
  if (!(await confirmUpdateRestart())) return;
  // The sidecar runs from the install folder and the installer cannot replace it while it lives.
  // The relaunch's recovery offers the sessions for resume, as Restart terminals does
  if (process.platform === "win32") {
    getPtyHost().expectRelaunch();
    await stopSidecarProcess(getPtyHost().getSidecarClient()).catch((err) =>
      logger.warn("[Updater] Sidecar stop failed before install:", err),
    );
  }
  allowQuit();
  updater.quitAndInstall(false, true);
}
