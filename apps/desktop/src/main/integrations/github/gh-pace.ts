import { z } from "zod";

export type GhUse = "poll" | "action";
export type GhPace = "normal" | "slow" | "paused";

const resource = z.object({ used: z.number(), limit: z.number(), reset: z.number() });
export const rateLimitSchema = z.record(z.string(), resource);
export type RateLimits = z.infer<typeof rateLimitSchema>;

export const SLOW_AT = 0.8;
export const PAUSE_AT = 0.95;
/** Under "slow" a poll runs once where it would run this many times */
export const SLOW_FACTOR = 4;

/** The most spent rate limit decides; one past its reset time counts as fresh */
export function paceOf(limits: RateLimits | null, now: number): GhPace {
  if (!limits) return "normal";
  const spent = Object.values(limits)
    .filter((r) => r.limit > 0 && r.reset * 1000 > now)
    .map((r) => r.used / r.limit);
  const worst = Math.max(0, ...spent);
  return worst >= PAUSE_AT ? "paused" : worst >= SLOW_AT ? "slow" : "normal";
}

/** What a gh call was, for the hourly line: its subcommand, or the kind of API endpoint. Never a
 *  repo, number or argument */
export function callKind(args: readonly string[]): string {
  const [first = "", second = ""] = args;
  if (first === "api") return `api ${second.match(/^[a-z_]+/)?.[0] ?? "other"}`;
  return /^[a-z-]+$/.test(second) ? `${first} ${second}` : first;
}

/** "pr view 600, api graphql 120": the busiest kinds first */
export function kindsLine(kinds: readonly string[], top = 4): string {
  const counts = new Map<string, number>();
  for (const k of kinds) counts.set(k, (counts.get(k) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, top)
    .map(([k, n]) => `${k} ${n}`)
    .join(", ");
}
