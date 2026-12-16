import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

// Runs the real zsh on the scripts ZDOTDIR points at (macOS runners have it; skipped elsewhere)
const hasZsh = process.platform !== "win32" && spawnSync("zsh", ["--version"]).status === 0;

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function setup() {
  const root = mkdtempSync(join(tmpdir(), "exegol-zsh-"));
  made.push(root);
  const integration = join(root, "integration");
  const home = join(root, "home");
  mkdirSync(integration);
  mkdirSync(home);
  for (const name of ["zshenv", "zprofile", "zshrc", "zlogin"]) {
    copyFileSync(
      join(__dirname, "shell-integration", `${name}.zsh`),
      join(integration, `.${name}`),
    );
  }
  return { integration, home };
}

/** A login pane as agent-spawn-flow starts it, without the system's /etc files (-d) */
function pane(
  dirs: { integration: string; home: string },
  command: string,
  env: Record<string, string> = {},
) {
  const { stdout } = spawnSync("zsh", ["-d", "-i", "-l", "-c", command], {
    encoding: "utf8",
    env: {
      PATH: process.env.PATH ?? "",
      HOME: dirs.home,
      EXEGOL_USER_ZDOTDIR: dirs.home,
      ZDOTDIR: dirs.integration,
      ...env,
    },
  });
  return [...stdout.matchAll(/<<(.*?)>>/g)].map((m) => m[1]);
}

describe.skipIf(!hasZsh)("zsh shell integration", () => {
  it("keeps the user's history file when /etc/zshrc put it in the integration folder", () => {
    const dirs = setup();
    writeFileSync(join(dirs.home, ".zshrc"), "");
    // macOS /etc/zshrc: HISTFILE=${ZDOTDIR:-$HOME}/.zsh_history, read while ZDOTDIR is ours
    const env = { HISTFILE: join(dirs.integration, ".zsh_history") };
    expect(pane(dirs, 'print -r -- "<<$HISTFILE>>"', env)).toEqual([
      join(dirs.home, ".zsh_history"),
    ]);
  });

  it("runs the user's files with ZDOTDIR at the user's folder", () => {
    const dirs = setup();
    for (const name of [".zshenv", ".zprofile", ".zshrc", ".zlogin"]) {
      writeFileSync(join(dirs.home, name), `print -r -- "<<${name} $ZDOTDIR>>"\n`);
    }
    // prezto and grml: HISTFILE="${HISTFILE:-${ZDOTDIR:-$HOME}/.zhistory}"
    writeFileSync(
      join(dirs.home, ".zshrc"),
      `HISTFILE="\${HISTFILE:-\${ZDOTDIR:-$HOME}/.zhistory}"\n`,
      { flag: "a" },
    );
    expect(pane(dirs, 'print -r -- "<<$HISTFILE>>"')).toEqual([
      `.zshenv ${dirs.home}`,
      `.zprofile ${dirs.home}`,
      `.zshrc ${dirs.home}`,
      `.zlogin ${dirs.home}`,
      join(dirs.home, ".zhistory"),
    ]);
  });

  it("follows a .zshenv that moves ZDOTDIR and still loads the integration", () => {
    const dirs = setup();
    const xdg = join(dirs.home, ".config", "zsh");
    mkdirSync(xdg, { recursive: true });
    writeFileSync(join(dirs.home, ".zshenv"), `export ZDOTDIR="${xdg}"\n`);
    writeFileSync(join(xdg, ".zshrc"), 'print -r -- "<<xdg zshrc>>"\n');
    expect(pane(dirs, 'print -r -- "<<$+functions[_exegol_precmd]>>"')).toEqual(["xdg zshrc", "1"]);
  });
});
