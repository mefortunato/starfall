// Plays a set of blade moves (blade-moves-data.js) for one soldier, seen from outside or in first person: what the arms, the blade, the body and
// the left hand do at this moment. No scene objects: q-character.js and viewmodel.js pose their rigs from `out`.
//
// The poses are authored as places (where the grip is, where the blade points). tools/blade-solve.mjs works out how a real arm would hold each of them, and
// this plays those joints (blade-arms-data.js): one smooth curve per joint through all poses of a move, so nothing stops at a pose, the hand travels in
// an arc, and no joint can take a way round that an arm does not have. The parts of the body do not move together: the hips start a blow, the chest
// follows, the wrist hangs back and comes through at the moment the blow falls (BLADE_MOTION `chain`).

import * as THREE from 'three';
import { BLADE_SETS, BLADE_MOTION as M } from './blade-moves-data.js';
import { ARM_KEYS, ARM_RIG } from './blade-arms-data.js';
import { heldAt, gripLean } from './hands.js';
import { bendArm, handTurn, chestTurn } from './arm-pose.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), smooth = (u) => u * u * (3 - 2 * u);
const V = (a = [0, 0, 0]) => new THREE.Vector3(...a);

// ---- a pose as a list of numbers, so that one curve carries all of it

/** What the numbers of a pose are: name -> how many. `arm`: shoulder to wrist; `pole`: where the elbow points (in first person the forearm's direction); `...L` the left arm on the weapon; `off` the free hand. */
const FIELDS = { hips: 1, foot: 3, yaw: 1, lean: 1, tilt: 1, arm: 3, pole: 3, roll: 1, flex: 1, radial: 1, slant: 1, off: 3, poleL: 3, spinL: 1, flatL: 1, slantL: 1, rollL: 1, flexL: 1, radialL: 1, flare: 1, flareL: 1, free: 1, grip: 1, brace: 1 };
/** Which part of the body a number belongs to: the parts of the chain that start a blow one after another. */
const PART = { hips: 'hips', foot: 'hips', yaw: 'chest', lean: 'chest', tilt: 'chest', arm: 'arm', pole: 'arm', flare: 'arm', roll: 'wrist', flex: 'wrist', radial: 'wrist', slant: 'arm' };
const AT = {}, PARTS = ['hips', 'chest', 'arm', 'wrist', 'off'], partOf = [];
let SIZE = 0;
for (const [k, n] of Object.entries(FIELDS)) { AT[k] = SIZE; for (let i = 0; i < n; i++) partOf.push(PARTS.indexOf(PART[k] || 'off')); SIZE += n; }

/** The authored numbers of a pose (`k`) with its solved joints (`j`, blade-arms-data.js) as one list. */
function pack(k, j) {
  const p = new Float64Array(SIZE), put = (n, v) => { if (Array.isArray(v)) v.forEach((x, i) => { p[AT[n] + i] = x; }); else p[AT[n]] = v || 0; };
  for (const n of ['yaw', 'lean', 'tilt', 'hips']) put(n, k[n]);
  put('foot', k.foot || [0, 0, 0]);
  for (const n of ['arm', 'pole', 'roll', 'flex', 'radial', 'slant', 'poleL', 'spinL', 'flatL', 'slantL', 'rollL', 'flexL', 'radialL', 'flare', 'flareL']) put(n, j[n]);
  put('off', Array.isArray(k.off) ? k.off : j.off); put('free', Array.isArray(k.off) ? 1 : 0); put('grip', k.off === 'grip' ? 1 : 0); put('brace', k.off === 'brace' ? 1 : 0);
  return p;
}

/** Moves of the profession extras that borrow another; anything unknown is thrown with the left hand. */
const CASTS = { slam: 'heavy' };
const compiled = new Map(), HOLD = { grip: 'grip', brace: 'brace' };
/** A set's poses ready to play: { ready, guard, stagger: [{ t, p }], moves: { id: [{ t, p }] }, thrust, chain, chainFor, carry, hold }. */
export function bladeSet(name = 'light', side = 'body') {
  const key = `${name}/${side}`;
  if (!compiled.has(key)) {
    const S = BLADE_SETS[name], D = S[side], J = ARM_KEYS[name][side], moves = {};
    for (const [id, keys] of Object.entries(D.moves)) moves[id] = keys.map((k, i) => ({ t: k.t, p: pack(k, J.moves[id][i]) }));
    compiled.set(key, { ready: pack(D.ready, J.ready), guard: pack(D.guard, J.guard), stagger: D.stagger.map((k, i) => ({ t: k.t, p: pack(k, J.stagger[i]) })), moves, thrust: S.thrust || [], chain: S.chain, chainFor: S.chainFor, carry: S.carry ?? 0, hold: S.hold || HOLD });
  }
  return compiled.get(key);
}

// ---- curves

/** A hand that is off the weapon takes the turn it will have on it, so that it comes to the handle ready to close: these numbers mean nothing while it is free. */
function reachAhead(keys) {
  const FLAT = [['flatL'], (p) => p[AT.brace] > 0], HANDLE = [['spinL', 'slantL', 'flexL', 'radialL'], (p) => p[AT.grip] > 0 || p[AT.brace] > 0];
  const out = keys.map((k) => ({ ...k, p: Float64Array.from(k.p) }));
  for (const [names, held] of [FLAT, HANDLE]) out.forEach((k, i) => {
    if (held(k.p)) return;
    let from = null; for (let d = 1; d < out.length && !from; d++) from = [out[i - d], out[i + d]].find((x) => x && held(x.p));
    if (from) { for (const n of names) k.p[AT[n]] = from.p[AT[n]]; }
  });
  return out;
}

/**
 * One smooth curve through poses: `keys` = [{ t (s), p }], leaving the first with the speed `v0` and coming to rest at the last. Between two poses each number follows a
 * cubic; at a pose its speed is that of the parabola through its neighbours, held to `M.pass` times the slower side so that it never swings far past.
 */
class Track {
  constructor(keys, v0) {
    this.keys = keys = reachAhead(keys); this.end = keys[keys.length - 1].t;
    this.speed = keys.map(() => new Float64Array(SIZE));
    const n = keys.length;
    for (let i = 1; i < n - 1; i++) {
      const a = keys[i - 1], b = keys[i], c = keys[i + 1], h0 = b.t - a.t, h1 = c.t - b.t, out = this.speed[i];
      for (const [k, size] of Object.entries(FIELDS)) {
        const o = AT[k]; let d0 = 0, d1 = 0, m = 0;
        for (let x = o; x < o + size; x++) { const u = (b.p[x] - a.p[x]) / h0, v = (c.p[x] - b.p[x]) / h1; out[x] = (u * h1 + v * h0) / (h0 + h1); d0 += u * u; d1 += v * v; m += out[x] * out[x]; }
        // the blow falls while the arm is still gaining speed: it arrives faster than it came on the average, as far as the way beyond can take that up
        const len = Math.sqrt(m), most = b.blow ? Math.max(Math.min(M.arrive * Math.sqrt(d0), M.passBlow * Math.sqrt(d1)), 0) : M.pass * Math.sqrt(Math.min(d0, d1));
        if (len > most || (b.blow && len > 1e-6)) for (let x = o; x < o + size; x++) out[x] *= most / len;
      }
    }
    if (v0) { const h = keys[1].t - keys[0].t; for (let x = 0; x < SIZE; x++) this.speed[0][x] = v0[x] * Math.min(1, M.carryOver / h); }
  }
  /** The pose at time `t`, part by part: `shift` says how far each part of the body is ahead (s). */
  at(t, shift, out) {
    const K = this.keys, n = K.length - 1;
    for (let part = 0; part < PARTS.length; part++) {
      const s = clamp(t + shift[part], 0, this.end);
      let i = 0; while (i < n - 1 && K[i + 1].t <= s) i++;
      const h = K[i + 1].t - K[i].t, u = clamp((s - K[i].t) / h, 0, 1), u2 = u * u, u3 = u2 * u, a = 2 * u3 - 3 * u2 + 1, b = (u3 - 2 * u2 + u) * h, c = 1 - a, d = (u3 - u2) * h, p = K[i].p, q = K[i + 1].p, v = this.speed[i], w = this.speed[i + 1];
      for (let x = 0; x < SIZE; x++) if (partOf[x] === part) out[x] = a * p[x] + b * v[x] + c * q[x] + d * w[x];
    }
    return out;
  }
}

// ---- the arm of the soldier the poses were made for: where grip and blade are for these joints

const nominal = {};
/** The measurements of that arm (blade-arms-data.js ARM_RIG) as hands.js wants them. */
export function nominalHand(side) {
  if (nominal[side]) return nominal[side];
  const R = ARM_RIG.hands[side], H = { side, body: 'nominal', a: R.a, b: R.b, shoulder: V(R.shoulder) };
  for (const k of ['up', 'lo', 'hinge', 'along', 'palm', 'center']) H[k] = V(R[k]);
  return nominal[side] = H;
}
export const nominalHold = (set) => ARM_RIG.holds[set];

const _s = V(), _q = new THREE.Quaternion(), _w = V();
/** Grip and blade for the right arm's joints in `o`, into o.pos and o.q; `side` body (from the chest) or view (from the eye). */
function wield(o, side, set) {
  const H = nominalHand('r'), hold = nominalHold(set), view = side === 'view' && ARM_RIG.view[set];
  if (view) _s.set(...view.shoulder); else _s.copy(H.shoulder).applyQuaternion(chestTurn(o.yaw, o.lean, o.tilt, ARM_RIG.rest, _q));
  _w.copy(o.arm).add(_s);
  H.flare = view ? o.flare : 0;
  const A = view ? bendArm(H, _s, _w, null, o.pole) : bendArm(H, _s, _w, o.pole);
  heldAt(H, hold, _w, A.q.multiply(handTurn(H, o.roll, o.flex, o.radial, _q)), view ? 1 : ARM_RIG.size, o.pos, o.q, o.slant); o.q.normalize();
  if (view) { o.pos.set(-o.pos.x, o.pos.y, -o.pos.z).multiplyScalar(view.size); o.q.premultiply(_q.set(0, 1, 0, 0)); }   // the arm's axes are the camera's turned half round
}

export class BladeLayer {
  constructor(name = 'light', side = 'body') {
    this.name = name; this.side = side;
    this.set = bladeSet(name, side);
    this.pose = Float64Array.from(this.set.ready); this.was = Float64Array.from(this.pose); this.vel = new Float64Array(SIZE); this.slip = new Float64Array(SIZE); this.now = new Float64Array(SIZE);
    this.shift = new Float64Array(PARTS.length);
    this.out = { pos: V(), q: new THREE.Quaternion(), foot: V(), arm: V(), pole: V(), off: V(), poleL: V(), drag: V(), hold: this.set.hold, seat: gripLean(nominalHand('r'), nominalHold(name)) };
    this.time = 0; this.chainAt = -9; this.step = -1;
    this.clear();
    this.show();
  }

  clear() { this.move = null; this.state = 'ready'; this.t = 9; this.track = null; this.rest = this.set.ready; this.stop = 0; this.knock = { x: 0, v: 0 }; this.staggerFor = 0; this.vel.fill(0); this.slip.fill(0); }

  /** From whatever it is doing, at the speed it is doing it, through `keys` ([{ t (s), p }]). */
  enter(state, keys) {
    this.state = state; this.t = 0; this.rest = keys[keys.length - 1].p; this.slip.fill(0);
    this.track = new Track([{ t: 0, p: Float64Array.from(this.pose) }, ...keys], this.vel);
    if (state !== 'move') this.move = null;
  }

  /** A swing begins; its blow falls in `windup` s. `kind`: light (the next cut of the chain), heavy or lunge. */
  swing(kind, windup) {
    const S = this.set;
    let id = kind;
    if (kind === 'light') { this.step = this.time - this.chainAt > S.chainFor ? 0 : (this.step + 1) % S.chain.length; this.chainAt = this.time; id = S.chain[this.step]; }
    const keys = S.moves[id] ?? S.moves[CASTS[kind] ?? 'cast'], at = (t) => (t <= 1 ? t * windup : windup + t - 1), last = keys[keys.length - 1], hit = keys.findIndex((k) => k.t >= 1);
    const end = [{ t: at(last.t) + M.settle, p: S.ready }];
    if (kind === 'light') { end[0].t += M.linger.for; end.unshift({ t: at(last.t) + M.linger.for, p: last.p.map((x, i) => x + (S.ready[i] - x) * M.linger.home) }); }
    this.enter('move', [...keys.map((k, i) => ({ t: at(k.t), p: k.p, blow: i === hit })), ...end]);
    this.move = { id, kind, keys, windup, top: at(keys[Math.max(0, hit - 1)].t) };
    return id;
  }
  guard(on) {
    if (on) { if (this.state !== 'guard') this.enter('guard', [{ t: M.blend.guard, p: this.set.guard }]); } else if (this.state === 'guard') this.enter('ready', [{ t: M.blend.lower, p: this.set.ready }]);
  }
  stagger(seconds) { this.enter('stagger', this.set.stagger.map((k) => ({ t: k.t * seconds, p: k.p }))); this.staggerFor = seconds; }
  /** The match says the blow fell now: a blade that is a moment behind is where it should be at once. */
  land() {
    if (this.state !== 'move' || this.t >= this.move.windup) return;
    this.slip.set(this.pose);
    this.t = this.move.windup; this.stop = 0;
    this.sample(this.now);
    for (let i = 0; i < SIZE; i++) this.slip[i] -= this.now[i];
    this.update(0);
  }
  /** The swing was broken off. */
  halt() { if (this.state === 'move') this.enter('ready', [{ t: M.blend.stop, p: this.set.ready }]); }
  /** A blow met the blade: it jumps back by about `power` and springs home. */
  hit(power) { this.knock.v += power * M.knock.freq; }
  /** Everything stands still for `s` seconds. */
  freeze(s = M.freeze) { this.stop = Math.max(this.stop, s); }

  /** Seconds of a move's own scale: 0..1 in the windup, then 1 + seconds. */
  get phase() { const m = this.move; return this.state !== 'move' ? -1 : this.t < m.windup ? this.t / m.windup : 1 + this.t - m.windup; }
  get cutting() { const p = this.phase; return p >= M.strike[0] && p <= M.strike[1]; }
  /** Anything but the plain stance: the arms belong to the fight whatever the legs do. */
  get busy() { return this.state !== 'ready'; }

  /** The pose of the present curve, each part of the body at its own moment. At the blow itself all of them are on time. */
  sample(out) {
    if (!this.track) { out.set(this.rest); return; }
    const S = this.shift, m = this.move, C = M.chain, t = this.t; S.fill(0);
    if (m) {
      const w = m.windup, gather = t < w ? Math.sin(Math.PI * t / w) : 0, down = t > m.top && t < w ? Math.sin(Math.PI * (t - m.top) / (w - m.top)) : 0;
      S[0] = C.hips * w * gather; S[1] = C.chest * w * gather; S[3] = this.set.thrust.includes(m.id) ? 0 : -C.wrist * (w - m.top) * down; S[4] = -C.off * smooth(clamp(t / 0.15, 0, 1));
    }
    this.track.at(t, S, out);
  }

  update(dt) {
    this.time += dt;
    if (this.stop > 0) { this.stop -= dt; return this.out; }
    this.t += dt;
    const K = this.knock, n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
    for (let i = 0; i < n; i++) { K.v += (-M.knock.freq * M.knock.freq * K.x - 2 * M.knock.damp * M.knock.freq * K.v) * h; K.x += K.v * h; }
    if (this.state === 'stagger' && this.t >= this.staggerFor) this.enter('ready', [{ t: M.blend.back, p: this.set.ready }]);
    this.was.set(this.pose);
    this.sample(this.pose);
    if (this.track && this.t > this.track.end + M.chain.off) { this.track = null; if (this.state === 'move') { this.state = 'ready'; this.move = null; } }
    const left = Math.exp(-dt * M.catchUp);
    for (let i = 0; i < SIZE; i++) { this.slip[i] *= left; this.pose[i] += this.slip[i]; if (dt > 1e-5) this.vel[i] = (this.pose[i] - this.was[i]) / dt; }
    this.show(dt);
    return this.out;
  }

  /** The numbers as things: places, directions, joints. */
  show(dt = 0) {
    const o = this.out, p = this.pose;
    for (const [k, n] of Object.entries(FIELDS)) if (n === 1) o[k] = p[AT[k]]; else o[k].set(p[AT[k]], p[AT[k] + 1], p[AT[k] + 2]);
    o.pole.normalize(); if (o.poleL.lengthSq() > 1e-6) o.poleL.normalize();
    // the free hand trails behind its own way
    o.drag.lerp(_w.set(this.vel[AT.off], this.vel[AT.off + 1], this.vel[AT.off + 2]).multiplyScalar(-M.drag.per).clampLength(0, M.drag.most), 1 - Math.exp(-dt * M.drag.rate));
    if (this.state === 'stagger') {
      const w = M.wobble.amp * Math.exp(-this.t * M.wobble.fade);
      o.tilt += Math.sin(this.t * M.wobble.rate) * w; o.yaw += Math.cos(this.t * M.wobble.rate * 0.8) * w * 0.6;
    }
    // breathing: the arms ride on the chest, the blade a moment later
    const b = M.breathe, a = this.time * b.rate;
    o.arm.y += Math.sin(a) * b.amp; o.off.y += Math.sin(a - 0.3) * b.amp; o.radial += Math.sin(a - 0.9) * b.wrist;
    o.radial += this.knock.x * M.knock.wrist;
    wield(o, this.side, this.name);
    return o;
  }
}
