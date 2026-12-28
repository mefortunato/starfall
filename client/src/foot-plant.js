// Feet that stay where they were put. The clips move the legs; this keeps a foot that stands on the ground pinned to its spot in the world until the clip lifts
// it, eases it back onto the clip in the air, and lets a standing soldier shuffle one foot at a time to where the pose wants it (stopping, turning on the spot).
// Pure math, no three.js: tests/foot-plant.test.js. Numbers: Q_MOTION.plant (q-character-data.js). Used by q-character.js plantFeet.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (u) => u * u * (3 - 2 * u);

const mkFoot = () => ({ down: false, ax: 0, az: 0, ayaw: 0, dx: 0, dz: 0, dyaw: 0, lift: 0, step: -1, sx: 0, sz: 0, syaw: 0, tx: 0, tz: 0, seen: false });

export class FootPlant {
  constructor(P) { this.P = P; this.feet = [mkFoot(), mkFoot()]; this.last = 1; }

  /** Forget the ground (respawn, warp, out of sight). */
  reset() { this.feet = [mkFoot(), mkFoot()]; }

  /**
   * One frame. `want`: per foot { x, z (world), h (height of the ball of the foot over where it stands at rest, m), yaw (world) } as the clips have it.
   * `speed`: of the body, m/s. `mode`: 'move', 'stand' or 'free' (in the air, or a fight move owns the feet). Returns the two feet; each one's
   * dx, dz, dyaw and lift are to be added to the wanted place.
   */
  update(dt, want, speed, mode) {
    const P = this.P;
    if (dt <= 1e-5) return this.feet;
    for (let i = 0; i < 2; i++) {
      const F = this.feet[i], w = want[i];
      const pace = F.seen ? Math.hypot(w.x - F.tx, w.z - F.tz) / dt : 0;
      if (F.seen && pace > P.warp) Object.assign(F, mkFoot());
      F.tx = w.x; F.tz = w.z; F.seen = true;
      const still = Math.max(P.stillMin, speed * P.still);
      if (mode === 'free') { F.down = false; F.step = -1; }
      else if (mode === 'stand') {
        // the run clip may still be fading out under a foot in the air: it comes down first
        if (!F.down && F.step < 0 && w.h < P.enter) this.pin(F, w);
      } else {
        if (F.step >= 0) { if (w.h > P.exit) F.step = -1; }            // the clip lifts this foot itself: the step becomes part of the stride
        else if (!F.down) { if (w.h < P.enter && pace < still) this.pin(F, w); } else if (w.h > P.exit) F.down = false;
      }
      if (F.down) {
        let dx = F.ax - w.x, dz = F.az - w.z;
        const d = Math.hypot(dx, dz), most = mode === 'stand' ? P.stretchStand : P.stretch;
        if (d > most && mode === 'move') { this.lift(F, w, P.catchTime); this.last = i; continue; }   // a start or a change of direction left it behind: it steps after the body
        if (d > most) { dx *= most / d; dz *= most / d; F.ax = w.x + dx; F.az = w.z + dz; }   // further than the leg may trail: it is dragged along
        F.dx = dx; F.dz = dz; F.dyaw = clamp(wrap(F.ayaw - w.yaw), -P.yawMax, P.yawMax); F.ayaw = w.yaw + F.dyaw; F.lift *= Math.exp(-dt / P.settle);
      } else if (F.step < 0) {
        const k = Math.exp(-dt / P.ease);
        F.dx *= k; F.dz *= k; F.dyaw *= k;
        // a foot that hurries over the ground is held clear of it instead of scraping along
        const clear = mode === 'move' && pace >= still ? Math.max(0, P.clear - w.h) : 0; F.lift += (clear - F.lift) * (1 - Math.exp(-dt / P.settle));
      }
    }
    if (mode === 'stand') this.shuffle(want);
    this.swingSteps(dt, want);
    return this.feet;
  }

  pin(F, w) { F.down = true; F.ax = w.x + F.dx; F.az = w.z + F.dz; F.ayaw = w.yaw + F.dyaw; }

  /** A step of its own, from where the foot is now to where the pose wants it by the time it gets there. */
  lift(F, w, time) {
    F.sx = F.dx + w.x; F.sz = F.dz + w.z; F.syaw = w.yaw + F.dyaw; F.step = 0; F.time = time; F.down = false;
    F.hop = clamp(Math.hypot(F.dx, F.dz) * this.P.hopPer, ...this.P.hop);
  }

  /** Standing: the foot that is furthest from its place steps there, and only one at a time. */
  shuffle(want) {
    const P = this.P, off = this.feet.map((F) => (F.down ? Math.hypot(F.dx, F.dz) / P.stepAt + Math.abs(F.dyaw) / P.stepYaw : 0));
    if (this.feet.some((F) => F.step >= 0)) return;
    let i = off[0] === off[1] ? 1 - this.last : off[0] > off[1] ? 0 : 1;
    if (off[1 - i] > 1 && i === this.last) i = 1 - i;                  // both are due: take turns
    if (off[i] > 1) { this.lift(this.feet[i], want[i], this.P.stepTime); this.last = i; }
  }

  swingSteps(dt, want) {
    this.feet.forEach((F, i) => {
      if (F.step < 0) return;
      F.step = Math.min(1, F.step + dt / F.time);
      const u = smooth(F.step), w = want[i];                           // from where it stood in the world to where the pose wants it now
      F.dx = (F.sx - w.x) * (1 - u); F.dz = (F.sz - w.z) * (1 - u); F.dyaw = wrap(F.syaw - w.yaw) * (1 - u); F.lift = Math.sin(Math.PI * F.step) * F.hop;
      if (F.step >= 1) { F.step = -1; F.lift = 0; F.dx = F.dz = F.dyaw = 0; this.pin(F, w); }
    });
  }
}

/**
 * Travel the legs cannot turn to (they turn at most `maxTwist` from the aim) goes into the feet instead: a stride along the legs' own forward axis is swung
 * round by `angle`. `x`, `z`: the foot from its resting place, in the legs' frame (x left, z forward). Writes to `out`.
 */
export function swingStride(x, z, angle, out = {}) {
  out.x = x + z * Math.sin(angle); out.z = z * Math.cos(angle);
  return out;
}

/** The part of the travel direction the legs do not face yet (rad): `f`, `l` velocity in the aim frame, `offset` the legs' turn, `mode` -1 when they run backwards. */
export function strideAngle(f, l, offset, mode, most) {
  if (Math.hypot(f, l) < 0.05) return 0;
  return clamp(wrap(Math.atan2(l, f) + (mode < 0 ? Math.PI : 0) - offset), -most, most);
}
