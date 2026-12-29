// The work layer of a soldier (mining, building, mending): where the tool is held and how the back bends, for the body others see or for the own hands in first
// person. Moves are in work-look-data.js; q-character.js and viewmodel.js put the tool and the arms where `out` says, systems/work.js starts and stops it.

import * as THREE from 'three';
import { WORK_MOVES, WORK_SWAP } from './work-look-data.js';

const DEG = Math.PI / 180, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t;
const EASE = { smooth: (u) => u * u * (3 - 2 * u), in: (u) => u * u, out: (u) => 1 - (1 - u) * (1 - u) };
const smooth = EASE.smooth;
const _e = new THREE.Euler(0, 0, 0, 'YXZ');

/** The tool's turn for `aim` = [up, turn, roll] in degrees; a tool points along -Z, up +Y. */
export const toolTurn = (aim, out = new THREE.Quaternion()) => out.setFromEuler(_e.set(aim[0] * DEG, aim[1] * DEG, aim[2] * DEG, 'YXZ'));

const NUM = ['lean', 'twist', 'sink'];
/** The pose of a cyclic list of keys at `t`: { pos, aim, lean, twist, sink } (numbers as in the data). */
export function sampleKeys(keys, cycle, t) {
  t = ((t % cycle) + cycle) % cycle;
  let i = keys.length - 1;
  while (i > 0 && keys[i].t > t) i--;
  const a = keys[i], b = keys[(i + 1) % keys.length], end = i + 1 < keys.length ? b.t : cycle + b.t, u = EASE[b.ease || 'smooth'](clamp((t - a.t) / (end - a.t), 0, 1));
  const out = { pos: a.pos.map((v, k) => lerp(v, b.pos[k], u)), aim: a.aim.map((v, k) => lerp(v, b.aim[k], u)) };
  for (const k of NUM) out[k] = lerp(a[k] || 0, b[k] || 0, u);
  return out;
}

export class WorkLayer {
  /** `side`: 'body' or 'view'. */
  constructor(side) {
    this.side = side;
    this.kind = null; this.move = null;     // what is shown; it stays while the tool is put away
    this.on = false;
    this.p = 0;                             // 0 the weapon is in hand .. 1 at work
    this.t = 0;                             // s of work since the tool was up
    this.blows = 0;                         // blows struck so far
    this.face = null;                       // world yaw the body turns to, or null
    const S = WORK_SWAP[side];
    this.stow = { pos: new THREE.Vector3(...S.pos), q: toolTurn(S.aim) };
    this.out = { pos: new THREE.Vector3(), q: new THREE.Quaternion(), lean: 0, twist: 0, sink: 0, hips: 0, stride: 0 };
  }

  /** Work of `kind` from now on, or null: put the tool away. */
  set(kind) {
    if (kind && this.kind !== kind) { this.kind = kind; this.move = WORK_MOVES[kind]; this.t = 0; this.p = 0; this.blows = 0; }
    if (kind && !this.on) this.t = 0;
    this.on = !!kind;
  }

  get active() { return this.on || this.p > 0; }
  /** Is the tool (and not the weapon) in the hands? */
  get tooled() { return this.active && (this.move.same || this.p >= WORK_SWAP.away); }
  /** Does the arc burn now? */
  get arcing() { return this.on && this.p >= 1 && !!this.move.arcs?.some(([a, b]) => { const t = this.t % this.move.cycle; return t >= a && t < b; }); }
  /** 0..1: how far the work has taken over the body. */
  get weight() { return smooth(this.p); }

  update(dt) {
    if (!this.active) return this.out;
    const M = this.move;
    this.p = clamp(this.p + (this.on ? dt / WORK_SWAP.time : -dt / WORK_SWAP.back), 0, 1);
    if (this.on && this.p >= 1) {
      const was = this.t; this.t += dt;
      if (M.blow !== undefined) this.blows += Math.floor((this.t - M.blow) / M.cycle) - Math.floor((was - M.blow) / M.cycle);
    }
    const k = sampleKeys(M[this.side], M.cycle, this.t), o = this.out, w = this.weight, shake = this.arcing ? M.tremble || 0 : 0;
    o.pos.set(k.pos[0] + Math.sin(this.t * 71) * shake, k.pos[1] + Math.sin(this.t * 93 + 1) * shake, k.pos[2]);
    toolTurn(k.aim, o.q);
    if (!M.same && this.p < 1) {   // the tool comes up from where the weapon went
      const u = smooth(clamp((this.p - WORK_SWAP.away) / (1 - WORK_SWAP.away), 0, 1));
      o.pos.lerpVectors(this.stow.pos, o.pos, u); o.q.slerpQuaternions(this.stow.q, o.q.clone(), u);
    }
    o.lean = k.lean * DEG * w; o.twist = k.twist * DEG * w; o.sink = k.sink * w; o.hips = (M.hips || 0) * DEG; o.stride = M.stride || 0;
    return o;
  }

  /** While the weapon is still in the hands: how far it is on its way down (0..1). */
  get away() { return this.move?.same ? 0 : smooth(clamp(this.p / WORK_SWAP.away, 0, 1)); }
}
