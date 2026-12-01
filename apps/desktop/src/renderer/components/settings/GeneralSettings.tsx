import type { Settings } from "@exegol/shared";
import { cn, Input } from "@exegol/ui";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  Bell,
  Check,
  GitBranch,
  HardDrive,
  Loader2,
  MessageSquare,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  Sun,
} from "lucide-react";
import { useState } from "react";
import { appKeys, IS_MAC, PLATFORM } from "../../lib/keymap";
import { openInBrowser } from "../../lib/open-in-browser";
import { displayAccelerator } from "../../lib/shortcuts";
import { trpcInvoke } from "../../lib/trpc-client";
import { Kbd } from "../common/Kbd";
import { IdePicker } from "./IdePicker";
import { SessionsSection } from "./SessionsSection";
import { SECTION_HEADING, SwitchRow } from "./settings-ui";

const THEME_OPTIONS = [
  { value: "dark", label: "Dark", icon: Moon },
  { value: "dark-black", label: "OLED Black", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "system", label: "System", icon: Palette },
] as const;

/** Electron accelerator for a key press, or null while only modifiers are held */
function acceleratorFor(e: React.KeyboardEvent): string | null {
  const key = e.key;
  if (["Meta", "Control", "Shift", "Alt"].includes(key)) return null;
  const mods = [
    // Off macOS the Windows/Super key is no CommandOrControl: that would save Ctrl
    e.metaKey && (IS_MAC ? "CommandOrControl" : "Super"),
    e.ctrlKey && !(IS_MAC && e.metaKey) && "Control",
    e.altKey && "Alt",
    e.shiftKey && "Shift",
  ].filter(Boolean);
  if (mods.length === 0) return null; // a bare key as a global hotkey would swallow typing
  // e.code keeps the letter when Option turns e.key into a symbol
  const base = /^Key[A-Z]$/.test(e.code)
    ? e.code.slice(3)
    : /^Digit\d$/.test(e.code)
      ? e.code.slice(5)
      : key.length === 1
        ? key.toUpperCase()
        : key;
  return [...mods, base].join("+");
}

/**
 * Press the combination to set it: saved once, when complete. Typing it as text saved every
 * keystroke, and a half-typed accelerator unregistered the working hotkey.
 */
function HotkeyRecorder({ onRecord }: { onRecord: (accelerator: string) => void }) {
  const [recording, setRecording] = useState(false);
  return (
    <button
      type="button"
      onClick={() => setRecording(true)}
      onBlur={() => setRecording(false)}
      onKeyDown={(e) => {
        if (!recording) return;
        e.preventDefault();
        if (e.key === "Escape") {
          setRecording(false);
          return;
        }
        const accelerator = acceleratorFor(e);
        if (!accelerator) return;
        setRecording(false);
        onRecord(accelerator);
      }}
      className={cn(
        "rounded border px-2 py-0.5 text-[10px]",
        recording
          ? "border-accent text-accent"
          : "border-border text-text-muted hover:text-text-secondary",
      )}
    >
      {recording ? "Press the keys... (Esc cancels)" : "Change"}
    </button>
  );
}

function KeyCombo({ combo }: { combo: string }) {
  // Parse "CommandOrControl+Shift+E" into visual keys (glyphs on macOS, words elsewhere)
  const parts = !IS_MAC
    ? displayAccelerator(combo).split("+")
    : combo.split("+").map((part) => {
        switch (part.toLowerCase()) {
          case "commandorcontrol":
          case "command":
          case "cmd":
            return "⌘";
          case "control":
          case "ctrl":
            return "⌃";
          case "shift":
            return "⇧";
          case "alt":
          case "option":
            return "⌥";
          case "meta":
            return "⌘";
          default:
            return part.toUpperCase();
        }
      });

  return (
    <div className="flex items-center gap-0.5">
      {parts.map((key, pos) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: position is the only unique identifier for key parts
        <Kbd key={pos}>{key}</Kbd>
      ))}
    </div>
  );
}

// ─── Component ──────────────────────────────────────────────────────────────

interface GeneralSettingsProps {
  settings: Settings;
  onChange: (updates: Partial<Settings>) => void;
}

export function GeneralSettings({ settings, onChange }: GeneralSettingsProps) {
  return (
    <div className="space-y-6">
      {/* Theme + Hotkey in same row */}
      <div className="flex items-start gap-6">
        <div>
          <h3 className={SECTION_HEADING}>Theme</h3>
          <div className="flex gap-2">
            {THEME_OPTIONS.map((opt) => {
              const isActive = settings.theme === opt.value;
              const Icon = opt.icon;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChange({ theme: opt.value as Settings["theme"] })}
                  className={cn(
                    "flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium transition-all",
                    isActive
                      ? "border-accent bg-accent/10 text-accent"
                      : "border-border bg-bg-secondary text-text-muted hover:border-accent/30 hover:bg-white/5",
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <h3 className={SECTION_HEADING}>Global Hotkey</h3>
          <div className="flex items-center gap-3 rounded-xl border border-border bg-bg-secondary px-4 py-2.5">
            <KeyCombo combo={settings.globalHotkey} />
            <HotkeyRecorder onRecord={(globalHotkey) => onChange({ globalHotkey })} />
          </div>
        </div>
      </div>

      {/* IDE selector */}
      <div>
        <h3 className={SECTION_HEADING}>Default IDE</h3>
        <IdePicker
          value={settings.defaultIde}
          onChange={(ide) => ide && onChange({ defaultIde: ide })}
        />
        {settings.defaultIde === "custom" && (
          <div className="mt-2">
            <Input
              value={settings.customIdePath ?? ""}
              onChange={(e) => onChange({ customIdePath: e.target.value || null })}
              placeholder={
                PLATFORM === "win32" ? "C:\\Tools\\my-editor.exe" : "/usr/local/bin/my-editor"
              }
              className="border-[var(--border)] bg-[var(--bg-tertiary)] text-[var(--text-primary)]"
            />
          </div>
        )}
      </div>

      {/* Notifications */}
      <div>
        <h3 className={SECTION_HEADING}>Notifications</h3>
        <div className="flex flex-col gap-2">
          {[
            {
              key: "notificationsEnabled" as const,
              label: "System notifications",
              description: "Show OS-level notifications when agents finish",
              icon: Bell,
              value: settings.notificationsEnabled,
            },
            {
              key: "toastsEnabled" as const,
              label: "In-app toasts",
              description: "Show toast messages inside the app",
              icon: MessageSquare,
              value: settings.toastsEnabled,
            },
          ].map((opt) => (
            <SwitchRow
              key={opt.key}
              label={opt.label}
              description={opt.description}
              icon={opt.icon}
              value={opt.value}
              onToggle={() => onChange({ [opt.key]: !opt.value })}
            />
          ))}
        </div>
      </div>

      <div>
        <h3 className={SECTION_HEADING}>Worktrees</h3>
        <SwitchRow
          label="Save worktree work to its branch when an agent ends"
          description="Commits what is pending (never ignored files, likely secrets or files over 10 MB) and pushes the agent's own branch to origin, so the work is on the remote before any cleanup. Also used by the daily worktree sweep"
          icon={GitBranch}
          value={settings.saveWorktreeWork}
          onToggle={() => onChange({ saveWorktreeWork: !settings.saveWorktreeWork })}
        />
        <SwitchRow
          label="Free disk in idle worktrees"
          description="Once a day, removes node_modules, build output and caches (.next, dist, build, target, .turbo, coverage, __pycache__, .venv) from Exegol worktrees untouched for a day: clean, HEAD unmoved, no session or process in them. Your code and other files stay"
          icon={HardDrive}
          value={settings.worktreeJanitor}
          onToggle={() => onChange({ worktreeJanitor: !settings.worktreeJanitor })}
        />
      </div>

      <div>
        <h3 className={SECTION_HEADING}>Browser</h3>
        <SwitchRow
          label="Keep browser cache between launches"
          description="Off: each launch empties the HTTP and code caches of every project's browser panes, which Chromium never caps. Logins, cookies and site data stay. Settings > Storage shows each project's cache"
          icon={HardDrive}
          value={settings.keepBrowserCache}
          onToggle={() => onChange({ keepBrowserCache: !settings.keepBrowserCache })}
        />
      </div>

      <SessionsSection settings={settings} onChange={onChange} />

      {/* Ollama / Project Indexing status */}
      <OllamaStatusSection settings={settings} onChange={onChange} />

      <p className="text-[10px] text-text-muted">
        Every keyboard shortcut is in the Shortcuts tab (or press {appKeys("Cmd+/")} in the
        workspace).
      </p>
    </div>
  );
}

// ─── T100: Ollama Status Section ────────────────────────────────────────

interface OllamaStatus {
  available: boolean;
  modelInstalled: boolean;
  version?: string;
  error?: string;
}

function OllamaStatusSection({
  settings,
  onChange,
}: {
  settings: Pick<Settings, "ollamaUrl" | "ollamaModel">;
  onChange: (updates: Partial<Settings>) => void;
}) {
  const ollamaUrl = settings.ollamaUrl;
  const model = settings.ollamaModel;

  const {
    data: status,
    isLoading,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ["ollamaStatus", ollamaUrl, model],
    queryFn: () => trpcInvoke<OllamaStatus>("indexer.ollamaStatus", { url: ollamaUrl, model }),
    staleTime: 30_000,
    retry: false,
  });

  const isOk = status?.available && status.modelInstalled;

  return (
    <div>
      <h3 className={SECTION_HEADING}>Project Indexing (Ollama)</h3>
      <div className="space-y-3 rounded-xl border border-border bg-bg-secondary p-4">
        <p className="text-[10px] text-text-muted">
          Exegol can index your project files using local embeddings via Ollama. This enables
          semantic search for agents and PR review.
        </p>

        {/* Ollama URL */}
        <div className="flex items-center gap-3">
          <label
            className="shrink-0 text-[10px] font-medium text-text-secondary"
            htmlFor="ollama-url"
          >
            Ollama URL
          </label>
          <Input
            id="ollama-url"
            value={ollamaUrl}
            onChange={(e) => onChange({ ollamaUrl: e.target.value })}
            className="h-7 flex-1 border-[var(--border)] bg-[var(--bg-tertiary)] text-[10px] text-[var(--text-primary)]"
          />
        </div>

        {/* Model */}
        <div className="flex items-center gap-3">
          <label
            className="shrink-0 text-[10px] font-medium text-text-secondary"
            htmlFor="ollama-model"
          >
            Model
          </label>
          <Input
            id="ollama-model"
            value={model}
            onChange={(e) => onChange({ ollamaModel: e.target.value })}
            className="h-7 flex-1 border-[var(--border)] bg-[var(--bg-tertiary)] text-[10px] text-[var(--text-primary)]"
          />
        </div>

        {/* Status indicator */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="flex h-7 items-center gap-1.5 rounded-md border border-border bg-bg-tertiary px-2.5 text-[10px] font-medium text-text-secondary transition-colors hover:bg-white/5 disabled:opacity-50"
          >
            {isFetching ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
            {isLoading ? "Checking..." : "Verify Connection"}
          </button>

          {status && !isFetching && (
            <div className="flex items-center gap-1.5">
              {isOk ? (
                <>
                  <Check className="h-3.5 w-3.5 text-green-400" />
                  <span className="text-[10px] text-green-400">
                    Connected (v{status.version}) — {model} ready
                  </span>
                </>
              ) : status.available ? (
                <>
                  <AlertCircle className="h-3.5 w-3.5 text-amber-400" />
                  <span className="text-[10px] text-amber-400">{status.error}</span>
                </>
              ) : (
                <>
                  <AlertCircle className="h-3.5 w-3.5 text-red-400" />
                  <span className="text-[10px] text-red-400">{status.error}</span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Install hint */}
        {status && !status.available && (
          <div className="rounded-md border border-border/50 bg-bg-tertiary p-2.5 text-[10px] text-text-muted">
            <p className="font-medium text-text-secondary">Install Ollama:</p>
            <p className="mt-1">
              {IS_MAC && (
                <>
                  <code className="rounded bg-white/5 px-1 py-0.5">brew install ollama</code> or{" "}
                </>
              )}
              {IS_MAC ? "download" : "Download"} from{" "}
              <button
                type="button"
                onClick={() => openInBrowser("https://ollama.ai")}
                className="text-accent underline"
              >
                ollama.ai
              </button>
            </p>
            <p className="mt-1">
              Then run: <code className="rounded bg-white/5 px-1 py-0.5">ollama pull {model}</code>
            </p>
          </div>
        )}

        {status?.available && !status.modelInstalled && (
          <div className="rounded-md border border-amber-500/20 bg-amber-500/5 p-2.5 text-[10px] text-amber-300">
            Run: <code className="rounded bg-white/5 px-1 py-0.5">ollama pull {model}</code> to
            install the embedding model.
          </div>
        )}
      </div>
    </div>
  );
}
