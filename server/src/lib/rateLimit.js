/** Sliding window: at most `limit` hits per key in any `windowMs`. Kept in this process. */
export class SlidingWindow {
  constructor(limit, windowMs) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.hits = new Map();
    setInterval(() => this.sweep(), 60_000).unref();
  }

  /** Records a hit and returns 0, or returns the ms to wait when over the limit. */
  take(key, now = Date.now()) {
    const recent = (this.hits.get(key) ?? []).filter((t) => t > now - this.windowMs);
    this.hits.set(key, recent);
    if (recent.length >= this.limit) return recent[0] + this.windowMs - now;
    recent.push(now);
    return 0;
  }

  sweep(now = Date.now()) {
    for (const [key, times] of this.hits) if (times.at(-1) <= now - this.windowMs || !times.length) this.hits.delete(key);
  }
}
