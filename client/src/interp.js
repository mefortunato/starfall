// Snapshot interpolation for everything the server moves that is not me (other soldiers, bots, aliens...).
// Snapshots arrive about 20 times a second; a body is drawn a little in the past, between two of them, on a smooth
// (cubic Hermite) path so there is no visible change of direction at each snapshot. When a snapshot is late the body
// carries on at its last velocity for a short while instead of stopping; a jump of more than INTERP.teleport metres
// (respawn, warp) snaps rather than sliding across the map. The delay adapts to the measured arrival jitter.
// Pure functions of their inputs, so it is tested in tests/interp-clock.test.js.
//
// Snapshots are stamped with the server's own time (M.3a), mapped onto the local clock by ServerClock, not with the
// moment they happened to arrive: arrival jitter (network, a busy frame, ticks of the in-page Match that piled up behind
// a long frame) would otherwise become position-timing error, and the animation, which reads speed off the drawn motion,
// would see 3-28 m/s on a steady 8.5 m/s jog. The arrival time is still used to size the delay.

import { INTERP } from './anim-data.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * Maps the server's clock (ms) onto the local one. offset = arrival - server time is the transit time plus a constant,
 * so the smallest offsets seen are the fastest deliveries: the estimate drops towards a smaller offset quickly and
 * climbs back only slowly, which keeps it on the undelayed deliveries and lets late ones (jitter) show up as late.
 */
export class ServerClock {
  constructor(cfg = INTERP) {
    this.cfg = cfg;
    this.offset = null;   // ms: local time = server time + offset
    this.last = -Infinity;
  }

  /** The local stamp (ms) for a snapshot made at server time `serverMs` that arrived at local time `arrivalMs`. */
  stamp(serverMs, arrivalMs) {
    if (!Number.isFinite(serverMs)) return arrivalMs;                       // an old server without a time: arrival stamping
    if (serverMs < this.last - this.cfg.clockReset) this.offset = null;     // a new match or a reconnect: the clock restarted
    this.last = serverMs;
    const o = arrivalMs - serverMs;
    if (this.offset === null) this.offset = o;
    else this.offset += (o - this.offset) * (o < this.offset ? this.cfg.clockDown : this.cfg.clockUp);
    return serverMs + this.offset;
  }
}

export class SnapshotBuffer {
  constructor(cfg = INTERP) {
    this.cfg = cfg;
    this.buf = [];
    this.interval = 50;     // ms, smoothed time between arrivals
    this.dev = 0;           // ms, smoothed deviation of that
    this.delay = cfg.delay; // ms, the wanted delay: how far behind the newest data bodies are drawn
    this.shown = cfg.delay; // ms, the delay in use: it follows `delay` at a limited rate, because a delay that jumps
    this.lastNow = null;    // makes the drawn time run fast or slow, which shows as a change of speed
    this.out = { x: 0, y: 0, z: 0, r: 0, pi: 0, a: 0, extrapolated: false };
  }

  get length() { return this.buf.length; }
  clear() { this.buf.length = 0; }

  /**
   * Add a snapshot stamped t (ms, local clock; see ServerClock): { x, y, z, r (yaw), pi (pitch), a (anim) }.
   * `arrival` (ms) is when it reached the page, for the jitter estimate; it defaults to t (arrival stamping).
   */
  push(t, s, arrival = t) {
    const buf = this.buf, last = buf[buf.length - 1];
    const lastArrival = this.lastArrival;
    this.lastArrival = arrival;
    if (last) {
      if (t <= last.t) t = last.t + 1;
      if (Math.hypot(s.x - last.x, s.z - last.z) > this.cfg.teleport) buf.length = 0;
      else if (lastArrival !== undefined) {
        const gap = Math.max(1, arrival - lastArrival);
        this.dev += (Math.abs(gap - this.interval) - this.dev) * 0.1;
        this.interval += (gap - this.interval) * 0.1;
        const want = clamp(Math.max(this.cfg.delay, this.interval * 1.5 + this.dev * this.cfg.jitterGain), this.cfg.delay, this.cfg.maxDelay);
        this.delay += (want - this.delay) * 0.1;
      }
    }
    buf.push({ t, x: s.x, y: s.y, z: s.z, r: s.r, pi: s.pi ?? 0, a: s.a ?? 0 });
    while (buf.length > 2 && buf[1].t < t - this.cfg.keep) buf.shift();
  }

  /** Where the body is drawn at `now` (ms): the state `delay` ms ago. Returns null until the first snapshot. */
  sample(now) {
    const buf = this.buf, n = buf.length, o = this.out;
    if (!n) return null;
    if (this.lastNow !== null && now > this.lastNow) {
      const dt = now - this.lastNow, d = this.delay - this.shown;
      this.shown += clamp(d, -this.cfg.delaySlewDown * dt, this.cfg.delaySlewUp * dt);
    }
    this.lastNow = now;
    const rt = now - this.shown;
    o.extrapolated = false;
    if (n === 1 || rt <= buf[0].t) return set(o, buf[0], buf[0], 0);
    const last = buf[n - 1];
    if (rt >= last.t) {
      // Late snapshot: keep going at the last velocity for a while, then hold.
      const p = buf[n - 2], span = Math.max(1, last.t - p.t) / 1000;
      const ahead = Math.min(rt - last.t, this.cfg.extrapolate) / 1000;
      set(o, last, last, 0);
      const f = ahead * (1 - ahead / (2 * (this.cfg.extrapolate / 1000 + 1e-6)));  // eases to a stop at the cap
      o.x = last.x + (last.x - p.x) / span * f;
      o.y = Math.max(last.y, last.y + (last.y - p.y) / span * f * 0.5);
      o.z = last.z + (last.z - p.z) / span * f;
      o.extrapolated = ahead > 0;
      return o;
    }
    let i = 0;
    while (i < n - 2 && buf[i + 1].t < rt) i++;
    const a = buf[i], c = buf[i + 1], span = c.t - a.t;
    const k = clamp((rt - a.t) / span, 0, 1);
    return set(o, a, c, k, buf[i - 1], buf[i + 2]);
  }
}

function set(o, a, c, k, prev, next) {
  if (a === c) { o.x = a.x; o.y = a.y; o.z = a.z; o.r = a.r; o.pi = a.pi; o.a = a.a; return o; }
  const span = (c.t - a.t) / 1000;
  const k2 = k * k, k3 = k2 * k;
  const h00 = 2 * k3 - 3 * k2 + 1, h10 = k3 - 2 * k2 + k, h01 = -2 * k3 + 3 * k2, h11 = k3 - k2;
  o.y = a.y + (c.y - a.y) * k;                                    // heights stay linear: no overshoot below the ground
  for (const f of ['x', 'z']) {
    const seg = (c[f] - a[f]) / span;
    // tangents: the average velocity across each end, limited so the path cannot overshoot the segment
    const m0 = prev ? (c[f] - prev[f]) / ((c.t - prev.t) / 1000) : seg;
    const m1 = next ? (next[f] - a[f]) / ((next.t - a.t) / 1000) : seg;
    o[f] = h00 * a[f] + h10 * span * m0 + h01 * c[f] + h11 * span * m1;
  }
  // turning is smoothed the same way, but may never swing past where it is going (a flick to a target would overshoot)
  for (const f of ['r', 'pi']) {
    const by = wrap(c[f] - a[f]), easy = (n, d) => { const m = n / d * (c.t - a.t); return m * by <= 0 ? 0 : clamp(m, -2 * Math.abs(by), 2 * Math.abs(by)); };
    const m0 = prev ? easy(wrap(a[f] - prev[f]) + by, c.t - prev.t) : by, m1 = next ? easy(wrap(next[f] - c[f]) + by, next.t - a.t) : by;
    o[f] = a[f] + h10 * m0 + h01 * by + h11 * m1;
  }
  o.a = k < 0.5 ? a.a : c.a;
  return o;
}
