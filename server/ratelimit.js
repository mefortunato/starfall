// A small in-memory rate limiter with lockout and exponential backoff. Per process: fine for one game server;
// with several instances each keeps its own counts. Memory is bounded (oldest keys are dropped first).

import { normKey } from './limiter.js';

export class RateLimiter {
  constructor({ max, windowMs, lockMs, maxLockMs }, { now = Date.now, maxKeys = 20000 } = {}) {
    Object.assign(this, { max, windowMs, lockMs, maxLockMs, now, maxKeys });
    this.keys = new Map(); // key → { n, first, lockedUntil, strikes }
  }

  /** Milliseconds until `key` may try again, 0 if it may now. */
  wait(key) {
    const e = this.keys.get(normKey(key));
    if (!e) return 0;
    const t = this.now();
    return e.lockedUntil > t ? e.lockedUntil - t : 0;
  }

  /** Record one failure (or one attempt); locks the key once `max` is reached inside the window. */
  hit(key) {
    key = normKey(key);
    const t = this.now();
    const e = this.keys.get(key) ?? { n: 0, first: t, lockedUntil: 0, strikes: 0 };
    if (t - e.first > this.windowMs && e.lockedUntil <= t) { e.n = 0; e.first = t; e.strikes = 0; } // quiet for a whole window: forgiven
    e.n++;
    if (e.n >= this.max) {
      e.lockedUntil = t + Math.min(this.maxLockMs, this.lockMs * 2 ** e.strikes);
      e.strikes++;
      e.n = 0;
      e.first = t;
    }
    this.keys.delete(key); // re-insert so Map order is least recently touched first
    this.keys.set(key, e);
    if (this.keys.size > this.maxKeys) this.keys.delete(this.keys.keys().next().value);
  }

  /** A success clears the failure count (but not an active lockout). */
  reset(key) {
    const e = this.keys.get(normKey(key));
    if (!e) return;
    if (e.lockedUntil > this.now()) return;
    this.keys.delete(normKey(key));
  }
}
