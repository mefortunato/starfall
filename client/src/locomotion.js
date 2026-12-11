// Procedural locomotion for the third-person character (M.1): a foot-locked gait that works for any direction,
// starts, stops, turns and jumps, and drives both the realistic skeleton (humanmodel.js) and the built-in rig.
//
// How it avoids foot sliding. A planted foot is pinned to a world-space anchor; the leg's two-bone solver reaches for
// it every frame while the pelvis moves on, so the foot cannot slide by construction. A leg steps when its foot has
// fallen `sweep` metres behind the hip (distance travelled, not a timer), swings to a spot ahead of where the hip will
// be and pins there. Stride length therefore grows with speed by itself, strafing and backpedalling use the same code
// (the legs face the direction of travel, or away from it when going backwards, within a maximum twist of where the
// torso aims), and stopping or turning in place triggers short settle steps. Pure math: no three.js, so it is tested
// in tests/locomotion.test.js. Tunables: anim-data.js.
//
// Conventions: world horizontal (x, z); a heading angle t points along (sin t, cos t), its left is (cos t, -sin t);
// character.group.rotation.y is the aim heading. Limb angles are deltas from the model's rest pose, positive swings the
// end of the limb backwards (like the rest of the character code).

import { GAIT, LOCO, AIR, REF_LEG, gaitTable, gaitTune, DEFAULT_GAIT } from './anim-data.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth01 = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const follow = (dt, tau) => (tau <= 0 ? 1 : 1 - Math.exp(-dt / tau));

/** Linear interpolation in a GAIT column at ground speed v. */
export function gait(col, v, G = GAIT) {
  const xs = G.speed, ys = G[col];
  if (v <= xs[0]) return ys[0];
  for (let i = 1; i < xs.length; i++) {
    if (v <= xs[i]) return lerp(ys[i - 1], ys[i], (v - xs[i - 1]) / (xs[i] - xs[i - 1]));
  }
  return ys[ys.length - 1];
}

/**
 * Two-bone leg solver in the leg's plane. fx: how far the foot is in front of the hip (negative: behind), dy: how far
 * it is below the hip joint, lat: sideways offset (positive towards the character's left). Returns the thigh angle
 * from vertical (positive swings the knee backwards), the knee flexion (>= 0, bends the shin backwards), the sideways
 * tilt of the leg and whether the target had to be pulled in. The foot is placed exactly at the target when it is
 * within reach.
 */
export function solveLeg(L1, L2, fx, dy, lat, reach = 0.99, out = {}) {
  const dyp = Math.hypot(dy, lat);
  out.abd = Math.atan2(lat, dy);
  let d = Math.hypot(fx, dyp), pulled = false;
  const dmax = (L1 + L2) * reach + 1e-6, dmin = Math.abs(L1 - L2) + 0.03;
  if (d > dmax) { pulled = true; d = dmax; }
  if (d < dmin) d = dmin;
  const ang = Math.atan2(-fx, dyp);                                    // from straight down, positive backwards
  const cosK = (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2);
  out.knee = Math.PI - Math.acos(clamp(cosK, -1, 1));
  const cosB = (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d);
  out.hip = ang - Math.acos(clamp(cosB, -1, 1));
  out.pulled = pulled;
  return out;
}

/** Where the foot is, forward of the hip, for thigh angle a1 and knee flexion k (the inverse of solveLeg). */
export function legForward(L1, L2, a1, k) { return -L1 * Math.sin(a1) - L2 * Math.sin(a1 + k); }
export function legDrop(L1, L2, a1, k) { return L1 * Math.cos(a1) + L2 * Math.cos(a1 + k); }

/** Cubic Hermite on [0, 1]. */
function hermite(p0, p1, m0, m1, w) {
  const w2 = w * w, w3 = w2 * w;
  return (2 * w3 - 3 * w2 + 1) * p0 + (w3 - 2 * w2 + w) * m0 + (-2 * w3 + 3 * w2) * p1 + (w3 - w2) * m1;
}

const mkLeg = () => ({
  planted: true, ax: 0, az: 0, hx: 0, hz: 0, ox: 0, oz: 0, lift: 0, gy: 0, w: 0, ts: 0.3,
  o0x: 0, o0z: 0, o1x: 0, o1z: 0, mx: 0, mz: 0, nx: 0, nz: 0, e: 0, stanceW: 1, p: 0, armed: true, clocked: false, u: 0, heel: 0, fw: 0, liftH: 0, hip: 0, knee: 0, ankle: 0, abd: 0,
});

export class Locomotion {
  /**
   * dims: { thigh, shin, hipH (hip joint height above the ground in the rest pose), ankleH (ankle height above the
   * ground), hipHalf (half the distance between the hip joints), thighRest, kneeRest (rest-pose angles, rad), abdRest (the
   * rest pose's sideways splay of the left leg, rad) }.
   */
  constructor(dims, race = 'terran', look = DEFAULT_GAIT) {
    this.d = { thighRest: 0, kneeRest: 0, hipHalf: 0.09, ...dims };
    this.L = this.d.thigh + this.d.shin;
    this.look = look;                      // gait preset (anim-data.js GAIT_LOOKS): 'sprinter' (physics-true) or 'runner'
    this.G = gaitTable(look);
    this.tune = gaitTune(look, race);
    this.k = this.L / REF_LEG;            // stride scale: longer legs, longer strides
    this.legs = [mkLeg(), mkLeg()];
    this.inited = false;
    this.phi = 0; this.clockOn = false;   // the gait clock (left leg's phase, 0..1)
    this.px = 0; this.pz = 0; this.py = 0;
    this.vx = 0; this.vz = 0; this.speed = 0; this.vy = 0;   // the visual velocity (M.3b): what the gait is drawn for
    this.mx = 0; this.mz = 0; this.mspeed = 0;                // the velocity measured from the drawn motion
    this.pv = null;                                           // the pivot step in progress { foot, from, d }
    this.aimPrev = 0;
    this.heading = 0; this.hx = 0; this.hz = 1;
    this.backward = false;
    this.pivoting = false;
    this.legWorld = 0;
    this.osc = { yaw: 0, roll: 0 };
    this.air = false; this.ab = 0; this.lead = 0;
    this.sq = 0; this.sqv = 0;          // landing squash spring
    this.P = 0;                         // pelvis offset (m, negative lowers it), smoothed
    this.lean = 0; this.sway = 0; this.accel = 0; this.accelLean = 0;
    this.arm = [{ shoulder: 0, elbow: 0 }, { shoulder: 0, elbow: 0 }];
    this.carry = false; this.carryK = 0;  // a weapon is carried in the right hand (set by the Character), and how far the arm is in the carry pose
    this.aimPitch = 0;                    // smoothed aim pitch (rad, + up)
    this.time = 0; this.vyPrev = 0; this.Pc = 0;
    this.pose = {
      legYaw: 0, legs: [{ hip: 0, knee: 0, ankle: 0, abd: 0, yaw: 0 }, { hip: 0, knee: 0, ankle: 0, abd: 0, yaw: 0 }],
      arms: [{ shoulder: 0, elbow: 0, abd: 0 }, { shoulder: 0, elbow: 0, abd: 0 }],
      lean: 0, sway: 0, headPitch: 0, pelvisY: 0, pelvisYaw: 0, pelvisRoll: 0, chestYaw: 0, chestRoll: 0,
    };
    this.debug = { planted: [true, true], steps: 0, pulled: 0 };
    this._sol = {};
  }

  /** World position of leg i's hip joint for a given leg-frame yaw. */
  hipWorld(i, frameYaw, x, z, out) {
    const side = i === 0 ? 1 : -1, d = this.d;                         // left leg is at +x of the character
    const lat = d.hipHalf * side, fwd = d.hipFwd || 0, a = this.aimPrev, cx = d.hipsX || 0, cz = d.hipsZ || 0;
    // the pelvis turns about its own bone, which sits (hipsX, hipsZ) from the feet in the aim's frame; the hip joints are
    // beside it in the leg frame. (The model's bone is a centimetre or two off the middle, which a pinned foot notices.)
    out.x = x + Math.cos(a) * cx + Math.sin(a) * cz + Math.cos(frameYaw) * lat + Math.sin(frameYaw) * fwd;
    out.z = z - Math.sin(a) * cx + Math.cos(a) * cz - Math.sin(frameYaw) * lat + Math.cos(frameYaw) * fwd;
    return out;
  }

  reset(x, z, aim) {
    this.inited = true; this.aimPrev = aim;
    this.px = x; this.pz = z;
    this.vx = this.vz = this.speed = this.mx = this.mz = this.mspeed = 0;
    this.pv = null; this.pivoting = false;
    this.legWorld = aim;
    this.heading = aim; this.hx = Math.sin(aim); this.hz = Math.cos(aim);
    const h = {};
    for (let i = 0; i < 2; i++) {
      const L = this.legs[i];
      this.hipWorld(i, aim, x, z, h);
      Object.assign(L, { planted: true, ax: h.x, az: h.z, lift: 0, w: 0, fw: aim });
    }
  }

  /**
   * One frame. input: { x, y, z (world position at the feet), aim (facing, rad), airborne, vy? (m/s, else measured),
   * groundAt?(x, z) -> terrain height }. Returns the pose to apply.
   */
  update(dt, inp) {
    const T = LOCO;
    dt = clamp(dt, 1e-4, T.maxFrame);
    // a hitching frame is run as several short ones (the input moves in a straight line across it): the clock and the
    // feet then behave as they do at a steady frame rate instead of jumping half a cycle
    if (this.inited && dt > T.maxStep && Math.hypot(inp.x - this.px, inp.z - this.pz) <= 8) {
      const n = Math.ceil(dt / T.maxStep), a = { ...inp }, x0 = this.px, y0 = this.py, z0 = this.pz, r0 = this.aimPrev;
      for (let i = 1; i < n; i++) {
        const f = i / n;
        a.x = x0 + (inp.x - x0) * f; a.y = y0 + (inp.y - y0) * f; a.z = z0 + (inp.z - z0) * f; a.aim = r0 + wrap(inp.aim - r0) * f;
        this.step(dt / n, a);
      }
      return this.step(dt / n, inp);
    }
    return this.step(dt, inp);
  }

  /** One short step of the animation (update() splits long frames into these). */
  step(dt, inp) {
    const T = LOCO, tune = this.tune, G = this.G, d = this.d, L = this.L;
    this.time += dt;
    if (!this.inited) { this.reset(inp.x, inp.z, inp.aim); this.py = inp.y; }
    // ---- velocity from what was actually drawn
    this.aimPrev = inp.aim;
    const dx = inp.x - this.px, dz = inp.z - this.pz;
    if (Math.hypot(dx, dz) > 8) this.reset(inp.x, inp.z, inp.aim);     // teleport (respawn): plant afresh
    const rvx = (inp.x - this.px) / dt, rvz = (inp.z - this.pz) / dt;
    const vy = inp.vy ?? (inp.y - this.py) / dt;
    this.px = inp.x; this.pz = inp.z; this.py = inp.y;
    const kv = follow(dt, 0.025);
    this.mx += (rvx - this.mx) * kv; this.mz += (rvz - this.mz) * kv;
    const mspeed = Math.hypot(this.mx, this.mz);
    this.accel += ((mspeed - this.mspeed) / dt - this.accel) * follow(dt, T.accelSmooth);   // the real braking, for the lean
    this.mspeed = mspeed;
    // the visual velocity follows the measured one with its own limits: the body may stop in 0.2 s but the legs take
    // steps to do it (a runner cannot brake like a car), and a spike of noise cannot restart the gait
    {
      const ex = this.mx - this.vx, ez = this.mz - this.vz, e = Math.hypot(ex, ez);
      const lim = (mspeed < this.speed ? T.visDecel : T.visAccel) * dt;
      if (e > lim) { this.vx += ex * lim / e; this.vz += ez * lim / e; } else { this.vx = this.mx; this.vz = this.mz; }
    }
    const speed = Math.hypot(this.vx, this.vz);
    this.speed = speed;
    const aim = inp.aim;
    const moving = speed > T.minHeadingSpeed;
    if (moving) {
      this.heading = Math.atan2(this.vx, this.vz);
      this.hx = Math.sin(this.heading); this.hz = Math.cos(this.heading);
    }
    const rel = wrap(this.heading - aim);
    const gcos = Math.cos(rel), gsin = Math.sin(rel);
    // ---- air / landing
    const airborne = !!inp.airborne;
    if (airborne && !this.air) {                                        // takeoff
      this.air = true;
      this.lead = this.legs[0].e >= this.legs[1].e ? 0 : 1;
      this.sqv -= AIR.takeoffStretch * AIR.landFreq;
      for (const g of this.legs) g.planted = false;
    } else if (!airborne && this.air) {                                 // touchdown
      this.air = false;
      const impact = Math.max(0, -this.vyPrev);
      if (impact > AIR.minImpact) this.sqv += Math.min(AIR.landMax, impact * AIR.landSpeedGain) * AIR.landFreq * 1.25;
      // plant the feet where the air pose has them, so touching down does not slide them
      const fy = this.legWorld + this.osc.yaw, fx0 = Math.sin(fy), fz0 = Math.cos(fy);
      for (let i = 0; i < 2; i++) {
        const g = this.legs[i], pl = this.pose.legs[i];
        this.hipWorld(i, fy, inp.x, inp.z, this._h ||= {});
        const reach = legForward(d.thigh, d.shin, pl.hip + d.thighRest, pl.knee + d.kneeRest);
        Object.assign(g, { planted: true, ax: this._h.x + fx0 * reach, az: this._h.z + fz0 * reach, lift: 0 });
      }
    }
    this.vyPrev = vy;
    this.ab += ((airborne ? 1 : 0) - this.ab) * follow(dt, T.airBlend);
    // landing spring (critically-ish damped)
    const w0 = AIR.landFreq, z = AIR.landDamp;
    this.sqv += (-w0 * w0 * this.sq - 2 * z * w0 * this.sqv) * dt;
    this.sq += this.sqv * dt;
    this.sq = clamp(this.sq, -0.08, AIR.landMax);

    // ---- leg frame: which way the pelvis faces
    if (moving && !airborne) {
      const a = Math.abs(rel);
      if (!this.backward && a > T.backwardEnter) this.backward = true;
      else if (this.backward && a < T.backwardExit) this.backward = false;
      this.pivoting = false;
    } else if (moving) {
      this.backward = false;
    }
    let target = this.legWorld, rate = T.yawRate, cap = T.yawMax;
    let stepYaw = null;
    if (moving || airborne) this.pv = null;
    if (!moving && !airborne) stepYaw = this.pivotSteps(dt, aim);
    this.pivoting = !!this.pv;
    if (stepYaw !== null) { this.legWorld = stepYaw; rate = 0; }
    else if (moving) {
      const psi = clamp(this.backward ? wrap(rel + Math.PI) : rel, -T.maxTwist, T.maxTwist);
      target = aim + psi;
    } else if (airborne) { target = aim; rate = T.pivotRate; cap = T.pivotMax; }
    else rate = 0;                                                    // standing: the pelvis turns only with a pivot step
    if (rate > 0) {
      const step = clamp(wrap(target - this.legWorld) * (1 - Math.exp(-rate * dt)), -cap * dt, cap * dt);
      this.legWorld = wrap(this.legWorld + step);
    }
    // the chest follows the aim within the twist the spine can take; beyond it the legs have to turn
    const psi = wrap(this.legWorld - aim);

    // ---- gait numbers for this speed
    const duty = gait('duty', speed, G) + (tune.duty || 0) * smooth01(3, 5.6, speed);
    let cyc = gait('cycle', speed, G) * Math.sqrt(L / REF_LEG) * tune.tempo;
    const lsMax = gait('stance', speed, G) * L * tune.stride;
    const slip = gait('slip', speed, G);                                  // share of the body's speed a planted foot slides along with it (the runner look)
    if (speed * duty * cyc * (1 - slip) > lsMax) cyc = lsMax / (speed * duty * (1 - slip));   // the stance would not fit the leg: step faster
    cyc = Math.max(cyc, 0.15);
    const Ls = speed * duty * cyc * (1 - slip);                          // how far the hip travels over one stance, relative to the foot
    const ahead = Math.min(T.landFrac * (tune.land ?? 1) * Ls, 0.5 * L);                    // where the next foot lands, ahead of the hip
    const lift = gait('lift', speed, G) * this.k * tune.lift;
    const heelRise = gait('heel', speed, G) * this.k;

    // ---- the gait clock: one phase for the character, the right leg exactly half a cycle after the left
    const wantClock = !airborne && (this.clockOn ? speed > T.clockOff : speed > T.clockOn);
    if (airborne) this.clockOn = false;
    else if (wantClock && !this.clockOn) this.startClock(duty);
    else if (!wantClock && this.clockOn) {
      this.clockOn = false;
      for (const g of this.legs) g.clocked = false;                     // finish any step on its own timer
    }
    const half = Math.max(0.15 * this.k, Ls * 0.5);
    if (this.clockOn) {
      // a foot that would trail too far behind the hip speeds the clock up so both legs release in time, together
      let boost = 1;
      for (let i = 0; i < 2; i++) {
        const g = this.legs[i];
        if (!g.planted) continue;
        this.hipWorld(i, this.legWorld + this.osc.yaw, inp.x, inp.z, this._h ||= {});
        const ox = g.ax - this._h.x, oz = g.az - this._h.z;
        const e = ox * this.hx + oz * this.hz;
        const tRem = g.armed && g.p >= duty ? 0 : (g.p < duty ? duty - g.p : 1 - g.p + duty) * cyc;
        boost = Math.max(boost, tRem / Math.max(0.01, (e + T.backMax * L) / Math.max(speed, 0.5)));
        const over = Math.hypot(ox, oz) / (T.backMax * L * 1.15);
        if (over > 1) boost = Math.max(boost, over * over * 2);
      }
      boost = Math.min(boost, T.boostMax);
      this.phi += Math.min(0.4, dt / cyc * boost);
      if (this.phi >= 1) this.phi -= 1;
    }

    // pelvis step yaw / roll follow the stride (left hip forward when the left foot is ahead); worked out first because
    // the legs are solved in the pelvis's frame
    {
      const eL = this.legs[0].e, eR = this.legs[1].e;
      const stepAmt = clamp(speed / 3, 0, 1) * (1 - this.ab);
      const sig = this.clockOn ? Math.cos(Math.PI * 2 * this.phi) : (eL - eR) * 0.5;
      const yawOsc = -gait('yaw', speed, G) * tune.yaw * sig * stepAmt;
      const rollOsc = gait('roll', speed, G) * tune.roll * ((this.legs[0].planted ? 1 : 0) - (this.legs[1].planted ? 1 : 0)) * stepAmt * (duty > 0.45 ? 1 : 0.5);
      this.osc.yaw += (yawOsc - this.osc.yaw) * follow(dt, 0.04);
      this.osc.roll += (rollOsc - this.osc.roll) * follow(dt, 0.05);
    }
    const frame = this.legWorld + this.osc.yaw;                         // the leg frame includes the pelvis's step yaw
    const fwd = [Math.sin(frame), Math.cos(frame)], left = [Math.cos(frame), -Math.sin(frame)];
    const h = this._h ||= {};

    // ---- feet
    for (let i = 0; i < 2; i++) {
      const g = this.legs[i], o = this.legs[1 - i];
      this.hipWorld(i, frame, inp.x, inp.z, h);
      g.hx = h.x; g.hz = h.z;
      if (airborne) { g.ox = g.oz = 0; g.fw = wrap(g.fw + wrap(frame - g.fw) * follow(dt, T.footYawFollow)); continue; }
      const pPrev = g.p;
      if (this.clockOn) g.p = (this.phi + 0.5 * i) % 1;
      const wrapped = this.clockOn && g.p < pPrev - 1e-9;
      if (wrapped) g.armed = true;                                      // a new cycle for this leg
      if (!g.planted) {
        // ---- swing
        if (g.clocked && this.clockOn) g.w = Math.max(g.w, clamp((g.p - duty) / Math.max(0.05, 1 - duty), 0, 1));
        else g.w += dt / g.ts;
        if (wrapped && g.clocked) g.w = 1;
      }
      if (g.planted) {
        if (slip > 0 && this.clockOn) { g.ax += this.vx * slip * dt; g.az += this.vz * slip * dt; }   // controlled foot slide
        g.ox = g.ax - h.x; g.oz = g.az - h.z;
        if (this.clockOn) {
          if (g.armed && g.p >= duty) this.liftFoot(g, duty, cyc, true);
        } else {
          // standing or creeping: a foot that has fallen out from under its hip takes a short settle step
          const dist = Math.hypot(g.ox, g.oz);
          const od = Math.hypot(o.ox, o.oz);
          const otherOk = o.planted || o.w > T.otherSwingMin;
          const firstDue = !o.planted || (i === 0 ? dist >= od - 1e-4 : dist > od + 1e-4);
          if (dist > T.settleDist * this.k && otherOk && firstDue && !this.pv) this.liftFoot(g, duty, cyc, false);
        }
      }
      if (!g.planted) {
        // land on the travel line ahead of where the hip is by then
        g.o1x = g.clocked ? this.hx * ahead : 0; g.o1z = g.clocked ? this.hz * ahead : 0;
        if (g.w >= 1) {                                                  // touch down and pin
          g.w = 1; g.planted = true;
          g.ox = g.o1x; g.oz = g.o1z;
          g.ax = h.x + g.ox; g.az = h.z + g.oz;
          g.lift = 0;
        } else {
          const w = g.w;
          g.ox = hermite(g.o0x, g.o1x, g.mx, g.nx, w);
          g.oz = hermite(g.o0z, g.o1z, g.mz, g.nz, w);
          g.lift = (g.clocked ? lift : g.liftH) * Math.pow(Math.sin(Math.PI * Math.pow(w, T.liftSkew)), T.liftShape);
        }
      }
      // the foot's own yaw (world): held while it is planted and the body turns on the spot, turned during a pivot step,
      // and following the leg frame when running
      if (this.pv && this.pv.foot === i && !g.planted) g.fw = g.fw0 + wrap(this.pv.from + this.pv.d - g.fw0) * smooth01(0, 1, g.w);
      else if (moving) g.fw = wrap(g.fw + wrap(frame - g.fw) * follow(dt, T.footYawFollow));
      // how far through its stance the planted foot is (0 landing .. 1 push-off), for the heel and the foot pitch
      if (g.planted) {
        g.lift = 0;
        const along = g.ox * this.hx + g.oz * this.hz;
        g.u = this.clockOn ? clamp((ahead - along) / Math.max(0.05, Ls), 0, 1) : 0;
        g.heel = heelRise * smooth01(T.heelStart, 1, g.u);
      } else g.heel = 0;
      // ground under the foot, relative to the ground under the pelvis (steps and slopes)
      if (inp.groundAt) {
        const gc = inp.groundAt(inp.x, inp.z);
        g.gy = clamp(inp.groundAt(h.x + g.ox, h.z + g.oz) - gc, -0.4, 0.4);
      } else g.gy = 0;
    }

    // ---- pelvis height
    const ah = d.ankleH;
    let target_P = -(gait('crouch', speed, G) * tune.crouch + T.idleCrouch) * L;
    // a run compresses through the stance and rises in flight (twice per cycle); a walk vaults over the stance leg (the
    // straight legs do that by themselves)
    for (let i = 0; i < 2; i++) {
      const g = this.legs[i];
      g.e = clamp((g.ox * this.hx + g.oz * this.hz) / half, -1, 1);
    }
    const runW = smooth01(0.5, 0.4, duty) * (airborne ? 0 : 1) * (this.clockOn ? 1 : 0);
    target_P -= 0.5 * gait('bob', speed, G) * tune.bounce * this.k * runW * Math.cos(Math.PI * 4 * (this.phi - duty * T.bobPhase));
    target_P -= this.sq;
    if (airborne) target_P = this.sq * -1;
    this.P += (target_P - this.P) * follow(dt, T.pelvisBlend);
    let Pc = this.P;
    // never stretch a planted leg past its reach: the pelvis comes down to meet the pinned feet
    if (!airborne) {
      for (const g of this.legs) {                                     // (a foot about to land counts too: the pelvis settles before it)
        if (!g.planted && g.ox * this.hx + g.oz * this.hz < 0) continue;
        const run = Math.hypot(g.ox, g.oz);
        const capH = ah + g.gy + g.heel + g.lift + Math.sqrt(Math.max(0.01, (L * T.reachMax) ** 2 - run * run));
        Pc = Math.min(Pc, capH - d.hipH);
      }
    }
    this.Pc = Pc;
    const hipNow = d.hipH + Pc;

    // ---- solve the legs
    const sol = this._sol, pose = this.pose;
    for (let i = 0; i < 2; i++) {
      const g = this.legs[i];
      const fx = g.ox * fwd[0] + g.oz * fwd[1];
      const lat = g.ox * left[0] + g.oz * left[1];
      const dy = hipNow - (ah + g.gy + g.lift + g.heel);
      solveLeg(d.thigh, d.shin, fx, dy, lat, T.reachMax, sol);
      if (sol.pulled && g.planted) this.debug.pulled++;
      // foot pitch around the stride
      let pitch = 0;
      const sp = smooth01(0.5, 5, speed);
      if (g.planted) {
        pitch = -T.heelStrike * (1 - smooth01(0, 0.3, g.u)) + T.toeOff * smooth01(0.6, 1, g.u);
      } else {
        pitch = lerp(T.toeOff, -T.heelStrike, smooth01(0, 0.6, g.w)) - T.swingDorsi * Math.sin(Math.PI * g.w);
      }
      pitch *= sp;
      const hipS = sol.hip - d.thighRest, kneeS = sol.knee - d.kneeRest;
      const gl = pose.legs[i];
      const hipA = this.legAir(i, vy, 'hip'), kneeA = this.legAir(i, vy, 'knee');
      gl.hip = lerp(hipS, hipA, this.ab);
      gl.knee = lerp(kneeS, kneeA, this.ab);
      gl.abd = lerp(sol.abd - (i === 0 ? 1 : -1) * (d.abdRest || 0), 0, this.ab);   // sideways tilt from the rest pose (which may splay the legs)
      gl.yaw = wrap(g.fw - frame) * (1 - this.ab);
      gl.ankle = lerp(-(hipS + kneeS) + pitch, AIR.ankle, this.ab);
    }

    // ---- arms: from the gait clock, each arm with the opposite leg, so the two are exactly half a cycle apart
    const swingFwd = clamp(Math.min(gait('arm', speed, G) * tune.arm, T.armTotalMax - Math.max(0, this.lean)), 0, 2), swingBack = gait('armBack', speed, G) * tune.arm;
    const armDir = lerp(T.armMinFrac, 1, Math.abs(gcos));
    const elbowBase = gait('elbow', speed, G) * tune.elbow;
    const vt = clamp(vy / AIR.vRef, -1, 1);
    this.aimPitch += (clamp(inp.pitch || 0, -1.4, 1.4) - this.aimPitch) * follow(dt, T.pitchBlend);
    this.carryK += ((this.carry ? 1 : 0) - this.carryK) * follow(dt, T.carryBlend);
    for (let i = 0; i < 2; i++) {
      // c = +1 when the opposite leg is furthest forward (touch-down), -1 when it is furthest back
      const c = this.clockOn ? Math.cos(Math.PI * 2 * (this.legs[1 - i].p - T.armLag)) : 0;
      const dirSign = gcos >= 0 ? 1 : -1;
      // running backwards the swing is the mirror image, kept smaller so the hands do not fly up in front
      const amp = dirSign > 0 ? (c > 0 ? swingFwd : swingBack) : (c > 0 ? swingBack : swingFwd) * T.backArm;
      let shoulder = -c * amp * armDir * dirSign;
      const forwardAmt = Math.max(0, c) * armDir;
      const elbow = elbowBase + T.elbowSwing * forwardAmt * smooth01(0, 1, swingFwd);
      shoulder += Math.sin(this.time * 1.3 + i * 2.1) * 0.02 * (1 - clamp(speed / 3, 0, 1));
      let elbowT = elbow;
      if (i === 1 && this.carryK > 0.001) {
        // the right hand holds the weapon: the arm is held forward with the elbow bent, swings a little with the step and
        // rises and falls with the aim, so the weapon points where the soldier looks
        const cs = T.carryShoulder - c * T.carrySwing * clamp(speed / 6, 0, 1) - this.aimPitch * T.carryPitch;
        shoulder = lerp(shoulder, cs, this.carryK);
        elbowT = lerp(elbow, T.carryElbow + 0.1 * Math.max(0, c) * clamp(speed / 6, 0, 1), this.carryK);
      }
      const A = this.arm[i];
      const ka = follow(dt, T.armBlend);
      A.shoulder += (shoulder - A.shoulder) * ka;
      A.elbow += (elbowT - A.elbow) * ka;
      const airS = lerp(AIR.fall.shoulder, AIR.rise.shoulder, Math.max(0, vt)) + (i ? -0.1 : 0.1);
      const airE = lerp(AIR.fall.elbow, AIR.rise.elbow, Math.max(0, vt));
      const airK = this.ab * (i === 1 ? 1 - T.carryAir * this.carryK : 1);          // the weapon arm stays up in a jump
      pose.arms[i].shoulder = lerp(A.shoulder, airS, airK);
      pose.arms[i].elbow = lerp(A.elbow, airE, airK);
      pose.arms[i].abd = 0;
    }

    const speedFrac = clamp(speed / 14, 0, 1.2);
    const leanFwd = gait('lean', speed, G) * tune.lean * (gcos >= 0 ? gcos : gcos * T.backLean);
    const accelLean = clamp(this.accel * T.accelLean, -T.brakeLeanMax, T.accelLeanMax) * (gcos >= 0 ? 1 : -1) * Math.min(1, speed / 2 + Math.abs(this.accel) / 20);
    const leanT = leanFwd + accelLean * (1 - this.ab * 0.5) + (this.sq > 0 ? this.sq * 0.9 : 0) + (airborne ? 0.08 : 0);
    this.lean += (leanT - this.lean) * follow(dt, this.accel < -T.brakeAccel && leanT < this.lean ? T.brakeLeanBlend : T.leanBlend);
    const swayT = -T.rollLean * speedFrac * gsin * (moving ? 1 : 0);
    this.sway += (swayT - this.sway) * follow(dt, T.leanBlend);
    const breath = Math.sin(this.time * (Math.PI * 2 / T.breathPeriod)) * T.breath * (1 - clamp(speed / 2, 0, 1));
    const shift = Math.sin(this.time * (Math.PI * 2 / T.shiftPeriod)) * T.shift * (1 - clamp(speed / 2, 0, 1));

    pose.legYaw = psi + this.osc.yaw;
    pose.pelvisYaw = this.osc.yaw;
    pose.pelvisRoll = this.osc.roll + shift * 0.4;
    pose.lean = this.lean + breath - this.aimPitch * T.torsoPitch;
    pose.sway = this.sway - this.osc.roll * T.torsoCounterRoll - shift * 0.2;
    pose.chestYaw = -this.osc.yaw * T.torsoCounterYaw;
    pose.twistShare = T.twistChest;
    pose.headPitch = -this.aimPitch * T.headPitch;
    pose.pelvisY = Pc;
    this.debug.planted[0] = this.legs[0].planted; this.debug.planted[1] = this.legs[1].planted;
    return pose;
  }

  /**
   * Standing and turning: the pelvis turns in pivot steps, a foot at a time, instead of twisting over feet that stay
   * pinned. A step lifts one foot (the one on the side being turned towards first), turns the pelvis by up to
   * LOCO.pivotStepMax while that foot swings, and plants it square to the new heading; then the other foot squares up.
   * Returns the leg-frame yaw to use while a step is in progress, else null.
   */
  pivotSteps(dt, aim) {
    const T = LOCO, pv = this.pv;
    if (pv) {
      const g = this.legs[pv.foot];
      if (!g.planted) return wrap(pv.from + pv.d * smooth01(0, 1, g.w));
      this.legWorld = wrap(pv.from + pv.d);
      this.pv = null;
    }
    if (this.clockOn || !this.legs[0].planted || !this.legs[1].planted) return null;   // settle steps first
    const r0 = wrap(aim - this.legWorld), frame = this.legWorld + this.osc.yaw;
    const mis = this.legs.map((g) => Math.abs(wrap(g.fw - frame)));
    let foot = -1, d = 0;
    if (Math.abs(r0) > T.pivotStart) {
      const lead = r0 > 0 ? 0 : 1;
      foot = mis[1 - lead] > T.pivotAlign && mis[1 - lead] > mis[lead] ? 1 - lead : lead;
      d = clamp(r0, -T.pivotStepMax, T.pivotStepMax);
    } else if (Math.max(mis[0], mis[1]) > T.pivotAlign) {
      foot = mis[0] >= mis[1] ? 0 : 1;
      d = Math.abs(r0) > T.pivotDone ? r0 : 0;
    }
    if (foot < 0) return null;
    this.pv = { foot, from: this.legWorld, d };
    this.liftFoot(this.legs[foot], 0, 0, false, T.pivotSwing, T.pivotLift * this.k);
    return this.legWorld;
  }

  /** Start the gait clock from a standstill or a landing: the foot further behind lifts first, the other half a cycle later. */
  startClock(duty) {
    const [a, b] = this.legs;
    const along = (g) => (g.planted ? (g.ax - g.hx) * this.hx + (g.az - g.hz) * this.hz : 1e3);
    const first = along(a) <= along(b) + 1e-4 ? 0 : 1;
    const p0 = first === 0 ? duty : (duty + 0.5) % 1;
    this.phi = first === 0 ? duty : (duty + 0.5) % 1;
    this.phi = p0;
    this.clockOn = true;
    for (let i = 0; i < 2; i++) {
      const g = this.legs[i];
      g.p = i === 0 ? this.phi : (this.phi + 0.5) % 1;
      g.armed = i === first || g.p < duty;
    }
  }

  /** A foot leaves the ground: a stride step on the clock, or a short settle step on its own timer. */
  liftFoot(g, duty, cyc, clocked, ts = LOCO.settleSwing, liftH = LOCO.settleLift * this.k) {
    g.planted = false; g.w = 0; g.clocked = clocked; g.armed = false; g.fw0 = g.fw; g.liftH = liftH;
    g.ts = clocked ? Math.max(0.08, (1 - duty) * cyc) : ts;
    g.o0x = g.ox; g.o0z = g.oz;
    const vx = clocked ? this.vx : 0, vz = clocked ? this.vz : 0;
    g.mx = -vx * LOCO.tangentOut * g.ts; g.mz = -vz * LOCO.tangentOut * g.ts;
    g.nx = -vx * LOCO.tangentIn * g.ts; g.nz = -vz * LOCO.tangentIn * g.ts;
    this.debug.steps++;
  }

  /** Air-pose angle of a leg joint: the lead leg tucks further forward; rising tucks more than falling. */
  legAir(i, vy, joint) {
    const t = clamp(vy / AIR.vRef, -1, 1), up = Math.max(0, t), dn = Math.max(0, -t);
    const lead = i === this.lead;
    const r = AIR.rise, f = AIR.fall;
    if (joint === 'hip') return lerp(lead ? f.leadHip : f.trailHip, lead ? r.leadHip : r.trailHip, up) + (lead ? -0.1 : 0.05) * dn;
    return lerp(lead ? f.leadKnee : f.trailKnee, lead ? r.leadKnee : r.trailKnee, up);
  }
}

/**
 * Leg dimensions measured from a rigged model in its rest pose. `p(name)` returns a joint's world position
 * { x, y, z } (y up, z forward); names: upLegL, upLegR, kneeL, footL.
 */
export function dimsFromRest(p) {
  const up = p('upLegL'), up2 = p('upLegR'), kn = p('kneeL'), ft = p('footL'), hips = p('hips');
  const len = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const ang = (a, b) => Math.atan2(-(b.z - a.z), -(b.y - a.y));      // from straight down, positive: lower end backwards
  const t1 = ang(up, kn), t2 = ang(kn, ft);
  return {
    thigh: len(up, kn), shin: len(kn, ft), hipH: up.y, ankleH: ft.y,
    hipHalf: Math.abs(up.x - up2.x) / 2, thighRest: t1, kneeRest: t2 - t1,
    abdRest: Math.atan2(ft.x - up.x, up.y - ft.y),
    ...(hips ? { hipsX: hips.x, hipsZ: hips.z, hipFwd: up.z - hips.z } : {}),   // where the pelvis bone is, and the hip joints beside it     // how far the rest-pose foot is outside the hip (rad, + towards the left)
  };
}
