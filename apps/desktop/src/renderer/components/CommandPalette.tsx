import { Input } from "@exegol/ui";
import * as Dialog from "@radix-ui/react-dialog";
import { Cuboid, Keyboard, Search, Terminal } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useProjects } from "../hooks/use-trpc";
import { appKeys } from "../lib/keymap";
import { type PointerAnchor, pointerTakeover } from "../lib/pointer-takeover";
import { runCommandInNewTab } from "../lib/spawn-shell";
import { useAppStore } from "../stores/app";
import {
  CATEGORY_LABELS,
  type Command,
  type CommandCategory,
  useCommands,
} from "./command-palette-commands";

// ─── Fuzzy Filter ────────��──────────────────────────────────────────────────

function fuzzyMatch(query: string, text: string): boolean {
  const q = query.toLowerCase();
  const t = text.toLowerCase();
  let qi = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) qi++;
  }
  return qi === q.length;
}

// ─── Project Search (async) ��────────────────────────────────────────────────

function useProjectSearch(query: string, close: () => void) {
  const { data: projects, isError } = useProjects();

  const results = useMemo((): Command[] => {
    if (!projects || query.length < 2) return [];
    return projects
      .filter(
        (p) => p.name.toLowerCase().includes(query.toLowerCase()) || fuzzyMatch(query, p.name),
      )
      .slice(0, 5)
      .map((p) => ({
        id: `project:${p.id}`,
        label: p.name,
        category: "project" as CommandCategory,
        icon: Cuboid,
        action: () => {
          useAppStore.getState().setActiveProject(p.id);
          close();
        },
      }));
  }, [projects, query, close]);
  return { results, failed: isError && !projects && query.length >= 2 };
}

// ─── Component ───────────────────────────────────────��──────────────────────

export function CommandPalette() {
  const open = useAppStore((s) => s.commandPaletteOpen);
  const setOpen = useAppStore((s) => s.setCommandPaletteOpen);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const pointerAnchor = useRef<PointerAnchor>(null);
  const lastPointer = useRef<{ x: number; y: number } | null>(null);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setSelectedIndex(0);
  }, [setOpen]);

  // Every way the palette closes (Esc, a command, the Cmd+K toggle) frees the pointer again
  useEffect(() => {
    if (open) return;
    pointerAnchor.current = null;
    lastPointer.current = null;
  }, [open]);

  const commands = useCommands(close, open);
  const { results: projectResults, failed: noProjects } = useProjectSearch(query, close);

  const filtered = useMemo(() => {
    const all = [...commands, ...projectResults];
    if (!query) return all.filter((c) => c.category !== "project");
    return all.filter((c) => fuzzyMatch(query, c.label));
  }, [commands, projectResults, query]);

  // Group by category for display
  const grouped = useMemo(() => {
    const groups: { category: CommandCategory; items: Command[] }[] = [];
    const seen = new Set<CommandCategory>();
    for (const cmd of filtered) {
      if (!seen.has(cmd.category)) {
        seen.add(cmd.category);
        groups.push({ category: cmd.category, items: [] });
      }
      groups.find((g) => g.category === cmd.category)?.items.push(cmd);
    }
    return groups;
  }, [filtered]);

  // The keys walk the rows as shown: grouping moves a command away from its place in `filtered`
  const shown = useMemo(() => grouped.flatMap((g) => g.items), [grouped]);
  // The commands and projects shown can change under the same query: the index stays inside them
  const active = Math.max(0, Math.min(selectedIndex, shown.length - 1));

  // Scroll selected item into view
  useEffect(() => {
    listRef.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  // T96: Bang command — execute shell command when query starts with "!"
  const executeBangCommand = useCallback(
    async (cmd: string) => {
      const projectId = useAppStore.getState().activeProjectId;
      if (!projectId) return;
      close();
      try {
        await runCommandInNewTab(projectId, cmd);
      } catch (err) {
        console.error("[BangCommand] Failed:", err);
      }
    },
    [close],
  );

  const isBangCommand = query.startsWith("!");

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        pointerAnchor.current = lastPointer.current ?? "pending";
      }
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex(Math.max(0, Math.min(active + 1, shown.length - 1)));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex(Math.max(active - 1, 0));
      } else if (e.key === "Enter") {
        e.preventDefault();
        // T96: Bang command — ! prefix executes as shell
        if (isBangCommand && query.length > 1) {
          executeBangCommand(query.slice(1).trim());
        } else {
          shown[active]?.action();
        }
      }
    },
    [shown, active, isBangCommand, query, executeBangCommand],
  );

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        if (!v) close();
        else setOpen(true);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content
          className="fixed left-1/2 top-[15%] z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 overflow-hidden rounded-xl border shadow-2xl"
          style={{ background: "var(--bg-secondary)", borderColor: "var(--border)" }}
          onKeyDown={handleKeyDown}
          onPointerMove={(e) => {
            lastPointer.current = { x: e.screenX, y: e.screenY };
          }}
          aria-label="Command palette"
        >
          <Dialog.Title className="sr-only">Command Palette</Dialog.Title>

          {/* Search input */}
          <div
            className="flex items-center gap-2 border-b px-3"
            style={{ borderColor: "var(--border)" }}
          >
            {isBangCommand ? (
              <Terminal className="h-4 w-4 shrink-0 text-accent" />
            ) : (
              <Search className="h-4 w-4 shrink-0" style={{ color: "var(--text-muted)" }} />
            )}
            <Input
              ref={inputRef}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedIndex(0);
              }}
              placeholder="Type a command, search, or !shell-command..."
              className="h-11 border-0 bg-transparent text-sm shadow-none outline-none focus-visible:ring-0"
              style={{ color: "var(--text-primary)" }}
              autoFocus
            />
          </div>

          {/* T96: Bang command hint */}
          {isBangCommand && (
            <div className="flex items-center gap-2 border-b border-border/50 px-3 py-2 text-[11px] text-accent">
              <Terminal className="h-3.5 w-3.5" />
              <span>
                Press{" "}
                <kbd className="rounded border border-border bg-bg-tertiary px-1 text-[10px]">
                  Enter
                </kbd>{" "}
                to run in a new terminal tab
              </span>
            </div>
          )}

          {/* Results */}
          <div ref={listRef} className="max-h-72 overflow-y-auto p-1">
            {noProjects && !isBangCommand && (
              <p className="px-3 py-2 text-[11px] text-text-muted">
                The projects could not be loaded, so none are listed
              </p>
            )}
            {filtered.length === 0 && !isBangCommand && (
              <div className="px-3 py-6 text-center text-sm" style={{ color: "var(--text-muted)" }}>
                No results found
              </div>
            )}

            {grouped.map((group) => {
              let globalIndex = 0;
              for (const g of grouped) {
                if (g.category === group.category) break;
                globalIndex += g.items.length;
              }

              return (
                <div key={group.category}>
                  <div
                    className="px-3 py-1.5 text-xs font-medium uppercase tracking-wider"
                    style={{ color: "var(--text-muted)" }}
                  >
                    {CATEGORY_LABELS[group.category]}
                  </div>
                  {group.items.map((cmd, i) => {
                    const idx = globalIndex + i;
                    const isSelected = idx === active;
                    const Icon = cmd.icon;
                    return (
                      <button
                        key={cmd.id}
                        type="button"
                        data-index={idx}
                        className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors"
                        style={{
                          color: "var(--text-primary)",
                          background: isSelected ? "var(--bg-hover)" : "transparent",
                        }}
                        onClick={() => cmd.action()}
                        // After the keys moved the selection, only a pointer that really moved takes it back
                        onPointerMove={(e) => {
                          const turn = pointerTakeover(pointerAnchor.current, {
                            x: e.screenX,
                            y: e.screenY,
                          });
                          pointerAnchor.current = turn.anchor;
                          if (turn.selects && idx !== active) setSelectedIndex(idx);
                        }}
                        // A row reached with Tab is the one Enter runs
                        onFocus={() => setSelectedIndex(idx)}
                      >
                        <Icon className="h-4 w-4 shrink-0" style={{ color: "var(--text-muted)" }} />
                        <span className="flex-1 truncate">{cmd.label}</span>
                        {cmd.shortcut && (
                          <kbd
                            className="rounded px-1.5 py-0.5 text-xs"
                            style={{
                              background: "var(--bg-tertiary)",
                              color: "var(--text-muted)",
                            }}
                          >
                            {appKeys(cmd.shortcut)}
                          </kbd>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>

          {/* Footer hint */}
          <div
            className="flex items-center justify-between border-t px-3 py-1.5 text-xs"
            style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
          >
            <span>↑↓ navigate · ↵ select · esc close</span>
            <div className="flex items-center gap-1">
              <Keyboard className="h-3 w-3" />
              <span>{appKeys("⌘K")}</span>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
