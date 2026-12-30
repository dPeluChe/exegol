import { z } from "zod";

/** T240: what an agent may show through `ui_show`. Agent text is data: rendered as plain text */
export const GEN_UI_KINDS = ["checklist", "form", "table"] as const;
export type GenUiKind = (typeof GEN_UI_KINDS)[number];

export const GEN_UI_LIMITS = {
  title: 120,
  label: 200,
  note: 500,
  id: 64,
  items: 50,
  fields: 20,
  options: 30,
  value: 2_000,
  reason: 500,
  columns: 12,
  rows: 200,
  cell: 500,
  /** All text in one spec: 200 rows of 12 full cells would be over a million characters */
  total: 200_000,
} as const;

const RESERVED = new Set(["__proto__", "constructor", "prototype"]);
const id = z
  .string()
  .regex(/^[A-Za-z0-9_.-]{1,64}$/, "letters, digits, _ . - only")
  .refine((v) => !RESERVED.has(v), "reserved name");

/** Answers come as plain records: only their own keys count */
const own = <T>(rec: Record<string, T>, key: string): T | undefined =>
  Object.hasOwn(rec, key) ? rec[key] : undefined;
const label = z.string().trim().min(1).max(GEN_UI_LIMITS.label);

const checklistItem = z.object({
  id,
  label,
  checked: z.boolean().optional(),
  note: z.string().max(GEN_UI_LIMITS.note).optional(),
});

export const GEN_UI_FIELD_TYPES = ["text", "textarea", "select", "checkbox", "number"] as const;
export type GenUiFieldType = (typeof GEN_UI_FIELD_TYPES)[number];

const formField = z
  .object({
    id,
    label,
    type: z.enum(GEN_UI_FIELD_TYPES),
    options: z.array(label).max(GEN_UI_LIMITS.options).optional(),
    required: z.boolean().optional(),
    default: z.union([z.string().max(GEN_UI_LIMITS.value), z.number(), z.boolean()]).optional(),
  })
  .refine((f) => f.type !== "select" || (f.options?.length ?? 0) > 0, {
    message: "a select field needs options",
  });

const uniqueIds = (list: { id: string }[]) => new Set(list.map((x) => x.id)).size === list.length;

export const genUiChecklistSpec = z.object({
  items: z.array(checklistItem).min(1).max(GEN_UI_LIMITS.items).refine(uniqueIds, {
    message: "item ids must be unique",
  }),
});

export const genUiFormSpec = z.object({
  fields: z.array(formField).min(1).max(GEN_UI_LIMITS.fields).refine(uniqueIds, {
    message: "field ids must be unique",
  }),
});

export const GEN_UI_TABLE_SELECT = ["none", "one", "many"] as const;
export type GenUiTableSelect = (typeof GEN_UI_TABLE_SELECT)[number];

const tableColumn = z.object({ id, label, type: z.enum(["text", "number"]).optional() });
const tableRow = z.object({
  id,
  cells: z.record(z.string(), z.union([z.string().max(GEN_UI_LIMITS.cell), z.number()])),
});

export const genUiTableSpec = z
  .object({
    columns: z.array(tableColumn).min(1).max(GEN_UI_LIMITS.columns).refine(uniqueIds, {
      message: "column ids must be unique",
    }),
    rows: z.array(tableRow).min(1).max(GEN_UI_LIMITS.rows).refine(uniqueIds, {
      message: "row ids must be unique",
    }),
    select: z.enum(GEN_UI_TABLE_SELECT).optional(),
  })
  .refine(
    (t) => {
      const cols = new Set(t.columns.map((c) => c.id));
      return t.rows.every((r) => Object.keys(r.cells).every((k) => cols.has(k)));
    },
    { message: "a cell names a column that does not exist" },
  );

/** What a row is called in words: its first column's value, short */
export function genUiRowLabel(spec: GenUiTable, rowId: string): string {
  const row = spec.rows.find((r) => r.id === rowId);
  const first = spec.columns[0];
  const v = row && first ? own(row.cells, first.id) : undefined;
  const text = v === undefined ? "" : String(v).replace(/\s+/g, " ").trim();
  return text.length > 80 ? `${text.slice(0, 79)}…` : text;
}

export const genUiRequest = z
  .discriminatedUnion("kind", [
    z.object({
      kind: z.literal("checklist"),
      title: z.string().trim().min(1).max(GEN_UI_LIMITS.title),
      spec: genUiChecklistSpec,
    }),
    z.object({
      kind: z.literal("form"),
      title: z.string().trim().min(1).max(GEN_UI_LIMITS.title),
      spec: genUiFormSpec,
    }),
    z.object({
      kind: z.literal("table"),
      title: z.string().trim().min(1).max(GEN_UI_LIMITS.title),
      spec: genUiTableSpec,
    }),
  ])
  .refine((r) => JSON.stringify(r.spec).length <= GEN_UI_LIMITS.total, {
    message: `the spec is over ${GEN_UI_LIMITS.total} characters`,
  });
export type GenUiRequest = z.infer<typeof genUiRequest>;
export type GenUiChecklist = z.infer<typeof genUiChecklistSpec>;
export type GenUiForm = z.infer<typeof genUiFormSpec>;
export type GenUiTable = z.infer<typeof genUiTableSpec>;

/** What the floating window shows: the request plus who asked */
export type GenUiView = GenUiRequest & {
  id: string;
  agentId: string;
  projectId: string;
  projectName: string;
  sessionName: string;
};

export type GenUiValue = string | number | boolean;

export const genUiAnswer = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("submit"),
    checked: z.array(id).max(GEN_UI_LIMITS.rows).optional(),
    notes: z.record(z.string(), z.string().max(GEN_UI_LIMITS.note)).optional(),
    values: z
      .record(z.string(), z.union([z.string().max(GEN_UI_LIMITS.value), z.number(), z.boolean()]))
      .optional(),
  }),
  z.object({
    action: z.literal("dismiss"),
    reason: z.string().max(GEN_UI_LIMITS.reason).optional(),
  }),
]);
export type GenUiAnswer = z.infer<typeof genUiAnswer>;

/** How a shown UI ended, as the agent reads it */
export type GenUiOutcome =
  | { status: "answered"; answer: Record<string, unknown>; text: string }
  | { status: "dismissed"; reason?: string; text: string }
  | { status: "closed" | "replaced" | "timed_out"; text: string };

/** Only what the spec offers: unknown ids and missing required fields are refused */
export function checkGenUiAnswer(req: GenUiRequest, answer: GenUiAnswer): string | null {
  if (answer.action === "dismiss") return null;
  if (req.kind === "table") {
    const ids = new Set(req.spec.rows.map((r) => r.id));
    const picked = answer.checked ?? [];
    const unknown = [...picked, ...Object.keys(answer.notes ?? {})].find((x) => !ids.has(x));
    if (unknown) return `unknown row ${unknown}`;
    const select = req.spec.select ?? "none";
    if (select === "none" && picked.length > 0) return "this table takes no selection";
    if (select === "one" && picked.length > 1) return "pick one row";
    return null;
  }
  if (req.kind === "checklist") {
    const ids = new Set(req.spec.items.map((i) => i.id));
    const unknown = [...(answer.checked ?? []), ...Object.keys(answer.notes ?? {})].find(
      (x) => !ids.has(x),
    );
    return unknown ? `unknown item ${unknown}` : null;
  }
  const values = answer.values ?? {};
  const fields = new Map(req.spec.fields.map((f) => [f.id, f]));
  const unknown = Object.keys(values).find((k) => !fields.has(k));
  if (unknown) return `unknown field ${unknown}`;
  for (const f of req.spec.fields) {
    const v = own(values, f.id);
    const empty = v === undefined || v === "" || (f.type === "checkbox" && v === false);
    if (f.required && empty) return `${f.id} is required`;
    if (v === undefined) continue;
    if (f.type === "number" && typeof v !== "number") return `${f.id} must be a number`;
    if (f.type === "checkbox" && typeof v !== "boolean") return `${f.id} must be true or false`;
    if (["text", "textarea", "select"].includes(f.type) && typeof v !== "string")
      return `${f.id} must be text`;
    if (f.type === "select" && !f.options?.includes(v as string)) return `${f.id}: not an option`;
  }
  return null;
}

const quoted = (s: string) => `"${s.replace(/\s+/g, " ").trim()}"`;

/** The person's answer in words for the agent, plus its structured form */
export function genUiOutcome(req: GenUiRequest, answer: GenUiAnswer): GenUiOutcome {
  if (answer.action === "dismiss") {
    const reason = answer.reason?.trim();
    return {
      status: "dismissed",
      ...(reason ? { reason } : {}),
      text: `The person dismissed ${quoted(req.title)}${reason ? ` saying: ${quoted(reason)}` : " without an answer"}.`,
    };
  }
  if (req.kind === "table") {
    const picked = new Set(answer.checked ?? []);
    const rows = req.spec.rows.filter((r) => picked.has(r.id)).map((r) => r.id);
    const notes = Object.entries(answer.notes ?? {}).filter(([, n]) => n.trim());
    const named = (rowId: string) => {
      const label = genUiRowLabel(req.spec, rowId);
      return label ? `${rowId} (${label})` : rowId;
    };
    const selected =
      (req.spec.select ?? "none") === "none"
        ? "looked at it"
        : `selected ${rows.length} of ${req.spec.rows.length} rows${rows.length ? `: ${rows.map(named).join(", ")}` : ""}`;
    const noteText = notes.map(([k, n]) => `${named(k)}: ${quoted(n)}`).join("; ");
    return {
      status: "answered",
      answer: { selected: rows, notes: Object.fromEntries(notes) },
      text: `The person answered ${quoted(req.title)}: ${selected}.${noteText ? ` Notes: ${noteText}.` : ""}`,
    };
  }
  if (req.kind === "checklist") {
    const checked = new Set(answer.checked ?? []);
    const picked = req.spec.items.filter((i) => checked.has(i.id));
    const notes = Object.entries(answer.notes ?? {}).filter(([, n]) => n.trim());
    const label = new Map(req.spec.items.map((i) => [i.id, i.label]));
    const list = picked.map((i) => `${i.id} (${i.label})`).join(", ");
    const noteText = notes.map(([k, n]) => `${k} (${label.get(k)}): ${quoted(n)}`).join("; ");
    return {
      status: "answered",
      answer: { checked: picked.map((i) => i.id), notes: Object.fromEntries(notes) },
      text:
        `The person answered ${quoted(req.title)}: checked ${picked.length} of ${req.spec.items.length}` +
        `${list ? `: ${list}` : ""}.${noteText ? ` Notes: ${noteText}.` : ""}`,
    };
  }
  const values = answer.values ?? {};
  const parts = req.spec.fields
    .filter((f) => own(values, f.id) !== undefined)
    .map((f) => {
      const v = own(values, f.id);
      return `${f.id} (${f.label}) = ${typeof v === "string" ? quoted(v) : String(v)}`;
    });
  return {
    status: "answered",
    answer: { values },
    text: `The person filled in ${quoted(req.title)}: ${parts.length ? parts.join("; ") : "nothing"}.`,
  };
}

export const genUiEnded = (
  status: "closed" | "replaced" | "timed_out",
  title: string,
): GenUiOutcome => ({
  status,
  text:
    status === "closed"
      ? `The person closed ${quoted(title)} without answering.`
      : status === "replaced"
        ? `${quoted(title)} was replaced by a newer ui_show from this session.`
        : `No answer to ${quoted(title)} in time; the window was closed.`,
});

/** Under the agent message ceiling (12,000) by construction: words only, cut with a pointer to
 *  ui_wait, which returns the full answer and its JSON */
export const GEN_UI_MESSAGE_MAX = 8_000;

export function genUiMessage(id: string, outcome: GenUiOutcome, max = GEN_UI_MESSAGE_MAX): string {
  const head = `Answer from the person to your ui_show ${id}: `;
  const tail = ` Full answer as JSON: ui_wait with id ${id}.`;
  const room = max - head.length - tail.length;
  const body =
    outcome.text.length > room ? `${outcome.text.slice(0, room - 7)} [cut]` : outcome.text;
  return `${head}${body}${tail}`;
}
