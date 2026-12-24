// Plays a set of blade moves (blade-moves-data.js) for one soldier, seen from outside or in first person: what the grip, the blade, the body and
// the left hand do at this moment. No scene objects: q-character.js and viewmodel.js pose their rigs from `out`.

import * as THREE from 'three';
import { BLADE_SETS, BLADE_MOTION as M } from './blade-moves-data.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t;
const EASE = { linear: (u) => u, in: (u) => u * u, out: (u) => 1 - (1 - u) ** 2, smooth: (u) => u * u * (3 - 2 * u) };
const V = (a) => new THREE.Vector3(...a);
const NUM = ['yaw', 'lean', 'tilt', 'hips', 'elbow'];

/** The turn of a weapon (blade along -Z, +Y toward the wrist) pointing along `dir`. */
export function bladeTurn(dir, up) {
  const z = V(dir).normalize().negate(), x = V(up).cross(z).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, z.clone().cross(x), z));
}
/** The wrist side at key `i` of a move: opposite to where the blade is going, so the edge leads. */
export function edgeUp(keys, i) {
  // the first pose of a windup already holds the blade for the blow, not for the way up
  const d = V(keys[i].dir).normalize(), go = V((keys[i ? i + 1 : 2] || keys[i]).dir).normalize().sub(V((keys[i - 1] || keys[i]).dir).normalize());
  go.addScaledVector(d, -go.dot(d));
  return go.lengthSq() < 1e-6 ? [0, 1, 0] : go.normalize().negate().toArray();
}
const pose = (k = {}, up = k.up) => ({
  pos: V(k.pos), q: bladeTurn(k.dir, up), yaw: k.yaw || 0, lean: k.lean || 0, tilt: k.tilt || 0, elbow: k.elbow || 0, hips: k.hips || 0, foot: V(k.foot || [0, 0, 0]), fore: V(k.fore || [0, 0, -1]),
  off: V(Array.isArray(k.off) ? k.off : [0, 0, 0]), free: Array.isArray(k.off) ? 1 : 0, grip: k.off === 'grip' ? 1 : 0, brace: k.off === 'brace' ? 1 : 0,
});
const copy = (o, p) => { o.pos.copy(p.pos); o.q.copy(p.q); o.foot.copy(p.foot); o.fore.copy(p.fore); o.off.copy(p.off); for (const k of [...NUM, 'free', 'grip', 'brace']) o[k] = p[k]; return o; };
function mix(o, a, b, u) {
  // the free hand's place only means something where the hand is free
  if (a.free && b.free) o.off.lerpVectors(a.off, b.off, u); else o.off.copy(b.free ? b.off : a.off);
  o.pos.lerpVectors(a.pos, b.pos, u); o.q.slerpQuaternions(a.q, b.q, u); o.foot.lerpVectors(a.foot, b.foot, u); o.fore.lerpVectors(a.fore, b.fore, u);
  for (const k of [...NUM, 'free', 'grip', 'brace']) o[k] = lerp(a[k], b[k], u);
  return o;
}

/** Moves of the profession extras that borrow another; anything unknown is thrown with the left hand. */
const CASTS = { slam: 'heavy' };
const compiled = new Map(), HOLD = { grip: 'grip', brace: 'brace' };
/** A set's poses ready to play: { ready, guard, stagger, moves: { id: [{ t, ease, p }] }, chain, chainFor, carry, hold }. */
export function bladeSet(name = 'light', side = 'body') {
  const key = `${name}/${side}`;
  if (!compiled.has(key)) {
    const S = BLADE_SETS[name], D = S[side], moves = {};
    for (const [id, keys] of Object.entries(D.moves)) moves[id] = keys.map((k, i) => ({ t: k.t, ease: EASE[k.ease] || EASE.smooth, p: pose(k, k.up || edgeUp(keys, i)) }));
    compiled.set(key, { ready: pose(D.ready), guard: pose(D.guard), stagger: pose(D.stagger), moves, chain: S.chain, chainFor: S.chainFor, carry: S.carry ?? 0, hold: S.hold || HOLD });
  }
  return compiled.get(key);
}

export class BladeLayer {
  constructor(name = 'light', side = 'body') {
    this.name = name;
    this.set = bladeSet(name, side);
    this.out = copy(pose({ pos: [0, 0, 0], dir: [0, 0, -1], up: [0, 1, 0] }), this.set.ready);
    this.from = copy(pose({ pos: [0, 0, 0], dir: [0, 0, -1], up: [0, 1, 0] }), this.set.ready);
    this.raw = copy(pose({ pos: [0, 0, 0], dir: [0, 0, -1], up: [0, 1, 0] }), this.set.ready);
    this.out.hold = this.set.hold;
    this.time = 0; this.chainAt = -9; this.step = -1;
    this.clear();
  }

  clear() { this.move = null; this.state = 'ready'; this.t = 0; this.inFor = 0.001; this.inT = 1; this.stop = 0; this.knock = { x: 0, v: 0 }; this.staggerFor = 0; }

  enter(state, blend) { copy(this.from, this.out); this.state = state; this.t = 0; this.inT = 0; this.inFor = Math.max(0.001, blend); }

  /** A swing begins; its blow falls in `windup` s. `kind`: light (the next cut of the chain), heavy or lunge. */
  swing(kind, windup) {
    const S = this.set;
    let id = kind;
    if (kind === 'light') { this.step = this.time - this.chainAt > S.chainFor ? 0 : (this.step + 1) % S.chain.length; this.chainAt = this.time; id = S.chain[this.step]; }
    this.enter('move', M.blend.move);
    this.move = { id, kind, keys: S.moves[id] ?? S.moves[CASTS[kind] ?? 'cast'], windup };
    return id;
  }
  guard(on) {
    if (on) { if (this.state !== 'guard') this.enter('guard', M.blend.guard); } else if (this.state === 'guard') this.enter('ready', M.blend.lower);
  }
  stagger(seconds) { this.enter('stagger', M.blend.stagger); this.staggerFor = seconds; }
  /** The match says the blow fell now: a blade that is a moment behind is where it should be at once. */
  land() {
    if (this.state !== 'move' || this.t >= this.move.windup) return;
    this.t = this.move.windup; this.stop = 0; this.update(0);
  }
  /** The swing was broken off. */
  halt() { if (this.state === 'move') this.enter('ready', M.blend.stop); }
  /** A blow met the blade: it jumps back by about `power` and springs home. */
  hit(power) { this.knock.v += power * M.knock.freq; }
  /** Everything stands still for `s` seconds. */
  freeze(s = M.freeze) { this.stop = Math.max(this.stop, s); }

  /** Seconds of a move's own scale: 0..1 in the windup, then 1 + seconds. */
  get phase() { const m = this.move; return this.state !== 'move' ? -1 : this.t < m.windup ? this.t / m.windup : 1 + this.t - m.windup; }
  get cutting() { const p = this.phase; return p >= M.strike[0] && p <= M.strike[1]; }
  /** Anything but the plain stance: the arms belong to the fight whatever the legs do. */
  get busy() { return this.state !== 'ready'; }

  update(dt) {
    this.time += dt;
    if (this.stop > 0) { this.stop -= dt; return this.out; }
    this.t += dt; this.inT += dt;
    const K = this.knock, n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
    for (let i = 0; i < n; i++) { K.v += (-M.knock.freq * M.knock.freq * K.x - 2 * M.knock.damp * M.knock.freq * K.v) * h; K.x += K.v * h; }
    const S = this.set, r = this.raw;
    if (this.state === 'move') {
      const keys = this.move.keys, p = this.phase, last = keys[keys.length - 1];
      if (p >= last.t + M.settle) { this.state = 'ready'; this.move = null; copy(r, S.ready); }
      else if (p >= last.t) mix(r, last.p, S.ready, EASE.smooth((p - last.t) / M.settle));
      else {
        let i = 0; while (keys[i].t <= p) i++;
        const a = i ? keys[i - 1] : null, b = keys[i];
        // out of the pose it was in: the first key is reached from `from` over its own time, not by the short blend
        mix(r, a ? a.p : this.from, b.p, b.ease(clamp((p - (a?.t ?? 0)) / (b.t - (a?.t ?? 0)), 0, 1)));
        if (!a) this.inT = this.inFor;
      }
    } else if (this.state === 'stagger') {
      if (this.t >= this.staggerFor) { this.enter('ready', M.blend.back); copy(r, S.ready); } else copy(r, S.stagger);
    } else copy(r, this.state === 'guard' ? S.guard : S.ready);
    mix(this.out, this.from, r, this.inT >= this.inFor ? 1 : EASE.out(this.inT / this.inFor));
    if (this.state === 'stagger') {
      const w = M.wobble.amp * Math.exp(-this.t * M.wobble.fade);
      this.out.tilt += Math.sin(this.t * M.wobble.rate) * w; this.out.yaw += Math.cos(this.t * M.wobble.rate * 0.8) * w * 0.6;
    }
    this.out.pos.y += Math.sin(this.time * M.breathe.rate) * M.breathe.amp;
    return this.out;
  }
}
