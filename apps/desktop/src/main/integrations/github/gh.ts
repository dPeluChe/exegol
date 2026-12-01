import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getDb } from "../../db/client";
import { execFileAsync } from "../../lib/exec-file";
import { getApiKey } from "../../security/keystore";

const MISS_TTL_MS = 60_000;

/** A miss is kept 60 s, and only while PATH is the one it was checked with: the login-shell
 *  PATH landing (a Homebrew gh) asks again at once */
export function createGhDetector(probe: () => Promise<unknown>, now = Date.now) {
  let found = false;
  let miss: { at: number; path: string | undefined } | null = null;
  let inFlight: Promise<boolean> | null = null;
  return (): Promise<boolean> => {
    if (found) return Promise.resolve(true);
    if (miss && miss.path === process.env.PATH && now() - miss.at < MISS_TTL_MS) {
      return Promise.resolve(false);
    }
    inFlight ??= (async () => {
      const path = process.env.PATH;
      try {
        await probe();
        found = true;
        miss = null;
      } catch {
        miss = { at: now(), path };
      }
      return found;
    })().finally(() => {
      inFlight = null;
    });
    return inFlight;
  };
}

export const detectGhCli = createGhDetector(() =>
  execFileAsync("gh", ["--version"], { timeout: 3000 }),
);

/** A token saved in Settings > API Keys wins over gh's own login; with none, gh's login.
 *  Only Exegol's own gh calls get it: agents' environments stay as they are */
export function ghEnv(): NodeJS.ProcessEnv {
  let token: string | null = null;
  try {
    token = getApiKey(getDb(), "github");
  } catch {
    /* no database yet: gh's login */
  }
  return token ? { ...process.env, GH_TOKEN: token } : process.env;
}

/** A token gh refuses is never saved: it would replace a working gh login on every call */
export async function ghTokenWorks(token: string): Promise<boolean> {
  try {
    const env = { ...process.env, GH_TOKEN: token };
    await execFileAsync("gh", ["api", "user", "--jq", ".login"], { timeout: 10_000, env });
    return true;
  } catch {
    return false;
  }
}

export async function ghSignedIn(): Promise<boolean> {
  try {
    await execFileAsync("gh", ["auth", "status"], { timeout: 5_000, env: ghEnv() });
    return true;
  } catch {
    return false;
  }
}

/** The body goes through a private temp file: it can be long and must not show in a process list */
export async function ghCreateIssue(repo: string, title: string, body: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "exegol-issue-"));
  try {
    const file = join(dir, "body.md");
    await writeFile(file, body, { mode: 0o600 });
    const { stdout } = await execFileAsync(
      "gh",
      ["issue", "create", "--repo", repo, "--title", title, "--body-file", file],
      { timeout: 30_000, env: ghEnv() },
    );
    return stdout.trim().split("\n").pop() ?? "";
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function currentBranch(cwd: string): Promise<string | null> {
  return execFileAsync("git", ["branch", "--show-current"], { cwd })
    .then(({ stdout }) => stdout.trim() || null)
    .catch(() => null);
}

/** Nothing to open a PR from: the project's default branch, or main/master */
export function isDefaultBranch(branch: string, defaultBranch: string): boolean {
  return branch === defaultBranch || branch === "main" || branch === "master";
}
