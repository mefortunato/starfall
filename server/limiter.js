// Small rate-limit helpers. Everything here is in memory and keyed by whatever the caller passes (an address, a socket);
// nothing is written to disk or logged.

/** Token bucket: `burst` tokens, refilled at `perSec`. take() is true while a token was available. */
export class TokenBucket {
  constructor(burst, perSec, now = Date.now()) {
    this.burst = burst; this.perSec = perSec; this.tokens = burst; this.t = now;
  }

  take(now = Date.now(), n = 1) {
    this.tokens = Math.min(this.burst, this.tokens + (now - this.t) / 1000 * this.perSec);
    this.t = now;
    if (this.tokens < n) return false;
    this.tokens -= n;
    return true;
  }
}

export function normKey(key) {
  if (typeof key !== 'string' || !key.includes(':') || key.startsWith('::ffff:')) return key;
  const parts = key.split(':');
  return `${parts.slice(0, 4).join(':')}::/64`;
}

/** A bucket per key, forgotten once full again (so the table cannot grow without bound). */
export class RateTable {
  constructor(burst, perSec, { maxKeys = 5000 } = {}) {
    this.burst = burst; this.perSec = perSec; this.maxKeys = maxKeys; this.map = new Map();
  }

  take(key, now = Date.now()) {
    key = normKey(key);
    let b = this.map.get(key);
    if (!b) {
      if (this.map.size >= this.maxKeys) this.prune(now);
      if (this.map.size >= this.maxKeys) return false; // still full of active keys: refuse rather than grow
      b = new TokenBucket(this.burst, this.perSec, now);
      this.map.set(key, b);
    }
    return b.take(now);
  }

  prune(now = Date.now()) {
    for (const [k, b] of this.map) {
      if (b.tokens + (now - b.t) / 1000 * b.perSec >= b.burst) this.map.delete(k);
    }
  }

  get size() { return this.map.size; }
}
