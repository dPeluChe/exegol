import { linkFileKind, type UrlClick } from "@exegol/shared";
import type { IBufferRange } from "@xterm/xterm";
import { editKeys, hasClickModifier, IS_MAC, PLATFORM } from "../../lib/keymap";

/**
 * What a terminal row links to: http(s) URLs (scheme'd or bare `github.com/x`) and file paths
 * (absolute, `~/`, relative to the session cwd, with an optional `:line` or `:line:col`) and
 * folders (a trailing `/`, or an absolute path with no extension). Windows also takes `\\` and a
 * drive; a `\\\\server` share never matches, so printed output cannot reach for the network.
 * Paths only become links once main confirms the file exists (terminal-link-resolver).
 */

export interface LinkMatch {
  text: string;
  /** 0-based start index of `text` in the row string */
  index: number;
  /** underline length (may exceed text, e.g. the `:42:7` suffix) */
  length: number;
  line?: number;
  col?: number;
  /** URL matches: what opens (a bare domain gets https://) */
  url?: string;
  /** 1-based inclusive cells of a path printed across rows (terminal-link-wrap) */
  range?: IBufferRange;
}

export const NAME_CHAR = "[\\p{L}\\p{N}_.@~+-]";
const NAME_EDGE = "[\\p{L}\\p{N}_@~+-]";
const SEGMENT = `${NAME_CHAR}+`;
const EXTENSION = "\\.[A-Za-z][A-Za-z0-9]{0,7}";

function fileLinkRe(sep: string, root: string): RegExp {
  return new RegExp(
    `(?:^|[\\s"'\`(<[])(${[
      `${root}?(?:${SEGMENT}${sep})+${SEGMENT}${EXTENSION}`,
      `${NAME_EDGE}${NAME_CHAR}*${EXTENSION}`,
      `${root}?(?:${SEGMENT}${sep})+`,
      `(?:~${sep}|${root}${SEGMENT}${sep})(?:${SEGMENT}${sep})*${NAME_CHAR}*${NAME_EDGE}`,
    ].join("|")})(?::(\\d{1,6})(?::(\\d{1,4}))?)?(?=$|[\\s"'\`)>\\],:;!?]|\\.(?:$|\\s))`,
    "gu",
  );
}

const POSIX_FILE_RE = fileLinkRe("\\/", "\\/");
const WINDOWS_FILE_RE = fileLinkRe("[\\\\/]", "(?:[A-Za-z]:)?[\\\\/]");

/** Small allowlist so `foo.ts` / `config.json` never read as domains; no `sh`/`app`, which are
 *  file extensions (`install.sh`) */
const BARE_URL_TLDS = new Set(["com", "org", "net", "io", "dev", "ai", "co", "me", "gg", "xyz"]);

const BARE_URL_RE =
  /(?:^|[\s"'`(<[])((?:[\w-]+\.)+([a-z]{2,6})(?::\d{2,5})?(?:\/[\w\-./?=&#%~+@]*)?)(?=$|[\s"'`)>\],;:!?]|\.(?:$|\s))/g;

/** Only http(s): file:, javascript: and data: never become URL links */
const SCHEME_URL_RE = /\bhttps?:\/\/[^\s"'`<>]+/gi;

/** Prose and markdown wrap URLs: a trailing `.` or `,` and an unbalanced `)` or `]` are not
 *  part of it */
function trimUrl(url: string): string {
  let out = url;
  while (out.length) {
    const last = out[out.length - 1] as string;
    if (/[.,;:!?'"*]/.test(last)) {
      out = out.slice(0, -1);
      continue;
    }
    const open = last === ")" ? "(" : last === "]" ? "[" : null;
    if (open && out.split(open).length < out.split(last).length) {
      out = out.slice(0, -1);
      continue;
    }
    break;
  }
  return out;
}

export function findUrlMatches(rowText: string): LinkMatch[] {
  const out: LinkMatch[] = [];
  for (const m of rowText.matchAll(SCHEME_URL_RE)) {
    const text = trimUrl(m[0]);
    if (text.length > "https://".length) {
      out.push({ text, index: m.index ?? 0, length: text.length, url: text });
    }
  }
  for (const m of rowText.matchAll(BARE_URL_RE)) {
    const text = m[1];
    const tld = m[2];
    if (!text || !tld || !BARE_URL_TLDS.has(tld)) continue;
    // A bare domain needs `www.` or a path: `notes.md` style tokens stay files
    if (!text.startsWith("www.") && !text.includes("/")) continue;
    const index = (m.index ?? 0) + m[0].indexOf(text);
    if (overlaps(out, index, text.length)) continue;
    out.push({ text, index, length: text.length, url: `https://${text}` });
  }
  return out.sort((a, b) => a.index - b.index);
}

export function findFileMatches(rowText: string, platform = PLATFORM): LinkMatch[] {
  const urls = findUrlMatches(rowText);
  const out: LinkMatch[] = [];
  for (const m of rowText.matchAll(platform === "win32" ? WINDOWS_FILE_RE : POSIX_FILE_RE)) {
    const path = m[1];
    if (!path) continue;
    const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
    // A dotted token without slashes whose "extension" is a TLD is a domain, not a file
    if (BARE_URL_TLDS.has(ext) && !/[\\/]/.test(path)) continue;
    const index = (m.index ?? 0) + m[0].indexOf(path);
    const suffix = (m[2] ? m[2].length + 1 : 0) + (m[3] ? m[3].length + 1 : 0);
    if (overlaps(urls, index, path.length)) continue;
    out.push({
      text: path,
      index,
      length: path.length + suffix,
      line: m[2] ? Number(m[2]) : undefined,
      col: m[3] ? Number(m[3]) : undefined,
    });
  }
  return out;
}

function overlaps(matches: LinkMatch[], index: number, length: number): boolean {
  return matches.some((m) => index < m.index + m.length && m.index < index + length);
}

export type LinkAction = "pane" | "browser" | "ask" | "peek" | "system" | "ide" | "reveal";
/** `reveal`: a folder or a file outside the project, Finder on every click */
export type LinkKind = "url" | "file" | "reveal";
/** `mod`: Cmd+click (Ctrl+click off macOS); `modShift`: Cmd+Shift+click */
export type LinkClick = "plain" | "mod" | "modShift";

export function linkClick(
  e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean },
  mac = IS_MAC,
): LinkClick {
  if (!hasClickModifier(e, mac)) return "plain";
  return e.shiftKey ? "modShift" : "mod";
}

/** A plain click on a URL does what the setting says and the modifier goes to the other browser */
export function urlAction(click: LinkClick, plain: UrlClick): "pane" | "browser" | "ask" {
  if (click !== "plain") return plain === "browser" ? "pane" : "browser";
  return plain === "exegol" ? "pane" : plain;
}

/** A plain click keeps the user in Exegol; the modifier hands the file to the IDE (Shift: Finder) */
export function linkAction(
  kind: Exclude<LinkKind, "url">,
  click: LinkClick,
  path = "",
): LinkAction {
  if (kind === "reveal") return "reveal";
  if (click === "mod") return "ide";
  if (click === "modShift") return "reveal";
  const fileKind = linkFileKind(path);
  return fileKind === "system" || fileKind === "reveal" ? fileKind : "peek";
}

const ACTION_LABEL: Record<LinkAction, (mac: boolean) => string> = {
  pane: () => "open in Exegol",
  browser: () => "open in the default browser",
  ask: () => "choose where to open it",
  peek: () => "open in a floating viewer",
  system: () => "open with the default app",
  ide: () => "open in the IDE",
  reveal: (mac) => (mac ? "reveal in Finder" : "show in the file manager"),
};

/** The hover tooltip of a URL */
export function urlHint(label: string, plain: UrlClick, mac = IS_MAC): string {
  const say = (click: LinkClick) => ACTION_LABEL[urlAction(click, plain)](mac);
  return `${label}\nClick: ${say("plain")} · ${editKeys("Cmd+click", mac)}: ${say("mod")} · Right-click: copy and more`;
}

/** The hover tooltip of a path: the target, then what each click does */
export function linkHint(
  kind: Exclude<LinkKind, "url">,
  target: string,
  label = target,
  mac = IS_MAC,
): string {
  const say = (click: LinkClick) => ACTION_LABEL[linkAction(kind, click, target)](mac);
  if (kind === "reveal") return `${label}\nClick: ${say("plain")}`;
  return `${label}\nClick: ${say("plain")} · ${editKeys("Cmd+click", mac)}: ${say("mod")} · ${editKeys("Cmd+Shift+click", mac)}: ${say("modShift")}`;
}

/** The 1-based buffer cell under a pointer, from the screen element's box */
export function cellAt(
  box: { left: number; top: number; width: number; height: number },
  cols: number,
  rows: number,
  viewportY: number,
  point: { x: number; y: number },
): { col: number; y: number } | null {
  const col = Math.floor(((point.x - box.left) / box.width) * cols);
  const row = Math.floor(((point.y - box.top) / box.height) * rows);
  if (col < 0 || col >= cols || row < 0 || row >= rows) return null;
  return { col, y: viewportY + row + 1 };
}

/** Where a URL opens in a tab: its link preview pane, else a browser pane the user already has
 *  there (not one floating in its own window); undefined = split a new preview pane */
export function linkBrowserPane(
  paneIds: readonly string[],
  panes: Readonly<Record<string, { type: string; linkPreview?: boolean } | undefined>>,
  floating: Readonly<Record<string, unknown>>,
): string | undefined {
  const browsers = paneIds.filter((id) => panes[id]?.type === "browser" && !floating[id]);
  return browsers.find((id) => panes[id]?.linkPreview) ?? browsers[0];
}
