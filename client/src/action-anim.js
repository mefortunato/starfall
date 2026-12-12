// Character action animations (M.3d): melee swing, ranged recoil, hit flinch and the directional death. Pure logic (no three.js):
// curves and an ActionLayer per character that adds its reactions to the locomotion pose (locomotion.js) before the skeleton is
// posed. Every number is in action-anim-data.js. The layer never touches the legs of a living character, so a flinch or a swing
// does not stop the run; death freezes the pose of the moment and folds it down.

import { WEAPON_COMBAT } from '../../shared/game/combat-data.js';
import { SWING, RECOIL, FLINCH, DEATH } from './action-anim-data.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (u) => u * u * (3 - 2 * u);
const EASE = { in: (u) => u * u, out: (u) => 1 - (1 - u) * (1 - u), smooth };

// ---------------------------------------------------------------- melee swing

/** Seconds a swing of weapon `w` in `style` takes: its attack interval (data) scaled and clamped, so a heavy weapon swings slowly. */
export function swingTime(w, style, data = SWING) {
  const interval = WEAPON_COMBAT[w]?.interval ?? 1.2;
  const wm = data.weapons[w]?.mul ?? 1;
  return clamp(interval * data.dur.frac * wm * (data.durMul[style] ?? 1), data.dur.min, data.dur.max);
}

/** The style a weapon swings in unless a special (Lunge, Stagger) says otherwise. */
export const swingStyle = (w, data = SWING) => data.weapons[w]?.style || data.fallback;

const KEY_FIELDS = ['w', 'lean', 'yaw', 'wp', 'off'];
/** Sample a keyframe list at k (0..1) into `out`: { w, arm: [shoulder, elbow], lean, yaw, wp, off }. */
export function sampleKeys(keys, k, out = { arm: [0, 0] }) {
  k = clamp(k, 0, 1);
  let i = 0;
  while (i < keys.length - 2 && k > keys[i + 1].t) i++;
  const a = keys[i], b = keys[i + 1];
  const u = b.t > a.t ? clamp((k - a.t) / (b.t - a.t), 0, 1) : 1;
  const e = (EASE[b.ease] || smooth)(u);
  for (const f of KEY_FIELDS) out[f] = lerp(a[f], b[f], e);
  out.arm[0] = lerp(a.arm[0], b.arm[0], e);
  out.arm[1] = lerp(a.arm[1], b.arm[1], e);
  return out;
}

/** The share of the swing at which the blow lands (the key with the fastest approach), for sounds and tests. */
export function strikeTime(style, data = SWING) {
  const keys = data.keys[style];
  let best = 0, bi = 1;
  for (let i = 1; i < keys.length; i++) if (keys[i].ease === 'in') { best = i; break; }
  bi = best || 1;
  return keys[bi].t;
}

// ---------------------------------------------------------------- recoil spring

/** Spring settings of a weapon (null = no recoil). */
export function recoilOf(w, data = RECOIL) {
  const r = data.weapons[w] || data.default;
  return r.none ? null : r;
}

/** One step of the recoil spring `s` ({ x, v }) with natural frequency w and damping ratio z (sub-stepped so it stays stable). */
export function stepSpring(s, dt, w = RECOIL.freq, z = RECOIL.damp) {
  const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
  for (let i = 0; i < n; i++) {
    s.v += (-w * w * s.x - 2 * z * w * s.v) * h;
    s.x += s.v * h;
  }
  return s;
}

// ---------------------------------------------------------------- flinch

/** Flinch amplitude (0..1) for a health drop of `frac` of the maximum: `min` for a scratch, `max` from `full` up. */
export function flinchAmp(frac, data = FLINCH) {
  const u = clamp(frac / data.full, 0, 1);
  return lerp(data.min, data.max, Math.sqrt(u));
}

/** Flinch envelope at `t` s: a quick rise, then an exponential decay; 0 after `dur`. */
export function flinchEnv(t, data = FLINCH) {
  if (t <= 0 || t >= data.dur) return 0;
  const tail = 1 - smooth(clamp((t - data.dur * 0.6) / (data.dur * 0.4), 0, 1));
  return (t < data.attack ? t / data.attack : Math.exp(-(t - data.attack) / data.decay)) * tail;
}

// ---------------------------------------------------------------- death

/** Death parameters of a race (the default with the race's overrides). */
export function deathParams(race, data = DEATH) { return { ...data.default, ...(data.races[race] || {}) }; }

/**
 * Toppling curve at `t` s after death: 0 upright .. 1 lying, accelerating like a fall (0 until `delay`), then a small rebound
 * that rings out (`bounce`, `ring`), then holds at 1.
 */
export function fallCurve(t, P) {
  const u = (t - P.delay) / P.fall;
  if (u <= 0) return 0;
  if (u < 1) return u * u;
  const s = (u - 1) * P.fall;
  return 1 - P.bounce * Math.exp(-s / (P.ring * 0.4)) * Math.abs(Math.sin((Math.PI * s) / P.ring));
}

/** How far the legs have given way at `t` s (0..1, eased over `buckle`, starting a little before the fall). */
export function buckleCurve(t, P) {
  return smooth(clamp(t / P.buckle, 0, 1));
}

/**
 * Fall direction in the character's frame (x right, z forward) away from an attacker at world offset (dx, dz) from the body,
 * for a body facing yaw (group.rotation.y, the model faces +Z). Null attacker: DEATH.fallback (onto the back).
 */
export function fallDirection(yaw, dx, dz, data = DEATH) {
  const m = Math.hypot(dx ?? 0, dz ?? 0);
  if (!(m > 1e-4)) return data.fallback.slice();
  return toLocal(yaw, -dx / m, -dz / m);            // away from the attacker
}

/** A world offset (x, z) in the frame of a body that faces `yaw` (group.rotation.y; x is its left, z forward). */
export function toLocal(yaw, x, z) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [x * c - z * s, x * s + z * c];
}

/** Copy the numbers of pose `src` into `dst` (both from clonePose / Locomotion.pose); no allocation. */
export function copyPose(dst, src) {
  for (const k in src) if (typeof src[k] === 'number') dst[k] = src[k];
  dst.twistShare = src.twistShare;
  for (let i = 0; i < 2; i++) { Object.assign(dst.legs[i], src.legs[i]); Object.assign(dst.arms[i], src.arms[i]); }
  return dst;
}

export function clonePose(p) {
  return {
    ...p, twistShare: p.twistShare,
    legs: p.legs.map((l) => ({ ...l })), arms: p.arms.map((a) => ({ ...a })),
  };
}

// ---------------------------------------------------------------- the layer

export class ActionLayer {
  constructor(race) {
    this.race = race;
    this.reset();
  }

  reset() {
    this.sw = null;                       // { style, t, dur, flip }
    this.flipNext = false;
    this.spring = { x: 0, v: 0 };
    this.recoilK = RECOIL.default;
    this.fl = null;                       // { t, amp, ax, az } (attacker direction in the local frame)
    this.dead = false;
    this.dt = 0;                          // seconds since death
    this.fallDir = [0, -1];
    this.frozen = null;
    this.out = { w: 0, arm: [0, 0], lean: 0, yaw: 0, wp: 0, off: 0 };
    this.view = { fall: 0, buckle: 0, tilt: 0 };
  }

  /** Start a melee swing of `w`. `style` defaults to the weapon's own. Restarting mid-swing begins the new one at once. */
  swing(w, style, seconds) {
    style = style || swingStyle(w);
    this.sw = { style, t: 0, dur: seconds ?? swingTime(w, style), flip: this.flipNext };
    this.flipNext = !this.flipNext;
    return this.sw;
  }

  /** A shot of weapon `w`: kick the recoil spring (stacking up to RECOIL.cap kicks). */
  recoil(w) {
    const r = recoilOf(w);
    if (!r) return;
    this.recoilK = r;
    this.spring.x = Math.min(this.spring.x + r.kick, r.kick * RECOIL.cap);
  }

  /** Taking damage worth `frac` of the maximum health, from an attacker at (ax, az) in the local frame (x right, z forward), or null. */
  flinch(frac, ax = null, az = null) {
    const amp = flinchAmp(frac);
    if (this.fl && flinchEnv(this.fl.t) > amp) return;           // a bigger reaction is still playing
    const m = ax == null ? 0 : Math.hypot(ax, az);
    this.fl = { t: 0, amp, ax: m > 1e-4 ? ax / m : 0, az: m > 1e-4 ? az / m : 0 };
  }

  /** Die: fall away from the attacker (local direction [x, z], see fallDirection), the pose of this moment is kept. */
  die(dir, pose) {
    if (this.dead) return;
    this.dead = true;
    this.dt = 0;
    this.fallDir = dir || DEATH.fallback.slice();
    this.P = deathParams(this.race);
    this.frozen = pose ? clonePose(pose) : null;
    this.sw = null; this.fl = null; this.spring.x = this.spring.v = 0;
  }

  update(dt) {
    if (this.dead) {
      this.dt += dt;
      const v = this.view;
      v.fall = fallCurve(this.dt, this.P);
      v.buckle = buckleCurve(this.dt, this.P);
      v.tilt = v.fall * this.P.end;
      return;
    }
    if (this.sw) { this.sw.t += dt; if (this.sw.t >= this.sw.dur) this.sw = null; }
    if (this.fl) { this.fl.t += dt; if (this.fl.t >= FLINCH.dur) this.fl = null; }
    if (this.spring.x !== 0 || this.spring.v !== 0) {
      stepSpring(this.spring, dt, RECOIL.freq, RECOIL.damp);
      if (Math.abs(this.spring.x) < 1e-4 && Math.abs(this.spring.v) < 1e-3) this.spring.x = this.spring.v = 0;
    }
  }

  /** Is anything playing on a living character (so the weapon needs its pitch added)? */
  get active() { return !!(this.sw || this.fl || this.spring.x); }

  /** Weapon pitch added by the swing and the recoil (rad, tip up +). */
  weaponPitch() {
    let wp = this.spring.x * this.recoilK.wp;          // (character.js: positive raises the tip)
    if (this.sw) wp = lerp(wp, -this.out.wp, this.out.w);
    return wp;
  }

  /** Add the living reactions to a locomotion pose `p` (in place). Call once per frame after Locomotion.update. */
  apply(p) {
    const R = p.arms[1], Lf = p.arms[0], S = this.spring;
    this.out.w = 0; this.out.wp = 0;
    if (S.x) {                                       // recoil: the arm rises, the torso rocks back, the head follows
      const k = this.recoilK;
      R.shoulder -= S.x;
      R.elbow += S.x * RECOIL.armElbow;
      p.lean -= S.x * k.lean;
      p.headPitch += S.x * k.head;
    }
    if (this.fl) {                                   // flinch: pushed away from the attacker, head and arms snap
      const f = this.fl, e = flinchEnv(f.t) * f.amp;
      p.lean -= f.az * e * FLINCH.lean;
      p.sway += f.ax * e * FLINCH.sway;
      p.chestYaw += f.ax * e * FLINCH.yaw;
      p.headPitch += e * FLINCH.head * (f.az >= 0 ? 1 : -0.3);
      for (const A of p.arms) { A.shoulder += e * FLINCH.arm; A.elbow += e * FLINCH.elbow; }
    }
    if (this.sw) {                                   // melee swing: wind-up, strike, recover
      const s = this.sw, o = sampleKeys(SWING.keys[s.style] || SWING.keys[SWING.fallback], s.t / s.dur, this.out);
      R.shoulder = lerp(R.shoulder, o.arm[0], o.w);
      R.elbow = lerp(R.elbow, o.arm[1], o.w);
      Lf.shoulder += o.off;
      const flip = s.flip ? SWING.backhand : 1;
      p.lean += o.lean;
      p.chestYaw += o.yaw * flip;
    }
    return p;
  }

  /** The pose of a dead character: the frozen pose folded down by the buckle (into `out`, a clonePose of the frozen pose). */
  applyDeath(out) {
    const P = this.P, D = DEATH.pose, b = this.view.buckle, f = this.frozen;
    const back = this.fallDir[1] < 0 ? 1 : 0;           // falling onto the back: the head and arms go back, the torso rocks back
    out.lean = f.lean + D.lean * b * (back ? -0.5 : 1);
    out.headPitch = f.headPitch + D.head * b * P.limp * (back ? 1 : -1);
    out.sway = f.sway; out.chestYaw = f.chestYaw; out.legYaw = f.legYaw; out.pelvisRoll = f.pelvisRoll; out.pelvisY = f.pelvisY;
    for (let i = 0; i < 2; i++) {
      const L = out.legs[i], F = f.legs[i], kn = b * P.kneel;
      L.hip = F.hip + D.hip * kn;
      L.knee = F.knee + D.knee * kn;
      L.ankle = F.ankle - (D.hip + D.knee) * kn * 0.5;
      const A = out.arms[i], G = f.arms[i];
      A.shoulder = G.shoulder + (back ? D.shoulder : -D.shoulderOpp) * b * P.limp * (i === 1 ? 1 : 0.8);
      A.elbow = G.elbow + (0.3 - G.elbow) * b * 0.6;
    }
    return out;
  }
}
