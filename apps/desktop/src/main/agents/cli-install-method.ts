import type { CliInstallMethod } from "@exegol/shared";
import { CLI_CATALOG, cliSetupFor, type LatestSource, latestSourceOf } from "./cli-catalog";

export interface ClassifiedInstall {
  method: CliInstallMethod;
  /** The brew formula/cask, npm/pypi package, as the path names it */
  pkg: string | null;
  /** npm's global prefix this copy lives under: a bare `-g` acts on the npm first on PATH */
  prefix?: string;
}

const NPM_PKG = "(@[^/]+/[^/]+|[^/@][^/]*)";

/** Package managers first: their store paths say the package name. Standalone last, since
 *  official installers drop into home dirs a package manager could also use */
const RULES: { re: RegExp; method: CliInstallMethod }[] = [
  { re: /\/Caskroom\/([^/]+)\//, method: "brew-cask" },
  { re: /\/Cellar\/([^/]+)\//, method: "brew" },
  { re: new RegExp(`/\\.bun/install/global/node_modules/${NPM_PKG}/`), method: "bun" },
  {
    re: new RegExp(`/pnpm/global/[^/]+/(?:\\.pnpm/[^/]+/)?node_modules/${NPM_PKG}/`),
    method: "pnpm",
  },
  { re: new RegExp(`/yarn/global/node_modules/${NPM_PKG}/`), method: "yarn" },
  { re: new RegExp(`/lib/node_modules/${NPM_PKG}/`), method: "npm" },
  { re: /\/pipx\/venvs\/([^/]+)\//, method: "pipx" },
  { re: /\/uv\/tools\/([^/]+)\//, method: "uv" },
];

const norm = (p: string) => p.replace(/\\/g, "/");

/** How one copy on PATH was installed, from where its link points (`realPath`) and where it sits
 *  on PATH (`path`). Pure: the paths come from `which -a` + realpath */
export function classifyInstall(
  cliType: string,
  path: string,
  realPath: string,
  home: string,
): ClassifiedInstall {
  const real = norm(realPath);
  for (const { re, method } of RULES) {
    const m = real.match(re);
    if (!m?.[1]) continue;
    if (method === "npm") {
      return { method, pkg: m[1], prefix: real.slice(0, real.indexOf("/lib/node_modules/")) };
    }
    return { method, pkg: m[1] };
  }
  const onPath = norm(path);
  // Windows npm shims (%APPDATA%\npm\codex.cmd) do not link into node_modules
  const npm = npmPackageOf(cliType);
  if (npm && /\/AppData\/Roaming\/npm\//i.test(onPath)) return { method: "npm", pkg: npm };
  const h = norm(home).replace(/\/$/, "");
  const markers = CLI_CATALOG[cliType]?.standalone ?? [];
  if (markers.some((m) => real.startsWith(`${h}/${m}`) || onPath.startsWith(`${h}/${m}`))) {
    return { method: "standalone", pkg: null };
  }
  return { method: "unknown", pkg: null };
}

export const npmPackageOf = (cliType: string): string | null => {
  const entry = CLI_CATALOG[cliType];
  if (entry?.npmPackage) return entry.npmPackage;
  return entry?.latest && "npm" in entry.latest ? entry.latest.npm : null;
};

const q = (p: string) => (/^[\w./~@+-]+$/.test(p) ? p : `'${p.replace(/'/g, "'\\''")}'`);

const npmPrefixArg = ({ prefix }: ClassifiedInstall) => (prefix ? ` --prefix ${q(prefix)}` : "");

/** The command that updates THIS copy: updating another one leaves the running copy old */
export function updateCommandFor(
  cliType: string,
  install: ClassifiedInstall,
  platform: NodeJS.Platform = process.platform,
): { command: string | null; note: string | null } {
  const { method, pkg } = install;
  if (pkg) {
    switch (method) {
      case "brew":
        return { command: `brew upgrade ${pkg}`, note: null };
      case "brew-cask":
        return { command: `brew upgrade --cask ${pkg}`, note: null };
      case "npm":
        return { command: `npm install -g${npmPrefixArg(install)} ${pkg}@latest`, note: null };
      case "bun":
        return { command: `bun add -g ${pkg}@latest`, note: null };
      case "pnpm":
        return { command: `pnpm add -g ${pkg}@latest`, note: null };
      case "yarn":
        return { command: `yarn global add ${pkg}@latest`, note: null };
      case "pipx":
        return { command: `pipx upgrade ${pkg}`, note: null };
      case "uv":
        return { command: `uv tool upgrade ${pkg}`, note: null };
    }
  }
  const fallback = cliSetupFor(cliType, platform)?.update ?? null;
  if (method === "standalone") return { command: fallback, note: null };
  return {
    command: fallback,
    note: fallback ? "Install method not recognized: this is the vendor's default update" : null,
  };
}

/** The command that removes this copy (shown, never run) */
export function uninstallCommandFor(install: ClassifiedInstall, path: string): string {
  const { method, pkg } = install;
  if (pkg) {
    switch (method) {
      case "brew":
        return `brew uninstall ${pkg}`;
      case "brew-cask":
        return `brew uninstall --cask ${pkg}`;
      case "npm":
        return `npm uninstall -g${npmPrefixArg(install)} ${pkg}`;
      case "bun":
        return `bun remove -g ${pkg}`;
      case "pnpm":
        return `pnpm remove -g ${pkg}`;
      case "yarn":
        return `yarn global remove ${pkg}`;
      case "pipx":
        return `pipx uninstall ${pkg}`;
      case "uv":
        return `uv tool uninstall ${pkg}`;
    }
  }
  return `rm ${q(path)}`;
}

/** started_at is whole seconds: a binary changed within this window may predate the session */
const SELF_UPDATE_MARGIN_MS = 2_000;

/** The session's CLI updated itself (codex: "Update ran successfully! Please restart Codex."):
 *  a clean exit, another version, and the running binary rewritten after the session started.
 *  Without the last two an unrelated upgrade followed by `/exit` would look like one */
export function selfUpdatedVersion(s: {
  exitCode: number;
  recorded: string | null | undefined;
  current: string | null | undefined;
  binaryChangedAtMs: number | null;
  startedAtMs: number | null;
}): string | null {
  if (s.exitCode !== 0 || !s.recorded || !s.current || s.recorded === s.current) return null;
  if (s.binaryChangedAtMs == null || s.startedAtMs == null) return null;
  return s.binaryChangedAtMs > s.startedAtMs + SELF_UPDATE_MARGIN_MS ? s.current : null;
}

/** The registry this copy updates from: a package-manager copy can only reach its own package's
 *  newest (OpenCode on npm stopped at 1.x while its GitHub releases went on) */
export function latestSourceFor(
  cliType: string,
  copy: Pick<ClassifiedInstall, "method" | "pkg"> | null,
): LatestSource | undefined {
  if (copy?.pkg && ["npm", "bun", "pnpm", "yarn"].includes(copy.method)) return { npm: copy.pkg };
  if (copy?.pkg && (copy.method === "pipx" || copy.method === "uv")) return { pypi: copy.pkg };
  return latestSourceOf(cliType);
}
