/**
 * LRU cache with in-flight Promise dedup.
 * Pattern lifted from Terax `src/modules/editor/lib/diffCache.ts:1-104`.
 * Used by the diff router so repeated reads of the same file/staged combo
 * don't hit git twice in the same UI render burst.
 */
export class AsyncLruCache<K, V> {
  private readonly cache = new Map<K, { value: V; at: number }>();
  private readonly inflight = new Map<K, Promise<V>>();

  /** @param ttlMs entries older than this are recomputed. Decided INSIDE
   *  getOrCompute so concurrent callers still share one in-flight promise —
   *  checking staleness at the call site and invalidating made every expiring
   *  caller wipe the others' in-flight scan and start its own. */
  constructor(
    private readonly maxSize: number,
    private readonly ttlMs?: number,
  ) {}

  /** `fresh` skips the cached value, which stays readable by `peek` until the new one lands */
  async getOrCompute(key: K, factory: () => Promise<V>, fresh = false): Promise<V> {
    const hit = this.cache.get(key);
    if (!fresh && hit && (this.ttlMs === undefined || Date.now() - hit.at < this.ttlMs)) {
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit.value;
    }
    const pending = this.inflight.get(key);
    if (pending) return pending;
    let promise: Promise<V> | undefined;
    promise = (async () => {
      try {
        const value = await factory();
        // Invalidated while it ran: the value predates the change, so it is not kept
        if (this.inflight.get(key) === promise) {
          this.cache.delete(key);
          this.cache.set(key, { value, at: Date.now() });
          if (this.cache.size > this.maxSize) {
            const oldest = this.cache.keys().next().value;
            if (oldest !== undefined) this.cache.delete(oldest);
          }
        }
        return value;
      } finally {
        if (this.inflight.get(key) === promise) this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, promise);
    return promise;
  }

  /** What the key last held, past its TTL too, and when: never computes or touches the order */
  peek(key: K): { value: V; at: number } | undefined {
    return this.cache.get(key);
  }

  invalidateWhere(predicate: (key: K) => boolean): void {
    for (const k of this.cache.keys()) if (predicate(k)) this.cache.delete(k);
    for (const k of this.inflight.keys()) if (predicate(k)) this.inflight.delete(k);
  }
}
