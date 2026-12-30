type Timer = ReturnType<typeof setTimeout> | number;

/** Background sweeps hold the db handle: teardown clears their timers before closeDatabase */
const timers = new Set<Timer>();

/** Registers a sweep timer (interval or timeout) to be cleared at quit; unref'd, as sweeps never hold the app open */
export function untilQuit(timer: Timer): void {
  if (typeof timer === "object") timer.unref?.();
  timers.add(timer);
}

export function clearUntilQuit(): void {
  for (const t of timers) clearTimeout(t);
  timers.clear();
}
