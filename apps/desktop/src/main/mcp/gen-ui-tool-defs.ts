import { GEN_UI_FIELD_TYPES, GEN_UI_LIMITS } from "@exegol/shared";
import type { ToolBody } from "./browser-tool-defs";

export const GEN_UI_TOOLS = ["ui_show", "ui_wait"] as const;
export type GenUiToolName = (typeof GEN_UI_TOOLS)[number];

export const isGenUiTool = (tool: string): tool is GenUiToolName =>
  (GEN_UI_TOOLS as readonly string[]).includes(tool);

const ITEM = {
  type: "object",
  properties: {
    id: { type: "string" },
    label: { type: "string" },
    checked: { type: "boolean", description: "Checked when shown" },
    note: { type: "string", description: "A short line under the label" },
  },
  required: ["id", "label"],
};

const FIELD = {
  type: "object",
  properties: {
    id: { type: "string" },
    label: { type: "string" },
    type: { type: "string", enum: [...GEN_UI_FIELD_TYPES] },
    options: { type: "array", items: { type: "string" }, description: "For select" },
    required: { type: "boolean" },
    default: { description: "Initial value: text, number or boolean" },
  },
  required: ["id", "label", "type"],
};

export const GEN_UI_TOOL_DEFS: ToolBody<GenUiToolName>[] = [
  {
    name: "ui_show",
    title: "Show the person a checklist or form",
    description:
      "Show the person a checklist (pick from a list, with a note per item) or a form (a few " +
      "values) in a small window over Exegol, instead of asking in text. The answer comes back " +
      "in words and as JSON. One per session: a new one replaces the open one. wait: true when " +
      "you cannot go on without it: you get status waiting and an id, then call ui_wait with " +
      "that id until it ends (10 minutes at most). wait: false to keep working: the answer " +
      `reaches you later as a message. Up to ${GEN_UI_LIMITS.items} items or ` +
      `${GEN_UI_LIMITS.fields} fields; plain text only.`,
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["checklist", "form"] },
        title: { type: "string", description: "What you ask, one line" },
        spec: {
          type: "object",
          description: "checklist: { items: [...] }; form: { fields: [...] }",
          properties: {
            items: { type: "array", items: ITEM },
            fields: { type: "array", items: FIELD },
          },
        },
        wait: { type: "boolean", description: "Stop until the person answers. Default false" },
      },
      required: ["kind", "title", "spec"],
    },
  },
  {
    name: "ui_wait",
    title: "Wait for the answer to a UI",
    description:
      "After ui_show with wait: true, wait for its answer. Returns within 25 seconds: " +
      "status waiting means call it again with the same id.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "The id ui_show returned" } },
      required: ["id"],
    },
  },
];
