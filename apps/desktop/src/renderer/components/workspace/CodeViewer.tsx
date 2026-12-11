import { pathBase } from "@exegol/shared";
import { cn } from "@exegol/ui";
import Editor, { loader } from "@monaco-editor/react";
import { Code2, Eye, ListTree, RefreshCw } from "lucide-react";
import * as monaco from "monaco-editor";
import { useEffect, useMemo, useRef, useState } from "react";
import { Streamdown } from "streamdown";
import { useLatest } from "../../hooks/use-latest";
import { useMountEffect } from "../../hooks/use-mount-effect";
import { registerTextEditor } from "../../lib/dictation/editors";
import type { EditorSpot, FilesView } from "../../stores/workspace";
import { HtmlPreview } from "./HtmlPreview";
import { JsonTree } from "./JsonTree";

// Use local monaco-editor instance instead of CDN
loader.config({ monaco });

// ─── Language Detection ─────────────────────────────────────────────────────

const EXT_TO_MONACO_LANG: Record<string, string> = {
  ".ts": "typescript",
  ".tsx": "typescript",
  ".js": "javascript",
  ".jsx": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".rs": "rust",
  ".py": "python",
  ".go": "go",
  ".css": "css",
  ".scss": "scss",
  ".less": "less",
  ".html": "html",
  ".htm": "html",
  ".json": "json",
  ".jsonc": "jsonc",
  ".toml": "ini",
  ".yaml": "yaml",
  ".yml": "yaml",
  ".sh": "shell",
  ".bash": "shell",
  ".zsh": "shell",
  ".c": "c",
  ".cpp": "cpp",
  ".h": "c",
  ".hpp": "cpp",
  ".java": "java",
  ".kt": "kotlin",
  ".swift": "swift",
  ".rb": "ruby",
  ".lua": "lua",
  ".sql": "sql",
  ".graphql": "graphql",
  ".gql": "graphql",
  ".xml": "xml",
  ".svg": "xml",
  ".md": "markdown",
  ".mdx": "markdown",
  ".dockerfile": "dockerfile",
  ".env": "shell",
  ".gitignore": "plaintext",
  ".vue": "html",
  ".svelte": "html",
};

function getMonacoLanguage(fileName: string): string {
  const ext = fileName.slice(fileName.lastIndexOf(".")).toLowerCase();
  const base = pathBase(fileName).toLowerCase();
  if (base === "dockerfile") return "dockerfile";
  if (base === ".env" || base.startsWith(".env.")) return "shell";
  return EXT_TO_MONACO_LANG[ext] ?? "plaintext";
}

function isMarkdown(fileName: string): boolean {
  const ext = fileName.slice(fileName.lastIndexOf(".")).toLowerCase();
  return ext === ".md" || ext === ".mdx";
}

const HTML_EXT = /\.html?$/i;

// ─── Monaco Code Viewer ────────────────────────────────────────────────────

interface EditProps {
  /** Given: the editor is writable and reports every change */
  onChange?: (value: string) => void;
  /** Cmd/Ctrl+S inside the editor */
  onSave?: () => void;
  /** Scroll to and select this 1-based line (a text search hit) */
  revealLine?: number;
}

/** Where the editor goes back to, and where it reports leaving from */
interface SpotProps {
  path?: string;
  spot?: EditorSpot;
  onLeave?: (spot: EditorSpot) => void;
}

function revealAt(editor: monaco.editor.IStandaloneCodeEditor, line: number | undefined) {
  if (!line) return;
  editor.revealLineInCenter(line);
  const end = editor.getModel()?.getLineMaxColumn(line) ?? 1;
  editor.setSelection(new monaco.Selection(line, 1, line, end));
}

function MonacoViewer({
  content,
  language,
  onChange,
  onSave,
  revealLine,
  path,
  spot,
  onLeave,
}: { content: string; language: string } & EditProps & SpotProps) {
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  // Monaco keeps the command from mount: read the latest save through a ref
  const saveRef = useLatest(onSave);
  const readOnly = !onChange;
  // Kept on every move: the editor may be disposed before this unmounts
  const spotRef = useRef<EditorSpot | null>(null);
  const leaveRef = useLatest(onLeave);
  useMountEffect(() => () => {
    if (spotRef.current) leaveRef.current?.(spotRef.current);
  });

  useEffect(() => {
    if (editorRef.current) revealAt(editorRef.current, revealLine);
  }, [revealLine]);

  // Memoized: the editor calls updateOptions whenever this object changes, so on every keystroke
  const options = useMemo<monaco.editor.IStandaloneEditorConstructionOptions>(
    () => ({
      readOnly,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      fontSize: 12,
      lineNumbers: "on",
      renderLineHighlight: readOnly ? "none" : "line",
      overviewRulerLanes: 0,
      hideCursorInOverviewRuler: true,
      scrollbar: {
        vertical: "auto",
        horizontal: "auto",
      },
      domReadOnly: readOnly,
      contextmenu: !readOnly,
      folding: true,
      wordWrap: "off",
      padding: { top: 8 },
    }),
    [readOnly],
  );

  return (
    <Editor
      height="100%"
      language={language}
      value={content}
      theme="vs-dark"
      onChange={(value) => onChange?.(value ?? "")}
      onMount={(editor) => {
        editorRef.current = editor;
        editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => saveRef.current?.());
        if (spot && spot.path === path && !revealLine) {
          editor.setPosition({ lineNumber: spot.line, column: spot.column });
          editor.setScrollTop(spot.scrollTop);
        }
        revealAt(editor, revealLine);
        if (path) {
          const track = () => {
            const pos = editor.getPosition();
            if (!pos) return;
            const scrollTop = editor.getScrollTop();
            spotRef.current = { path, line: pos.lineNumber, column: pos.column, scrollTop };
          };
          editor.onDidChangeCursorPosition(track);
          editor.onDidScrollChange(track);
        }
        const node = editor.getDomNode();
        if (node) {
          const unregister = registerTextEditor({
            node,
            insert: (text) => {
              if (editor.getOption(monaco.editor.EditorOption.readOnly)) return false;
              const selections = editor.getSelections() ?? [];
              editor.executeEdits(
                "dictation",
                selections.map((range) => ({ range, text, forceMoveMarkers: true })),
              );
              editor.focus();
              return true;
            },
          });
          editor.onDidDispose(unregister);
        }
      }}
      loading={
        <div className="flex h-full items-center justify-center text-xs text-text-muted">
          Loading editor...
        </div>
      }
      options={options}
    />
  );
}

// ─── Markdown Renderer ─────────────────────────────────────────────────────

function MarkdownViewer({ content }: { content: string }) {
  return (
    <div className="prose prose-invert prose-sm max-w-none overflow-auto p-4 text-text-primary prose-headings:text-text-primary prose-a:text-accent prose-strong:text-text-primary prose-code:rounded prose-code:bg-bg-tertiary prose-code:px-1 prose-code:py-0.5 prose-code:text-[12px] prose-code:text-accent prose-pre:bg-bg-tertiary prose-pre:text-[12px]">
      <Streamdown>{content}</Streamdown>
    </div>
  );
}

// ─── Main CodeViewer ───────────────────────────────────────────────────────

interface CodeViewerProps extends EditProps {
  content: string;
  fileName: string | null;
  /** The files pane's saved view: Code/rendered, editor spot, scripts in the HTML preview */
  view?: FilesView;
  onViewChange?: (patch: Partial<FilesView>) => void;
  /** Changes when the file on disk does: the HTML preview reloads */
  version?: number;
}

const JSON_EXT = /\.(json|jsonc|geojson|webmanifest)$/i;
const JSONL_EXT = /\.(jsonl|ndjson)$/i;

function ModeButton({
  active,
  onClick,
  icon: Icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof Code2;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium transition-colors",
        active ? "bg-white/10 text-text-primary" : "text-text-muted hover:text-text-secondary",
      )}
    >
      <Icon className="h-3 w-3" />
      {label}
    </button>
  );
}

export function CodeViewer({
  content,
  fileName,
  onChange,
  onSave,
  revealLine,
  view,
  onViewChange,
  version,
}: CodeViewerProps) {
  const edit = {
    onChange,
    onSave,
    revealLine,
    path: fileName ?? undefined,
    spot: view?.cursor,
    onLeave: onViewChange ? (cursor: EditorSpot) => onViewChange({ cursor }) : undefined,
  };
  const language = fileName ? getMonacoLanguage(fileName) : "plaintext";
  // Files with a rendered view: markdown and HTML (Preview), JSON/JSONL (Tree, shown first)
  const rendered = !fileName
    ? null
    : isMarkdown(fileName)
      ? ({ kind: "markdown", label: "Preview", icon: Eye, first: false } as const)
      : HTML_EXT.test(fileName)
        ? ({ kind: "html", label: "Preview", icon: Eye, first: false } as const)
        : JSON_EXT.test(fileName) || JSONL_EXT.test(fileName)
          ? ({ kind: "tree", label: "Tree", icon: ListTree, first: true } as const)
          : null;
  // Past 1MB the tree starts behind the Code tab: parsing is paid only on request
  const [showRendered, setShowRendered] = useState(
    view?.mode && !revealLine
      ? view.mode === "rendered"
      : (rendered?.first ?? false) && content.length < 1_000_000 && !revealLine,
  );
  const [reloads, setReloads] = useState(0);
  const showMode = (next: boolean) => {
    setShowRendered(next);
    onViewChange?.({ mode: next ? "rendered" : "code" });
  };
  const [runScripts, setRunScripts] = useState(view?.runScripts ?? false);

  if (!fileName || !rendered) {
    return <MonacoViewer content={content} language={language} {...edit} />;
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-7 shrink-0 items-center gap-1 border-b border-border bg-bg-tertiary px-2">
        <ModeButton
          active={!showRendered}
          onClick={() => showMode(false)}
          icon={Code2}
          label="Code"
        />
        <ModeButton
          active={showRendered}
          onClick={() => showMode(true)}
          icon={rendered.icon}
          label={rendered.label}
        />
        {showRendered && rendered.kind === "html" && (
          <>
            <label
              className="ml-auto flex cursor-pointer items-center gap-1 text-[10px] text-text-muted"
              title="Scripts can only reach this project's files, never the network"
            >
              <input
                type="checkbox"
                checked={runScripts}
                onChange={(e) => {
                  setRunScripts(e.target.checked);
                  onViewChange?.({ runScripts: e.target.checked });
                }}
                className="h-3 w-3"
              />
              Run scripts
            </label>
            <button
              type="button"
              onClick={() => setReloads((n) => n + 1)}
              className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-text-muted hover:bg-white/10 hover:text-text-secondary"
              title="Reload the preview"
            >
              <RefreshCw className="h-3 w-3" />
              Reload
            </button>
          </>
        )}
      </div>
      <div className="min-h-0 flex-1">
        {!showRendered ? (
          <MonacoViewer content={content} language={language} {...edit} />
        ) : rendered.kind === "html" ? (
          <HtmlPreview
            path={fileName}
            runScripts={runScripts}
            reloadKey={`${reloads}:${version ?? ""}`}
          />
        ) : rendered.kind === "markdown" ? (
          <MarkdownViewer content={content} />
        ) : (
          <JsonTree content={content} lines={JSONL_EXT.test(fileName)} />
        )}
      </div>
    </div>
  );
}
