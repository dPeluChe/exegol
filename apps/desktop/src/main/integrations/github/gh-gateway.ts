import { getDb } from "../../db/client";
import { execFileAsync } from "../../lib/exec-file";
import { logger } from "../../lib/logger";
import { parseJson } from "../../lib/parse-json";
import { getApiKey } from "../../security/keystore";
import {
  callKind,
  type GhPace,
  type GhUse,
  kindsLine,
  paceOf,
  type RateLimits,
  rateLimitSchema,
} from "./gh-pace";

const HOUR_MS = 60 * 60_000;
const LIMITS_EVERY_MS = 5 * 60_000;
const SUMMARY_EVERY_MS = HOUR_MS;
/** A refusal from GitHub without a reset time: polls wait this long */
const REFUSED_MS = 15 * 60_000;

/** A token saved in Settings > API Keys wins over gh's own login; with none, gh's login.
 *  Only the gh processes Exegol starts get it: agents' environments never do */
export function ghEnv(): NodeJS.ProcessEnv {
  let token: string | null = null;
  try {
    token = getApiKey(getDb(), "github");
  } catch {
    /* no database yet: gh's login */
  }
  return token ? { ...process.env, GH_TOKEN: token } : process.env;
}

export interface GhRun {
  cwd?: string;
  timeout?: number;
  maxBuffer?: number;
  /** Only to try a token before it is saved */
  env?: NodeJS.ProcessEnv;
  /** A background poll reads the rate limit and is the one slowed; the person's own actions never wait */
  use?: GhUse;
}

const calls: { at: number; kind: string }[] = [];
let limits: RateLimits | null = null;
let limitsAt = 0;
let limitsInFlight: Promise<void> | null = null;
let pace: GhPace = "normal";
/** A refusal outlives any later reading: the primary limits say nothing of a secondary one */
let refusedUntil = 0;
let summaryAt = Date.now();

function count(now: number, args: readonly string[]): void {
  calls.push({ at: now, kind: callKind(args) });
  while (calls.length > 0 && now - (calls[0]?.at ?? now) >= HOUR_MS) calls.shift();
}

const lastHour = (now: number) => calls.filter((c) => now - c.at < HOUR_MS);

export const ghCallsLastHour = (now = Date.now()): number => lastHour(now).length;

function setPace(now: number): void {
  const next = now < refusedUntil ? "paused" : paceOf(limits, now);
  if (next === pace) return;
  pace = next;
  const used = limits ? usedLine(limits) : "";
  logger.info(
    `[GitHub] polls ${next === "normal" ? "back to normal" : next === "slow" ? "slowed" : "paused"}${used}, ${ghCallsLastHour(now)} gh call(s) in the last hour`,
  );
}

const usedLine = (l: RateLimits) =>
  `: rate limit ${Object.entries(l)
    .map(([name, r]) => `${name} ${r.used}/${r.limit}`)
    .join(", ")}`;

/** `gh api rate_limit` costs nothing against the limit itself */
function readLimits(now: number): Promise<void> {
  if (limitsInFlight || now - limitsAt < LIMITS_EVERY_MS)
    return limitsInFlight ?? Promise.resolve();
  limitsAt = now;
  const args = ["api", "rate_limit", "--jq", ".resources | {core, graphql}"];
  count(now, args);
  limitsInFlight = execGh(args, { timeout: 10_000 })
    .then((stdout) => {
      const read = parseJson(stdout, rateLimitSchema);
      if (read) limits = read;
      setPace(Date.now());
    })
    .catch(() => {
      /* offline, or refused (noted by execGh): the last reading stands */
    })
    .finally(() => {
      limitsInFlight = null;
    });
  return limitsInFlight;
}

function summarize(now: number): void {
  if (now - summaryAt < SUMMARY_EVERY_MS) return;
  summaryAt = now;
  const hour = lastHour(now);
  logger.info(
    `[GitHub] ${hour.length} gh call(s) in the last hour (${kindsLine(hour.map((c) => c.kind))})${limits ? usedLine(limits) : ""}`,
  );
}

/** GitHub said no: polls wait 15 min */
function noteRefusal(stderr: string, now: number): void {
  if (!/rate limit|secondary rate|abuse detection/i.test(stderr)) return;
  refusedUntil = Math.max(refusedUntil, now + REFUSED_MS);
  setPace(now);
}

/** Every gh call Exegol makes goes through here: counted, and polls follow the rate limit */
export function runGh(args: string[], run: GhRun = {}): Promise<string> {
  const now = Date.now();
  count(now, args);
  summarize(now);
  if (run.use === "poll") void readLimits(now);
  return execGh(args, run);
}

async function execGh(args: string[], run: GhRun): Promise<string> {
  try {
    const { stdout } = await execFileAsync("gh", args, {
      cwd: run.cwd,
      timeout: run.timeout ?? 20_000,
      maxBuffer: run.maxBuffer ?? 5 * 1024 * 1024,
      env: run.env ?? ghEnv(),
    });
    return stdout;
  } catch (err) {
    noteRefusal(String((err as { stderr?: unknown }).stderr ?? ""), Date.now());
    throw err;
  }
}

/** How background polls go now: slowed past 80% of a rate limit, paused past 95% until it resets */
export function ghPace(now = Date.now()): GhPace {
  if (pace !== "normal") setPace(now);
  return pace;
}

/** Tests only */
export function resetGhGateway(): void {
  calls.length = 0;
  limits = null;
  limitsAt = 0;
  refusedUntil = 0;
  pace = "normal";
}
