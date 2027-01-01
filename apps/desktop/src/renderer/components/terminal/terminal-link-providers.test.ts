import type { ILinkProvider, Terminal } from "@xterm/xterm";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/trpc-client", () => ({ trpcInvoke: vi.fn(), trpcMutate: vi.fn() }));
const openTerminalUrl = vi.hoisted(() => vi.fn());
vi.mock("./terminal-link-actions", () => ({
  openTerminalUrl,
  openTerminalFile: vi.fn(),
  sessionCwd: () => undefined,
}));

import { queryClient } from "../../lib/query-client";
import { closeLinkMenu, useLinkMenuStore } from "../../stores/link-menu";
import { registerTerminalLinkProviders } from "./terminal-link-providers";

const COLS = 40;
const LONG = `https://example.com/login?state=${"a".repeat(30)}`;
const ROWS = [
  "see (https://example.com/web/), which",
  LONG.slice(0, COLS),
  LONG.slice(COLS),
  "no link here",
];

/** One cell is 10 x 10 px */
function setup(mouseTrackingMode = "none") {
  const element = Object.assign(new EventTarget(), {
    querySelector: () => ({
      isConnected: true,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: COLS * 10, height: 40 }),
    }),
  });
  const providers: ILinkProvider[] = [];
  const selection = { text: "", range: undefined as unknown };
  const terminal = {
    element,
    cols: COLS,
    rows: ROWS.length,
    modes: { mouseTrackingMode },
    options: {} as Terminal["options"],
    buffer: {
      active: {
        viewportY: 0,
        getLine: (y: number) =>
          ROWS[y] === undefined
            ? undefined
            : { isWrapped: y === 2, translateToString: () => ROWS[y] },
      },
    },
    registerLinkProvider: (p: ILinkProvider) => {
      providers.push(p);
      return { dispose: () => {} };
    },
    getSelection: () => selection.text,
    getSelectionPosition: () => selection.range,
  };
  registerTerminalLinkProviders(terminal as unknown as Terminal, "a1");
  const fire = (type: string, col: number, row: number, init: object = {}) => {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      button: 2,
      clientX: col * 10 + 5,
      clientY: row * 10 + 5,
      ...init,
    });
    element.dispatchEvent(event);
    return event;
  };
  return { terminal, providers, selection, fire };
}

const menu = () => useLinkMenuStore.getState().menu;

beforeEach(() => {
  closeLinkMenu();
  openTerminalUrl.mockClear();
  queryClient.clear();
});

describe("right-click on a link", () => {
  it("opens the link menu with the URL alone, in place of the pane's", () => {
    const { fire } = setup();
    const event = fire("contextmenu", 10, 0);
    expect(menu()).toMatchObject({ url: "https://example.com/web/", agentId: "a1", x: 105, y: 5 });
    expect(event.defaultPrevented).toBe(true);
    expect(event.cancelBubble).toBe(true);
  });

  it("takes a wrapped URL whole, from either row", () => {
    const { fire } = setup();
    for (const row of [1, 2]) {
      closeLinkMenu();
      fire("contextmenu", 3, row);
      expect(menu()?.url).toBe(LONG);
    }
  });

  it("leaves the rest of the terminal to the pane's menu", () => {
    const { fire } = setup();
    expect(fire("contextmenu", 1, 0).defaultPrevented).toBe(false);
    fire("contextmenu", 3, 3);
    expect(menu()).toBeNull();
  });

  it("leaves a selection of several words to the pane's menu, not the word of the link", () => {
    const { fire, selection } = setup();
    selection.range = { start: { x: 0, y: 0 }, end: { x: 36, y: 0 } };
    selection.text = ROWS[0] as string;
    fire("contextmenu", 10, 0);
    expect(menu()).toBeNull();
    fire("contextmenu", 3, 1);
    expect(menu()?.url).toBe(LONG);
    closeLinkMenu();
    selection.text = "(https://example.com/web/),";
    fire("contextmenu", 10, 0);
    expect(menu()?.url).toBe("https://example.com/web/");
  });

  it("uses where an OSC 8 link goes, not its text", () => {
    const { fire, terminal } = setup();
    const range = { start: { x: 1, y: 4 }, end: { x: 7, y: 4 } };
    const event = { clientX: 0, clientY: 0 } as MouseEvent;
    Object.assign(terminal.element, { getBoundingClientRect: () => ({}) });
    vi.stubGlobal("document", { createElement: () => ({ style: {}, remove: () => {} }) });
    Object.assign(terminal.element, { appendChild: () => {} });
    terminal.options.linkHandler?.hover?.(event, "https://real.example.com/", range);
    fire("contextmenu", 3, 3);
    expect(menu()?.url).toBe("https://real.example.com/");
    // Scrolled away with no `leave`: the pointer is on another link now
    closeLinkMenu();
    fire("contextmenu", 10, 0);
    expect(menu()?.url).toBe("https://example.com/web/");
    closeLinkMenu();
    terminal.options.linkHandler?.leave?.(event, "https://real.example.com/", range);
    fire("contextmenu", 3, 3);
    expect(menu()).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe("the press that opens the menu", () => {
  it("never opens the link when it is released", () => {
    const { providers } = setup();
    providers[0]?.provideLinks(1, (links) => {
      const [link] = links ?? [];
      link?.activate({ button: 2, ctrlKey: false } as MouseEvent, "");
      expect(openTerminalUrl).not.toHaveBeenCalled();
      link?.activate({ button: 0, ctrlKey: false } as MouseEvent, "");
      expect(openTerminalUrl).toHaveBeenCalledWith("a1", "https://example.com/web/", "pane");
    });
    expect(openTerminalUrl).toHaveBeenCalledTimes(1);
  });

  it("does not open it under a TUI that tracks the mouse either", () => {
    const { fire } = setup("vt200");
    fire("mousedown", 10, 0, { button: 2 });
    expect(openTerminalUrl).not.toHaveBeenCalled();
    fire("mousedown", 3, 2, { button: 0 });
    expect(openTerminalUrl).toHaveBeenCalledWith("a1", LONG, "pane");
  });
});

describe("a click on a URL with the setting on Ask", () => {
  const left = { button: 0, ctrlKey: false, metaKey: false, shiftKey: false };

  it("shows the menu, from xterm's link and under a TUI that tracks the mouse", () => {
    queryClient.setQueryData(["settings"], { terminalUrlClick: "ask" });
    const { providers } = setup();
    providers[0]?.provideLinks(1, (links) => {
      const release = Object.assign(new Event("mouseup"), { ...left, clientX: 9, clientY: 5 });
      links?.[0]?.activate(release as unknown as MouseEvent, "");
      // xterm ends its drag selection on this event, further up
      expect(release.cancelBubble).toBe(false);
    });
    expect(menu()).toMatchObject({ url: "https://example.com/web/", x: 9 });
    closeLinkMenu();
    setup("vt200").fire("mousedown", 10, 0, left);
    expect(menu()?.url).toBe("https://example.com/web/");
    expect(openTerminalUrl).not.toHaveBeenCalled();
  });
});
