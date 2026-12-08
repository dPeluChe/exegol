import { describe, expect, it } from "vitest";
import {
  checkGenUiAnswer,
  type GenUiRequest,
  genUiMessage,
  genUiOutcome,
  genUiRequest,
} from "./gen-ui";

const checklist: GenUiRequest = {
  kind: "checklist",
  title: "Which tasks?",
  spec: {
    items: [
      { id: "a", label: "Fix login" },
      { id: "b", label: "Docs" },
      { id: "c", label: "Bump deps" },
    ],
  },
};

const form: GenUiRequest = {
  kind: "form",
  title: "Deploy",
  spec: {
    fields: [
      {
        id: "env",
        label: "Environment",
        type: "select",
        options: ["staging", "prod"],
        required: true,
      },
      { id: "count", label: "Replicas", type: "number" },
      { id: "notify", label: "Notify", type: "checkbox" },
    ],
  },
};

describe("genUiRequest", () => {
  it("takes a checklist and a form, refuses duplicates, a select with no options and oversize", () => {
    expect(genUiRequest.safeParse(checklist).success).toBe(true);
    expect(genUiRequest.safeParse(form).success).toBe(true);
    const dup = {
      ...checklist,
      spec: {
        items: [
          { id: "a", label: "x" },
          { id: "a", label: "y" },
        ],
      },
    };
    expect(genUiRequest.safeParse(dup).success).toBe(false);
    const select = {
      kind: "form",
      title: "t",
      spec: { fields: [{ id: "s", label: "S", type: "select" }] },
    };
    expect(genUiRequest.safeParse(select).success).toBe(false);
    const many = {
      kind: "checklist",
      title: "t",
      spec: { items: Array.from({ length: 51 }, (_, i) => ({ id: `${i}`, label: "x" })) },
    };
    expect(genUiRequest.safeParse(many).success).toBe(false);
    expect(genUiRequest.safeParse({ kind: "html", title: "t", spec: {} }).success).toBe(false);
    for (const bad of ["constructor", "__proto__", "a b", ""]) {
      const item = { kind: "checklist", title: "t", spec: { items: [{ id: bad, label: "x" }] } };
      expect(genUiRequest.safeParse(item).success).toBe(false);
    }
  });
});

describe("checkGenUiAnswer", () => {
  it("refuses ids the spec does not offer, a missing required field and wrong types", () => {
    expect(checkGenUiAnswer(checklist, { action: "submit", checked: ["a", "z"] })).toMatch(/z/);
    expect(checkGenUiAnswer(checklist, { action: "submit", checked: ["a"] })).toBeNull();
    expect(checkGenUiAnswer(form, { action: "submit", values: {} })).toMatch(/env/);
    expect(checkGenUiAnswer(form, { action: "submit", values: { env: "dev" } })).toMatch(/option/);
    expect(
      checkGenUiAnswer(form, { action: "submit", values: { env: "prod", count: "3" } }),
    ).toMatch(/number/);
    expect(
      checkGenUiAnswer(form, { action: "submit", values: { env: "prod", count: 3 } }),
    ).toBeNull();
    expect(checkGenUiAnswer(form, { action: "dismiss" })).toBeNull();
  });
});

describe("genUiOutcome", () => {
  it("says what was checked, with notes, in words and as JSON", () => {
    const out = genUiOutcome(checklist, {
      action: "submit",
      checked: ["c", "a"],
      notes: { b: "later", a: " " },
    });
    expect(out.status).toBe("answered");
    expect(out.text).toContain("checked 2 of 3: a (Fix login), c (Bump deps)");
    expect(out.text).toContain('b (Docs): "later"');
    expect(out.status === "answered" && out.answer).toEqual({
      checked: ["a", "c"],
      notes: { b: "later" },
    });
  });

  it("a form lists its values; a dismissal carries its reason", () => {
    const filled = genUiOutcome(form, { action: "submit", values: { env: "prod", count: 2 } });
    expect(filled.text).toContain('env (Environment) = "prod"; count (Replicas) = 2');
    const no = genUiOutcome(form, { action: "dismiss", reason: "not now" });
    expect(no).toMatchObject({ status: "dismissed", reason: "not now" });
    expect(no.text).toContain('saying: "not now"');
  });
});

describe("genUiMessage", () => {
  it("stays under the cap with the full answer one ui_wait away", () => {
    const long = { status: "closed" as const, text: "x".repeat(50_000) };
    const msg = genUiMessage("ui_1234abcd", long);
    expect(msg.length).toBeLessThanOrEqual(8_000);
    expect(msg).toContain("[cut]");
    expect(msg).toContain("ui_wait with id ui_1234abcd");
    expect(genUiMessage("ui_1234abcd", { status: "closed", text: "short" })).toContain("short");
  });
});

describe("table kind", () => {
  const table: GenUiRequest = {
    kind: "table",
    title: "Which PRs?",
    spec: {
      columns: [
        { id: "pr", label: "PR" },
        { id: "ci", label: "CI" },
      ],
      rows: [
        { id: "r1", cells: { pr: "Fix login", ci: "green" } },
        { id: "r2", cells: { pr: "Docs", ci: "red" } },
      ],
      select: "many",
    },
  };

  it("refuses a cell for a column that does not exist and too many columns", () => {
    const bad = { ...table, spec: { ...table.spec, rows: [{ id: "x", cells: { nope: 1 } }] } };
    expect(genUiRequest.safeParse(bad).success).toBe(false);
    const columns = Array.from({ length: 13 }, (_, i) => ({ id: `c${i}`, label: `C${i}` }));
    const wide = { ...table, spec: { columns, rows: [{ id: "x", cells: {} }] } };
    expect(genUiRequest.safeParse(wide).success).toBe(false);
    expect(genUiRequest.safeParse(table).success).toBe(true);
  });

  it("holds the selection to what the table allows", () => {
    expect(checkGenUiAnswer(table, { action: "submit", checked: ["r1", "r2"] })).toBeNull();
    expect(checkGenUiAnswer(table, { action: "submit", checked: ["zz"] })).toMatch(/unknown row/);
    const one = { ...table, spec: { ...table.spec, select: "one" as const } };
    expect(checkGenUiAnswer(one, { action: "submit", checked: ["r1", "r2"] })).toMatch(/one/);
    const none = { ...table, spec: { ...table.spec, select: undefined } };
    expect(checkGenUiAnswer(none, { action: "submit", checked: ["r1"] })).toMatch(/no selection/);
    expect(checkGenUiAnswer(none, { action: "submit", notes: { r2: "why red?" } })).toBeNull();
  });

  it("names the rows by their first cell in the words the agent reads", () => {
    const out = genUiOutcome(table, {
      action: "submit",
      checked: ["r2"],
      notes: { r1: "later" },
    });
    expect(out.text).toBe(
      'The person answered "Which PRs?": selected 1 of 2 rows: r2 (Docs). Notes: r1 (Fix login): "later".',
    );
    expect(out.status === "answered" && out.answer).toEqual({
      selected: ["r2"],
      notes: { r1: "later" },
    });
  });
});

describe("total size", () => {
  it("refuses a spec whose text adds up past the cap, though each cell fits", () => {
    const columns = Array.from({ length: 12 }, (_, i) => ({ id: `c${i}`, label: `C${i}` }));
    const cells = Object.fromEntries(columns.map((c) => [c.id, "x".repeat(500)]));
    const rows = Array.from({ length: 200 }, (_, i) => ({ id: `r${i}`, cells }));
    const big = { kind: "table", title: "Big", spec: { columns, rows } };
    expect(genUiRequest.safeParse(big).success).toBe(false);
    const small = { ...big, spec: { columns, rows: rows.slice(0, 20) } };
    expect(genUiRequest.safeParse(small).success).toBe(true);
  });
});
