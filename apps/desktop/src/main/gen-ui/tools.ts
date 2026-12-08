import { type GenUiOutcome, type GenUiView, genUiRequest } from "@exegol/shared";
import type Database from "libsql";
import { getProject } from "../db/queries";
import { getAgent } from "../db/queries/agents";
import { logger } from "../lib/logger";
import type { ExegolToolContext } from "../mcp/exegol-protocol";
import { ExegolToolError } from "../mcp/exegol-protocol";
import type { GenUiToolName } from "../mcp/gen-ui-tool-defs";
import { GEN_UI_ID, type GenUiEffects, GenUiError, GenUiRegistry } from "./state";

const noEffects: GenUiEffects = {
  show: () => {},
  close: () => {},
  needsYou: () => {},
  deliver: () => false,
};
let effects: GenUiEffects = noEffects;

/** The window side (Electron) plugs in at startup; tests keep the no-ops */
export function setGenUiEffects(fx: GenUiEffects | null): void {
  effects = fx ?? noEffects;
}

export const genUi = new GenUiRegistry({
  show: (v) => effects.show(v),
  close: (id) => effects.close(id),
  needsYou: (v, open) => effects.needsYou(v, open),
  deliver: (v, o) => effects.deliver(v, o),
});

const invalid = (msg: string) => new ExegolToolError(msg, -32602);

function issues(error: { issues: { path: (string | number)[]; message: string }[] }): string {
  return error.issues
    .slice(0, 5)
    .map((i) => `${i.path.join(".") || "input"}: ${i.message}`.slice(0, 120))
    .join("; ");
}

function waiting(view: GenUiView) {
  return {
    status: "waiting",
    id: view.id,
    remaining_seconds: Math.round(genUi.remainingMs(view.agentId) / 1000),
    hint: `The person has not answered yet. Call ui_wait with id ${view.id}.`,
  };
}

const ended = (id: string, o: GenUiOutcome) => ({ id, ...o });

export async function callGenUiTool(
  db: Database.Database,
  tool: GenUiToolName,
  args: Record<string, unknown>,
  ctx: ExegolToolContext,
): Promise<unknown> {
  if (tool === "ui_wait") {
    // Fixed wording: an id the agent made up never reaches the activity log
    const id = typeof args.id === "string" && GEN_UI_ID.test(args.id) ? args.id : null;
    if (!id) throw invalid("No such UI from this session. ui_show returns the id.");
    const out = await genUi.wait(ctx.agentId, id).catch((err) => {
      throw invalid(err instanceof GenUiError ? err.message : "That UI ended");
    });
    if (out) return ended(id, out);
    const view = genUi.current(ctx.agentId);
    if (!view) throw invalid("That UI ended");
    return waiting(view);
  }

  const parsed = genUiRequest.safeParse(args);
  if (!parsed.success) throw invalid(`ui_show: ${issues(parsed.error)}`);
  const agent = getAgent(db, ctx.agentId);
  const project = getProject(db, ctx.projectId);
  const wait = args.wait === true;
  const view = genUi.show(
    {
      ...parsed.data,
      agentId: ctx.agentId,
      projectId: ctx.projectId,
      projectName: project?.name ?? "",
      sessionName: agent?.alias ?? agent?.cliType ?? "session",
    },
    wait,
  );
  const req = parsed.data;
  const count =
    req.kind === "checklist"
      ? req.spec.items.length
      : req.kind === "form"
        ? req.spec.fields.length
        : req.spec.rows.length;
  logger.info(`[GenUi] ${ctx.agentId} shows ${parsed.data.kind} (${count}), wait ${wait}`);
  if (!wait) {
    return {
      status: "shown",
      id: view.id,
      hint: "The person sees it now. The answer reaches you as a message; keep working.",
    };
  }
  const out = await genUi.wait(ctx.agentId, view.id);
  return out ? ended(view.id, out) : waiting(view);
}
