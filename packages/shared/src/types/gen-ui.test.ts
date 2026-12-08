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
