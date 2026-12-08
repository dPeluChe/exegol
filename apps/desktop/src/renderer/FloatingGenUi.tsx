import type { GenUiAnswer, GenUiChecklist, GenUiForm, GenUiValue, GenUiView } from "@exegol/shared";
import { Button, Input } from "@exegol/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { LoadingSpinner } from "./components/common";
import { useLatest } from "./hooks/use-latest";
import { useMountEffect } from "./hooks/use-mount-effect";

const KEY = ["genui"];

/** T240: a project's window, a tab per session that asked. Agent text is shown as plain text */
export function FloatingGenUi() {
  const queryClient = useQueryClient();
  const { data: views = [], isLoading } = useQuery({
    queryKey: KEY,
    queryFn: window.api.genUi.get,
  });
  const [picked, setPicked] = useState<string | null>(null);
  useMountEffect(() =>
    window.api.genUi.onChanged(() => void queryClient.invalidateQueries({ queryKey: KEY })),
  );
  if (isLoading) return <LoadingSpinner label="Loading..." className="h-full" />;
  // The newest tab unless the person picked one that is still open
  const active = views.find((v) => v.id === picked) ?? views.at(-1);
  if (!active) {
    return <p className="p-4 text-xs text-text-muted">Nothing to answer here anymore.</p>;
  }
  return (
    <div className="flex h-full flex-col text-xs">
      <div className="flex items-center gap-1 border-b border-border px-2 py-1 text-[10px]">
        <div role="tablist" className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
          {views.map((v) => (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={v.id === active.id}
              onClick={() => setPicked(v.id)}
              className={`shrink-0 truncate rounded px-2 py-0.5 ${
                v.id === active.id
                  ? "bg-white/10 text-text-primary"
                  : "text-text-muted hover:bg-white/5 hover:text-text-secondary"
              }`}
            >
              {v.sessionName}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => window.api.genUi.focusSession(active.id)}
          className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-text-muted hover:bg-white/10 hover:text-text-primary"
        >
          <ExternalLink className="h-3 w-3" />
          Show session
        </button>
      </div>
      {/* Every tab stays mounted: a half-filled form survives switching tabs */}
      {views.map((v) => (
        <div
          key={v.id}
          role="tabpanel"
          className={v.id === active.id ? "min-h-0 flex-1" : "hidden"}
        >
          <GenUiBody view={v} active={v.id === active.id} />
        </div>
      ))}
    </div>
  );
}

function GenUiBody({ view, active }: { view: GenUiView; active: boolean }) {
  const activeRef = useLatest(active);
  const [checked, setChecked] = useState<Set<string>>(
    () =>
      new Set(
        view.kind === "checklist" ? view.spec.items.filter((i) => i.checked).map((i) => i.id) : [],
      ),
  );
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [values, setValues] = useState<Record<string, GenUiValue>>(() =>
    view.kind === "form" ? initialValues(view.spec) : {},
  );
  const [dismissing, setDismissing] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const send = async (answer: GenUiAnswer) => {
    setSending(true);
    const res = await window.api.genUi.answer(view.id, answer).catch(() => ({ error: "Not sent" }));
    setSending(false);
    if (res.error) setError(res.error);
  };
  const submit = () =>
    send(
      view.kind === "checklist"
        ? { action: "submit", checked: [...checked], notes }
        : { action: "submit", values: filled(values) },
    );
  const dismiss = () => send({ action: "dismiss", ...(reason.trim() ? { reason } : {}) });

  useMountEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && activeRef.current) void send({ action: "dismiss" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="flex h-full flex-col text-xs">
      <p className="whitespace-pre-wrap break-words px-3 pt-3 text-sm font-medium text-text-primary">
        {view.title}
      </p>
      <div className="flex-1 overflow-y-auto px-3 py-2">
        {view.kind === "checklist" ? (
          <ChecklistBody
            spec={view.spec}
            checked={checked}
            notes={notes}
            onToggle={(id) =>
              setChecked((s) => {
                const next = new Set(s);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                return next;
              })
            }
            onNote={(id, note) => setNotes((n) => ({ ...n, [id]: note }))}
          />
        ) : (
          <FormBody
            spec={view.spec}
            values={values}
            onChange={(id, v) => setValues((s) => ({ ...s, [id]: v }))}
          />
        )}
      </div>
      {error && <p className="px-3 pb-1 text-error">{error}</p>}
      <div className="flex flex-col gap-2 border-t border-border p-3">
        {dismissing && (
          <Input
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Why (optional)"
            className="h-7 text-xs"
          />
        )}
        <div className="flex items-center justify-end gap-2">
          <Button
            size="sm"
            variant="ghost"
            disabled={sending}
            onClick={() => (dismissing ? void dismiss() : setDismissing(true))}
          >
            Dismiss
          </Button>
          {!dismissing && (
            <Button size="sm" disabled={sending} onClick={() => void submit()}>
              Send
            </Button>
          )}
        </div>
      </div>
    </div>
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

function ChecklistBody({
  spec,
  checked,
  notes,
  onToggle,
  onNote,
}: {
  spec: GenUiChecklist;
  checked: Set<string>;
  notes: Record<string, string>;
  onToggle: (id: string) => void;
  onNote: (id: string, note: string) => void;
}) {
  const [noting, setNoting] = useState<string | null>(null);
  return (
    <ul className="flex flex-col gap-1.5">
      {spec.items.map((item) => (
        <li key={item.id} className="rounded px-1 py-1 hover:bg-white/5">
          <div className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={checked.has(item.id)}
              onChange={() => onToggle(item.id)}
              className="mt-0.5"
              aria-label={item.label}
            />
            <div className="min-w-0 flex-1">
              <p className="whitespace-pre-wrap break-words text-text-primary">{item.label}</p>
              {item.note && (
                <p className="whitespace-pre-wrap break-words text-[10px] text-text-muted">
                  {item.note}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setNoting(noting === item.id ? null : item.id)}
              className="shrink-0 rounded px-1 text-[10px] text-text-muted hover:bg-white/10"
            >
              {notes[item.id] ? "Note ✓" : "Note"}
            </button>
          </div>
          {noting === item.id && (
            <Input
              autoFocus
              value={notes[item.id] ?? ""}
              onChange={(e) => onNote(item.id, e.target.value)}
              placeholder="A note for the agent"
              className="mt-1 h-7 text-xs"
            />
          )}
        </li>
      ))}
    </ul>
  );
}

function FormBody({
  spec,
  values,
  onChange,
}: {
  spec: GenUiForm;
  values: Record<string, GenUiValue>;
  onChange: (id: string, v: GenUiValue) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      {spec.fields.map((f) => {
        const id = `genui-${f.id}`;
        const v = values[f.id];
        return (
          <div key={f.id} className="flex flex-col gap-1">
            <label htmlFor={id} className="whitespace-pre-wrap break-words text-text-secondary">
              {f.label}
              {f.required && <span className="text-error"> *</span>}
            </label>
            {f.type === "textarea" ? (
              <textarea
                id={id}
                value={typeof v === "string" ? v : ""}
                onChange={(e) => onChange(f.id, e.target.value)}
                rows={3}
                className="rounded border border-border bg-bg-secondary px-2 py-1 text-xs text-text-primary"
              />
            ) : f.type === "select" ? (
              <select
                id={id}
                value={typeof v === "string" ? v : ""}
                onChange={(e) => onChange(f.id, e.target.value)}
                className="h-7 rounded border border-border bg-bg-secondary px-1 text-xs text-text-primary"
              >
                <option value="" disabled>
                  Pick one
                </option>
                {f.options?.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            ) : f.type === "checkbox" ? (
              <input
                id={id}
                type="checkbox"
                checked={v === true}
                onChange={(e) => onChange(f.id, e.target.checked)}
                className="self-start"
              />
            ) : (
              <Input
                id={id}
                type={f.type === "number" ? "number" : "text"}
                value={v === undefined ? "" : String(v)}
                onChange={(e) =>
                  onChange(
                    f.id,
                    f.type === "number" && e.target.value !== ""
                      ? Number(e.target.value)
                      : e.target.value,
                  )
                }
                className="h-7 text-xs"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
