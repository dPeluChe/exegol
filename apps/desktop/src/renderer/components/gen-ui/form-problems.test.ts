import type { GenUiForm } from "@exegol/shared";
import { describe, expect, it } from "vitest";
import { formProblems } from "./GenUiForm";

const spec: GenUiForm = {
  fields: [
    { id: "name", label: "Name", type: "text", required: true },
    { id: "ok", label: "Agree", type: "checkbox", required: true },
    { id: "n", label: "Count", type: "number" },
  ],
};

describe("formProblems", () => {
  it("names each required field left empty, an unchecked required box included", () => {
    expect(formProblems(spec, { ok: false })).toEqual({ name: "Required", ok: "Required" });
    expect(formProblems(spec, { name: "x", ok: true, n: 3 })).toEqual({});
  });
});
