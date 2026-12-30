import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const LSREGISTER =
  "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";

/** The app bundles electron-builder leaves in an output folder: mac, mac-arm64, mac-universal */
export function builtApps(outDir: string): string[] {
  if (!existsSync(outDir)) return [];
  return readdirSync(outDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name.startsWith("mac"))
    .map((e) => join(outDir, e.name, "Exegol.app"))
    .filter((app) => existsSync(app));
}

/**
 * A built bundle in dist/ is only the DMG's input, but macOS registers it as "Exegol": an app
 * launcher then opened it instead of the installed copy, and Exegol moved its paths there. Keep
 * Spotlight (what launchers read) out of dist/ and forget any copy already registered
 */
export function forgetBuiltApps(outDir: string, distRoot: string): void {
  if (process.platform !== "darwin") return;
  try {
    writeFileSync(join(distRoot, ".metadata_never_index"), "");
  } catch {
    // dist/ is the builder's; a failed marker only leaves Spotlight indexing
  }
  for (const app of builtApps(outDir)) {
    try {
      execFileSync(LSREGISTER, ["-u", app], { stdio: "ignore" });
      console.log(`[package] unregistered ${app} from Launch Services`);
    } catch {
      // A fresh bundle is not registered yet (-10814): the Spotlight marker is what keeps it out
    }
  }
}
