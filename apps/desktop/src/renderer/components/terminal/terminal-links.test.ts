import { describe, expect, it } from "vitest";
import {
  cellAt,
  findFileMatches,
  findUrlMatches,
  linkAction,
  linkBrowserPane,
  linkClick,
  linkHint,
  urlAction,
  urlHint,
} from "./terminal-links";

describe("findFileMatches", () => {
  it("matches a relative path with line number", () => {
    const m = findFileMatches("error in src/auth/session.ts:42 near token");
    expect(m).toHaveLength(1);
    expect(m[0]?.text).toBe("src/auth/session.ts");
    expect(m[0]?.line).toBe(42);
    expect(m[0]?.index).toBe(9);
    expect(m[0]?.length).toBe("src/auth/session.ts:42".length);
  });

  it("reads line and column", () => {
    const m = findFileMatches("at src/app.ts:42:7 in main");
    expect(m[0]).toMatchObject({ text: "src/app.ts", line: 42, col: 7 });
    expect(m[0]?.length).toBe("src/app.ts:42:7".length);
  });

  it("matches bare filenames, dotted-dir, absolute and home paths", () => {
    expect(findFileMatches("see package.json for scripts")[0]?.text).toBe("package.json");
    expect(findFileMatches("open ./foo/bar.tsx now")[0]?.text).toBe("./foo/bar.tsx");
    expect(findFileMatches("abs /Users/x/proj/README.md here")[0]?.text).toBe(
      "/Users/x/proj/README.md",
    );
    expect(findFileMatches("cat ~/notes/todo.md")[0]?.text).toBe("~/notes/todo.md");
    expect(findFileMatches("up ../lib/a.rs")[0]?.text).toBe("../lib/a.rs");
  });

  it("drops trailing punctuation", () => {
    expect(findFileMatches("I edited src/app.ts.")[0]?.text).toBe("src/app.ts");
    expect(findFileMatches("(see src/app.ts:3)")[0]).toMatchObject({ text: "src/app.ts", line: 3 });
    expect(findFileMatches("files: a/b.ts, c/d.ts;").map((m) => m.text)).toEqual([
      "a/b.ts",
      "c/d.ts",
    ]);
    expect(findFileMatches("done with src/x.ts:12:4.")[0]).toMatchObject({ line: 12, col: 4 });
  });

  it("does not treat domains or URLs as files", () => {
    expect(findFileMatches("visit github.com for more")).toHaveLength(0);
    expect(findFileMatches("docs at example.io today")).toHaveLength(0);
    expect(findFileMatches("see https://github.com/a/b/blob/main/x.ts ok")).toHaveLength(0);
  });

  it("matches multiple files in one row", () => {
    const m = findFileMatches("diff a/src/a.ts b/src/b.ts");
    expect(m.map((x) => x.text)).toEqual(["a/src/a.ts", "b/src/b.ts"]);
  });
});

describe("findUrlMatches", () => {
  it("matches http and https URLs", () => {
    const m = findUrlMatches("open http://localhost:3000/app and https://exegol.dev/docs");
    expect(m.map((x) => x.url)).toEqual(["http://localhost:3000/app", "https://exegol.dev/docs"]);
    expect(m[0]?.index).toBe(5);
  });

  it("never linkifies other schemes", () => {
    expect(findUrlMatches("file:///etc/passwd javascript:alert(1) data:text/html,x")).toEqual([]);
  });

  it("trims prose punctuation and unbalanced brackets", () => {
    expect(findUrlMatches("see https://a.com/x.")[0]?.url).toBe("https://a.com/x");
    expect(findUrlMatches("(https://a.com/x)")[0]?.url).toBe("https://a.com/x");
    expect(findUrlMatches("[docs](https://a.com/x)")[0]?.url).toBe("https://a.com/x");
    expect(findUrlMatches("https://en.wikipedia.org/wiki/A_(b)")[0]?.url).toBe(
      "https://en.wikipedia.org/wiki/A_(b)",
    );
  });

  it("matches scheme-less domains with allowlisted TLDs as https", () => {
    const m = findUrlMatches("see github.com/dPeluChe/exegol for source");
    expect(m).toHaveLength(1);
    expect(m[0]?.url).toBe("https://github.com/dPeluChe/exegol");
    expect(findUrlMatches("app at myapp.dev:3000/dash ok")[0]?.text).toBe("myapp.dev:3000/dash");
    expect(findUrlMatches("go to www.example.com now")[0]?.url).toBe("https://www.example.com");
  });

  it("needs www. or a path for a bare domain", () => {
    expect(findUrlMatches("visit github.com for more")).toHaveLength(0);
  });

  it("reads install.sh and main.app as files, not URLs", () => {
    expect(findUrlMatches("run install.sh then open main.app")).toHaveLength(0);
    expect(findFileMatches("run install.sh now").map((m) => m.text)).toEqual(["install.sh"]);
  });

  it("ignores file extensions as TLDs", () => {
    expect(findUrlMatches("check config.json and main.ts")).toHaveLength(0);
  });
});

describe("URL trimming", () => {
  it("keeps balanced parens and drops trailing prose punctuation", () => {
    const urls = (row: string) => findUrlMatches(row).map((m) => m.url);
    expect(urls("see (https://a.com/b(c)).")).toEqual(["https://a.com/b(c)"]);
    expect(urls("at https://a.com/b*, then")).toEqual(["https://a.com/b"]);
  });
});

describe("linkAction", () => {
  it("routes a URL as the setting says, and the modifier to the other browser", () => {
    expect([urlAction("plain", "exegol"), urlAction("mod", "exegol")]).toEqual(["pane", "browser"]);
    expect([urlAction("plain", "browser"), urlAction("mod", "browser")]).toEqual([
      "browser",
      "pane",
    ]);
    expect([urlAction("plain", "ask"), urlAction("mod", "ask")]).toEqual(["ask", "browser"]);
  });

  it("routes files: click by kind, Cmd to the IDE, Cmd+Shift reveals", () => {
    expect(linkAction("file", "plain", "src/app.ts")).toBe("peek");
    expect(linkAction("file", "plain", "shot.png")).toBe("peek");
    expect(linkAction("file", "plain", "docs/spec.pdf")).toBe("system");
    expect(linkAction("file", "plain", "dist/build.zip")).toBe("reveal");
    expect(linkAction("file", "mod", "src/app.ts")).toBe("ide");
    expect(linkAction("file", "modShift", "src/app.ts")).toBe("reveal");
  });

  it("reads Cmd on macOS and Ctrl elsewhere", () => {
    const e = { metaKey: true, ctrlKey: false, shiftKey: true };
    expect(linkClick(e, true)).toBe("modShift");
    expect(linkClick(e, false)).toBe("plain");
    expect(linkClick({ metaKey: false, ctrlKey: true, shiftKey: false }, false)).toBe("mod");
  });
});

describe("linkHint", () => {
  it("names the target and the modifiers per platform", () => {
    expect(urlHint("https://a.com", "exegol", true)).toBe(
      "https://a.com\nClick: open in Exegol · Cmd+click: open in the default browser · Right-click: copy and more",
    );
    expect(urlHint("https://a.com", "ask", false)).toBe(
      "https://a.com\nClick: choose where to open it · Ctrl+click: open in the default browser · Right-click: copy and more",
    );
    expect(linkHint("file", "a/b.ts", "a/b.ts:4", false)).toBe(
      "a/b.ts:4\nClick: open in a floating viewer · Ctrl+click: open in the IDE · Ctrl+Shift+click: show in the file manager",
    );
  });
});

describe("cellAt", () => {
  const box = { left: 100, top: 50, width: 800, height: 400 };

  it("maps a point to its 0-based column and 1-based buffer line", () => {
    expect(cellAt(box, 80, 20, 0, { x: 100, y: 50 })).toEqual({ col: 0, y: 1 });
    expect(cellAt(box, 80, 20, 30, { x: 115, y: 75 })).toEqual({ col: 1, y: 32 });
  });

  it("is null outside the screen", () => {
    expect(cellAt(box, 80, 20, 0, { x: 99, y: 60 })).toBeNull();
    expect(cellAt(box, 80, 20, 0, { x: 300, y: 450 })).toBeNull();
  });
});

describe("linkBrowserPane", () => {
  const panes = {
    t: { type: "terminal" },
    b: { type: "browser" },
    p: { type: "browser", linkPreview: true },
    f: { type: "browser" },
  };
  it("prefers the link preview pane, then the user's browser pane", () => {
    expect(linkBrowserPane(["t", "b", "p"], panes, {})).toBe("p");
    expect(linkBrowserPane(["t", "b"], panes, {})).toBe("b");
  });
  it("skips a floating browser and splits when there is none", () => {
    expect(linkBrowserPane(["t", "f"], panes, { f: {} })).toBeUndefined();
    expect(linkBrowserPane(["t"], panes, {})).toBeUndefined();
  });
});

describe("findFileMatches: outside the project and folders", () => {
  const texts = (row: string) => findFileMatches(row).map((m) => m.text);

  it("takes hidden folders and trailing slashes", () => {
    expect(texts("in /Users/me/.claude/worktrees/a/b.ts:12")).toEqual([
      "/Users/me/.claude/worktrees/a/b.ts",
    ]);
    expect(texts("folder /private/tmp/scratchpad/music/ (6 files)")).toEqual([
      "/private/tmp/scratchpad/music/",
    ]);
  });

  it("takes an absolute or home path with no extension, without the sentence's dot", () => {
    expect(texts("saved to ~/.exegol/logs.")).toEqual(["~/.exegol/logs"]);
    expect(texts("run /usr/local/bin/foo now")).toEqual(["/usr/local/bin/foo"]);
  });

  it("does not read prose or URLs as folders", () => {
    expect(texts("and/or n/a, run /help")).toEqual([]);
    expect(texts("https://example.com/a/b/")).toEqual([]);
  });

  it("takes Windows drives, backslashes and ~\\ on Windows only", () => {
    const win = (row: string) => findFileMatches(row, "win32").map((m) => m.text);
    expect(win("at C:\\repo\\src\\y.ts:12 now")).toEqual(["C:\\repo\\src\\y.ts"]);
    expect(win("see src\\lib\\y.ts and C:/repo/a.ts")).toEqual(["src\\lib\\y.ts", "C:/repo/a.ts"]);
    expect(win("in ~\\.exegol\\logs and C:\\Users\\me\\")).toEqual([
      "~\\.exegol\\logs",
      "C:\\Users\\me\\",
    ]);
    expect(findFileMatches("at C:\\repo\\src\\y.ts", "darwin").map((m) => m.text)).toEqual([]);
  });

  it("never takes a Windows share", () => {
    expect(findFileMatches("\\\\server\\share\\a.txt", "win32")).toEqual([]);
  });

  it("takes accented names on every system", () => {
    expect(texts("en /Users/josé/año/nota.md y C.md")[0]).toBe("/Users/josé/año/nota.md");
    expect(findFileMatches("C:\\Users\\José\\nota.md", "win32")[0]?.text).toBe(
      "C:\\Users\\José\\nota.md",
    );
  });
});
