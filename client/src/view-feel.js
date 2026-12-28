// The weight of the first-person view: the head's stride, the give of the knees on landing, a lean into strafes, a wider view at a sprint, and a weapon that
// trails the hands a little. It moves the picture only: the aim is the view's direction, and nothing here turns that (a roll about it and small shifts of the
// eye are all). Pure math, no three.js: tests/view-feel.test.js. Numbers: view-feel-data.js. Used by fps.js; the strides are the ones the footsteps are heard on.

import { VIEW_FEEL, VIEW_MOTION, VIEW_MOTION_KEY } from './view-feel-data.js';
import { makeGait, stepGait, strideFor } from './sfx-data.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (dt, tau) => 1 - Math.exp(-dt / tau);
const ramp = (v, [a, b]) => { const u = clamp((v - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };

/** A damped spring { x, v } drawn to `to`; steps of at most 8 ms, so a slow frame cannot throw it. */
export function spring(s, to, freq, damp, dt) {
  const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
  for (let i = 0; i < n; i++) { s.v += (freq * freq * (to - s.x) - 2 * damp * freq * s.v) * h; s.x += s.v * h; }
  return s.x;
}

const defaultStore = () => { try { return globalThis.localStorage || null; } catch { return null; } };
const calmSystem = () => { try { return !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
/** The player's choice 'full' | 'reduced' | 'off'; without one, 'reduced' for people whose system asks for less motion. */
export function loadViewMotion(store = defaultStore()) {
  let v = null; try { v = store?.getItem(VIEW_MOTION_KEY); } catch { /* private mode */ }
  return Object.hasOwn(VIEW_MOTION, v ?? '') ? v : calmSystem() ? 'reduced' : 'full';
}
export function saveViewMotion(v, store = defaultStore()) { try { store?.setItem(VIEW_MOTION_KEY, Object.hasOwn(VIEW_MOTION, v) ? v : 'full'); } catch { /* private mode */ } }

export class ViewFeel {
  constructor(cfg = VIEW_FEEL) {
    this.C = cfg;
    this.out = { x: 0, y: 0, roll: 0, fov: 0, weapon: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 } };
    this.reset();
  }

  /** A fresh spawn: nothing carries over. */
  reset() {
    const s = () => ({ x: 0, v: 0 });
    this.gait = makeGait(); this.steps = 0; this.phase = 0; this.walk = 0; this.run = 0; this.roll = 0; this.fov = 0; this.rise = 0; this.y = null; this.ground = true; this.fall = 0; this.busy = 0;
    this.dip = s(); this.yaw = null; this.pitch = 0; this.turn = s(); this.tilt = s(); this.side = s(); this.push = s(); this.air = s();
  }

  /**
   * One frame. `i`: { f, l (speed forward and to the right of the view, m/s), onGround, vy, y (feet), yaw, pitch, jog, sprint (this soldier's top speeds, m/s),
   * sprinting, busy (a swing or shot is under way: the weapon keeps still) }; `motion`: VIEW_MOTION key. Returns `out`: x (right) and y shifts of the eye in m,
   * roll in rad, fov in degrees to add, and the weapon's shift (m) and turn (rad) in the camera's axes.
   */
  update(dt, i, motion = 'full') {
    const C = this.C, o = this.out, w = o.weapon, G = VIEW_MOTION[motion] || VIEW_MOTION.full;
    if (dt <= 0) return o;
    const speed = Math.hypot(i.f, i.l);
    // strides: a foot comes down each time the footstep is heard; the head is lowest just then
    for (const e of stepGait(this.gait, { speed, onGround: i.onGround, vy: i.vy, sprinting: i.sprinting, dt })) if (e.ev === 'step') this.steps++;
    // the phase runs on by itself and is drawn to the footfalls: a change of stride (into a sprint) or a landing cannot make it jump
    const stride = strideFor(speed, i.sprinting); if (i.onGround) this.phase += speed * dt / stride;
    this.phase += (this.steps + clamp(this.gait.dist / stride, 0, 1) - this.phase) * ease(dt, C.bob.sync);
    const ph = Math.PI * this.phase;
    this.walk += ((i.onGround ? ramp(speed, C.bob.from) : 0) - this.walk) * ease(dt, C.bob.ease);
    this.run += ((i.sprinting && i.f > 0 ? ramp(speed, [i.jog, i.jog + (i.sprint - i.jog) * 0.8]) : 0) - this.run) * ease(dt, C.runEase);
    const big = 1 + (C.bob.sprint - 1) * this.run, up = -Math.cos(2 * ph) * this.walk * big, sway = Math.sin(ph) * this.walk * big;

    // a step or kerb moves the feet at once; the eye glides after them
    if (this.y !== null && i.onGround && this.ground) { const d = i.y - this.y, slope = speed * dt * C.step.slope + 0.01; if (Math.abs(d) > slope) this.rise = clamp(this.rise - (d - Math.sign(d) * slope), -C.step.most, C.step.most); }
    this.rise *= 1 - ease(dt, C.step.ease);
    // landing
    if (!i.onGround) this.fall = Math.max(0, -i.vy);
    else if (!this.ground && this.fall > C.land.from) this.dip.v += C.land.perSpeed * Math.min(this.fall, C.land.most) * C.land.freq;
    if (i.onGround) this.fall = 0;
    this.y = i.y; this.ground = i.onGround;
    const dip = spring(this.dip, 0, C.land.freq, C.land.damp, dt);

    this.roll += (-C.roll * clamp(i.l / i.jog, -1, 1) - this.roll) * ease(dt, C.rollEase);
    this.fov += (C.fov * this.run - this.fov) * ease(dt, C.fovEase);
    o.x = sway * C.bob.x * G.view;
    o.y = this.rise + (up * C.bob.y - dip) * G.view;       // the glide over steps stays with every setting: without it the picture jerks
    o.roll = (this.roll + sway * C.bob.roll) * G.view;
    o.fov = this.fov * G.view;

    // the weapon: it trails a turning view and a changing walk, hangs back in the air, and comes down from the eye at a sprint
    const S = C.weapon, turned = this.yaw === null ? 0 : wrap(i.yaw - this.yaw) / dt, nodded = this.yaw === null ? 0 : (i.pitch - this.pitch) / dt;
    this.yaw = i.yaw; this.pitch = i.pitch;
    this.busy += ((i.busy ? 1 : 0) - this.busy) * ease(dt, i.busy ? 0.03 : 0.2);
    const k = G.weapon * (1 - 0.8 * this.busy), lim = (v, m) => clamp(v, -m, m), to = (s, v) => spring(s, v, S.freq, S.damp, dt);
    const turn = to(this.turn, lim(-turned * S.turn, S.turnMost)), tilt = to(this.tilt, lim(-nodded * S.turn, S.turnMost)), side = to(this.side, clamp(i.l / i.jog, -1, 1)), push = to(this.push, clamp(i.f / i.jog, -1, 1.6)), air = to(this.air, i.onGround ? 0 : clamp(-i.vy / 12, -1, 1));
    w.x = (sway * S.bob[0] - side * S.side + this.run * S.run.x) * k;
    w.y = (up * S.bob[1] + air * S.air - dip * S.land + this.run * S.run.y) * k;
    w.z = (push * S.push) * k;
    w.rx = (tilt + this.run * S.run.rx + dip * S.landTilt) * k;
    w.ry = (turn + sway * S.bobTurn + this.run * S.run.ry) * k;
    w.rz = (-side * S.sideTilt + turn * S.turnRoll + sway * S.bobTurn + this.run * S.run.rz) * k;
    return o;
  }
}
