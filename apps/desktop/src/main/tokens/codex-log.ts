import { basename, join } from "node:path";
import { dayDirs } from "../history/providers/codex";
import { num, type ParsedTokenEntry, type ParseResult, safeReaddir } from "./log-entry";
import { knownCost } from "./pricing";
import { type FileProgress, readLinesFrom, START } from "./scan-progress";

/**
 * Codex (OpenAI) session logs from ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl.
 * Token data is in entries with payload.type === "token_count" with
 * payload.info.total_token_usage.{input_tokens, output_tokens}; the model and
 * provider come from the session_meta entry.
 */
export async function listCodexFiles(home: string, since: number): Promise<string[]> {
  const dirs = await dayDirs(join(home, ".codex", "sessions"), since);
  const perDay = await Promise.all(
    dirs.map(async (dir) =>
      (await safeReaddir(dir))
        .filter((f) => f.name.endsWith(".jsonl"))
        .map((f) => join(dir, f.name)),
    ),
  );
  return perDay.flat();
}

interface CodexState {
  metaSeen: boolean;
  metaModel: string | null;
  fallbackModel: string | null;
  sessionProvider: string;
  sessionTimestamp: number;
  cwd?: string;
  last: { usage: Record<string, number>; timestamp?: string } | null;
}

/** Codex reports cumulative totals: only the LAST token_count (the session total) counts */
export async function parseCodexSessionFile(
  path: string,
  since: number,
  from?: FileProgress,
): Promise<ParseResult> {
  const st: CodexState = from
    ? { ...(from.carry as CodexState) }
    : {
        metaSeen: false,
        metaModel: null,
        fallbackModel: null,
        sessionProvider: "openai",
        sessionTimestamp: 0,
        last: null,
      };

  const end = await readLinesFrom(path, from ?? START, (line) => {
    const isMeta = !st.metaSeen && line.includes('"session_meta"');
    const isCount = line.includes('"token_count"');
    if (!isMeta && !isCount && !(st.fallbackModel === null && line.includes('"model"'))) return;
    let d: { timestamp?: string; type?: string; payload?: Record<string, unknown> };
    try {
      d = JSON.parse(line);
    } catch {
      return;
    }
    const payload = d.payload;
    if (
      st.fallbackModel === null &&
      typeof payload?.model === "string" &&
      payload.model.length > 0
    ) {
      st.fallbackModel = payload.model;
    }
    if (!st.metaSeen && d.type === "session_meta" && payload) {
      st.metaSeen = true;
      st.metaModel = (payload.model as string) ?? null;
      st.sessionProvider = (payload.model_provider as string) ?? "openai";
      if (typeof payload.cwd === "string") st.cwd = payload.cwd;
      if (payload.timestamp) {
        const t = new Date(payload.timestamp as string);
        st.sessionTimestamp = Number.isNaN(t.getTime()) ? 0 : t.getTime() / 1000;
      }
      return;
    }
    if (payload?.type !== "token_count") return;
    const info = payload.info as Record<string, unknown> | undefined;
    const usage = info?.total_token_usage as Record<string, number> | undefined;
    if (usage && typeof usage.input_tokens === "number") {
      st.last = { usage, timestamp: d.timestamp };
    }
  });
  return { entries: codexEntry(path, since, st), end, carry: st };
}

/** rollout-<date>-<session id>.jsonl */
const codexSessionId = (path: string): string =>
  /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?=\.jsonl$)/.exec(path)?.[0] ?? basename(path);

function codexEntry(path: string, since: number, st: CodexState): ParsedTokenEntry[] {
  if (st.sessionTimestamp < since || !st.last) return [];
  const { usage, timestamp } = st.last;
  // OpenAI's input_tokens includes the cached part; the cost keeps billing it all as input
  const totalInput = num(usage.input_tokens);
  const cacheReadTokens = Math.min(num(usage.cached_input_tokens), totalInput);
  const outputTokens = num(usage.output_tokens);
  const ts = timestamp ? new Date(timestamp).getTime() / 1000 : st.sessionTimestamp;
  if (ts < since) return [];
  const model = st.metaModel ?? st.fallbackModel ?? "unknown";
  return [
    {
      key: `codex:${basename(path)}`,
      sessionId: codexSessionId(path),
      cwd: st.cwd,
      provider: st.sessionProvider,
      model,
      inputTokens: totalInput - cacheReadTokens,
      outputTokens,
      cacheReadTokens,
      cacheWriteTokens: num(usage.cache_write_input_tokens),
      ...knownCost(model, totalInput, outputTokens),
      toolCallCount: 0,
      timestamp: ts,
    },
  ];
}
