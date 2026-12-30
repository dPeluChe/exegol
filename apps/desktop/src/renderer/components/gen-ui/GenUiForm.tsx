import type { GenUiForm, GenUiValue } from "@exegol/shared";
import { GEN_UI_LIMITS } from "@exegol/shared";
import { cn } from "@exegol/ui";
import { useId } from "react";

const FIELD =
  "w-full rounded-md border bg-bg-primary px-2.5 py-1.5 text-xs text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none";

/** What keeps Send off: required fields left empty, a number box holding no number */
export function formProblems(
  spec: GenUiForm,
  values: Record<string, GenUiValue>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of spec.fields) {
    const v = Object.hasOwn(values, f.id) ? values[f.id] : undefined;
    const empty = v === undefined || v === "" || (f.type === "checkbox" && v === false);
    if (f.required && empty) out[f.id] = "Required";
    else if (f.type === "number" && typeof v === "number" && !Number.isFinite(v))
      out[f.id] = "Not a number";
  }
  return out;
}

export function FormBody({
  spec,
  values,
  problems,
  showProblems,
  onChange,
}: {
  spec: GenUiForm;
  values: Record<string, GenUiValue>;
  problems: Record<string, string>;
  showProblems: boolean;
  onChange: (id: string, v: GenUiValue) => void;
}) {
  // Two sessions' forms can share field ids; DOM ids must not
  const prefix = useId();
  return (
    <div className="flex flex-col gap-3.5">
      {spec.fields.map((f) => {
        const id = `${prefix}-${f.id}`;
        const v = values[f.id];
        const problem = showProblems ? problems[f.id] : undefined;
        const border = problem ? "border-error" : "border-border";
        if (f.type === "checkbox") {
          return (
            <label key={f.id} htmlFor={id} className="flex cursor-pointer items-start gap-2.5">
              <input
                id={id}
                type="checkbox"
                checked={v === true}
                onChange={(e) => onChange(f.id, e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-accent"
              />
              <span className="whitespace-pre-wrap break-words text-[13px] text-text-primary">
                {f.label}
                {f.required && <span className="text-error"> *</span>}
                {problem && <span className="block text-[11px] text-error">{problem}</span>}
              </span>
            </label>
          );
        }
        return (
          <div key={f.id} className="flex flex-col gap-1">
            <label
              htmlFor={id}
              className="whitespace-pre-wrap break-words text-[12px] font-medium text-text-secondary"
            >
              {f.label}
              {f.required && <span className="text-error"> *</span>}
            </label>
            {f.type === "textarea" ? (
              <textarea
                id={id}
                value={typeof v === "string" ? v : ""}
                maxLength={GEN_UI_LIMITS.value}
                onChange={(e) => onChange(f.id, e.target.value)}
                rows={3}
                className={cn(FIELD, border, "resize-y")}
              />
            ) : f.type === "select" ? (
              <select
                id={id}
                value={typeof v === "string" ? v : ""}
                onChange={(e) => onChange(f.id, e.target.value)}
                className={cn(FIELD, border)}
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
            ) : (
              <input
                id={id}
                type={f.type === "number" ? "number" : "text"}
                value={v === undefined ? "" : String(v)}
                maxLength={f.type === "text" ? GEN_UI_LIMITS.value : undefined}
                onChange={(e) =>
                  onChange(
                    f.id,
                    f.type === "number" && e.target.value !== ""
                      ? Number(e.target.value)
                      : e.target.value,
                  )
                }
                className={cn(FIELD, border)}
              />
            )}
            {problem && <p className="text-[11px] text-error">{problem}</p>}
          </div>
        );
      })}
    </div>
  );
}
