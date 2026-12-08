import type { GenUiAnswer, GenUiForm, GenUiValue, GenUiView } from "@exegol/shared";
import { Button, Input } from "@exegol/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { LoadingSpinner } from "./components/common";
import { ChecklistBody } from "./components/gen-ui/GenUiChecklist";
import { FormBody, formProblems } from "./components/gen-ui/GenUiForm";
import { GenUiHeader, genUiPanelId, genUiTabId } from "./components/gen-ui/GenUiHeader";
import { TableBody } from "./components/gen-ui/GenUiTable";
import { useLatest } from "./hooks/use-latest";
import { useMountEffect } from "./hooks/use-mount-effect";
import { IS_MAC } from "./lib/keymap";

const KEY = ["genui"];
// No terminal in this window, so Ctrl alone is free off macOS
const SEND_KEYS = IS_MAC ? "Cmd+Enter" : "Ctrl+Enter";

/** What the person has entered in one tab, kept while another tab is shown */
type Draft = {
  checked: string[];
  notes: Record<string, string>;
  values: Record<string, GenUiValue>;
  dismissing: boolean;
  reason: string;
  tried: boolean;
};

function initialDraft(view: GenUiView): Draft {
  return {
    checked:
      view.kind === "checklist" ? view.spec.items.filter((i) => i.checked).map((i) => i.id) : [],
    notes: {},
    values: view.kind === "form" ? initialValues(view.spec) : {},
    dismissing: false,
    reason: "",
    tried: false,
  };
}

/** T240: a project's window, a tab per session that asked. Agent text is shown as plain text */
export function FloatingGenUi() {
  const queryClient = useQueryClient();
  const ids = useId();
  const { data: views = [], isLoading } = useQuery({
    queryKey: KEY,
    queryFn: window.api.genUi.get,
  });
  const [picked, setPicked] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  useMountEffect(() =>
    window.api.genUi.onChanged(() => void queryClient.invalidateQueries({ queryKey: KEY })),
  );
  if (isLoading) return <LoadingSpinner label="Loading..." className="h-full" />;
  // The newest tab unless the person picked one that is still open
  const active = views.find((v) => v.id === picked) ?? views.at(-1);
  if (!active) {
    return <p className="p-4 text-xs text-text-muted">Nothing to answer here anymore.</p>;
  }
  const draft = drafts[active.id] ?? initialDraft(active);
  const setDraft = (change: Partial<Draft> | ((d: Draft) => Partial<Draft>)) =>
    setDrafts((all) => {
      const cur = all[active.id] ?? initialDraft(active);
      return {
        ...all,
        [active.id]: { ...cur, ...(typeof change === "function" ? change(cur) : change) },
      };
    });
  return (
    <div className="flex h-full flex-col bg-bg-primary text-xs">
      <GenUiHeader views={views} active={active} onPick={setPicked} ids={ids} />
      {/* Only the shown tab mounts; the others keep their drafts above */}
      {views.map((v) => (
        <div
          key={v.id}
          id={genUiPanelId(ids, v.id)}
          role="tabpanel"
          aria-labelledby={genUiTabId(ids, v.id)}
          hidden={v.id !== active.id}
          className={v.id === active.id ? "flex min-h-0 flex-1 flex-col" : undefined}
        >
          {v.id === active.id && <GenUiBody view={v} draft={draft} setDraft={setDraft} />}
        </div>
      ))}
    </div>
  );
}

function GenUiBody({
  view,
  draft,
  setDraft,
}: {
  view: GenUiView;
  draft: Draft;
  setDraft: (change: Partial<Draft> | ((d: Draft) => Partial<Draft>)) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const checked = new Set(draft.checked);

  const problems = view.kind === "form" ? formProblems(view.spec, draft.values) : {};
  const blocked = Object.keys(problems).length > 0;

  const send = async (answer: GenUiAnswer) => {
    setSending(true);
    const res = await window.api.genUi.answer(view.id, answer).catch(() => ({ error: "Not sent" }));
    setSending(false);
    if (res.error) setError(res.error);
  };
  const submit = () => {
    // Send is hidden while a dismissal is being written: the shortcut follows the button
    if (draft.dismissing) return;
    setDraft({ tried: true });
    if (blocked || sending) return;
    void send(
      view.kind === "form"
        ? { action: "submit", values: filled(draft.values) }
        : { action: "submit", checked: draft.checked, notes: draft.notes },
    );
  };
  const dismiss = () =>
    send({ action: "dismiss", ...(draft.reason.trim() ? { reason: draft.reason } : {}) });
  const keysRef = useLatest({ submit, send });

  const toggle = (id: string) =>
    setDraft((d) => {
      const one = view.kind === "table" && view.spec.select === "one";
      const on = d.checked.includes(id);
      return { checked: on ? d.checked.filter((x) => x !== id) : one ? [id] : [...d.checked, id] };
    });
  const note = (id: string, text: string) =>
    setDraft((d) => ({ notes: { ...d.notes, [id]: text } }));

  useMountEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape") void keysRef.current.send({ action: "dismiss" });
      else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        keysRef.current.submit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // The window takes its content's height: chrome around the scroll area plus what it holds
  useMountEffect(() => {
    const scroll = scrollRef.current;
    const content = contentRef.current;
    if (!scroll || !content) return;
    let frame = 0;
    const fit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const chrome = document.documentElement.clientHeight - scroll.clientHeight;
        window.api.genUi.fit(chrome + content.offsetHeight);
      });
    };
    const observer = new ResizeObserver(fit);
    observer.observe(content);
    observer.observe(scroll);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  });

  const total =
    view.kind === "checklist"
      ? view.spec.items.length
      : view.kind === "table"
        ? view.spec.rows.length
        : 0;
  const selectable =
    view.kind === "checklist" || (view.kind === "table" && (view.spec.select ?? "none") !== "none");

  return (
    <>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
        <div ref={contentRef} className="flex flex-col gap-3 px-4 py-3">
          <h1 className="whitespace-pre-wrap break-words text-base font-semibold leading-snug text-text-primary">
            {view.title}
          </h1>
          {view.kind === "checklist" ? (
            <ChecklistBody
              spec={view.spec}
              checked={checked}
              notes={draft.notes}
              onToggle={toggle}
              onNote={note}
            />
          ) : view.kind === "table" ? (
            <TableBody
              spec={view.spec}
              selected={checked}
              notes={draft.notes}
              onToggle={toggle}
              onNote={note}
            />
          ) : (
            <FormBody
              spec={view.spec}
              values={draft.values}
              problems={problems}
              showProblems={draft.tried}
              onChange={(id, v) => setDraft((d) => ({ values: { ...d.values, [id]: v } }))}
            />
          )}
        </div>
      </div>
      <footer className="shrink-0 border-t border-border bg-bg-secondary px-4 py-2.5">
        {error && <p className="pb-2 text-[11px] text-error">{error}</p>}
        {draft.dismissing && (
          <Input
            autoFocus
            value={draft.reason}
            onChange={(e) => setDraft({ reason: e.target.value })}
            placeholder="Why (optional)"
            className="mb-2 h-7 text-xs"
          />
        )}
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[11px] text-text-muted">
            {selectable
              ? `${checked.size} of ${total} selected`
              : blocked
                ? "Fill in the required fields"
                : `${SEND_KEYS} to send`}
          </span>
          <Button
            size="sm"
            variant="ghost"
            disabled={sending}
            onClick={() => (draft.dismissing ? void dismiss() : setDraft({ dismissing: true }))}
          >
            {draft.dismissing ? "Dismiss now" : "Dismiss"}
          </Button>
          {!draft.dismissing && (
            <Button
              size="sm"
              disabled={sending || blocked}
              onClick={submit}
              title={blocked ? "Fill in the required fields" : `Send (${SEND_KEYS})`}
            >
              Send
            </Button>
          )}
        </div>
      </footer>
    </>
  );
}

/** An emptied number box is no answer, not "" */
const filled = (values: Record<string, GenUiValue>) =>
  Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ""));

function initialValues(spec: GenUiForm): Record<string, GenUiValue> {
  const out: Record<string, GenUiValue> = {};
  for (const f of spec.fields) {
    if (f.default !== undefined) out[f.id] = f.default;
    else if (f.type === "checkbox") out[f.id] = false;
  }
  return out;
}
