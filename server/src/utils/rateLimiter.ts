/** Fixed-window in-memory limiter shared by REST and socket handlers (single-instance scope). */
export class RateLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {
    const timer = setInterval(() => this.sweep(), Math.max(windowMs, 10_000));
    timer.unref();
  }

  /** Returns ms to wait if limited, or 0 if the call is allowed. */
  take(key: string, now = Date.now()): number {
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      return 0;
    }
    if (entry.count >= this.max) return entry.resetAt - now;
    entry.count += 1;
    return 0;
  }

  reset() {
    this.hits.clear();
  }

  private sweep(now = Date.now()) {
    for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
  }
}
