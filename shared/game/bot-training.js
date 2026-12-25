// The sparring partner of the training match (DESIGN §17.22). It takes the place of a normal bot's brain and does one thing at
// a time: stand still, swing slowly, hold its guard up, or fight for real as the Duel Yard's first level.

import { DuelBot } from './bot-duel.js';
import { TRAINING as T } from './training-data.js';

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class TrainingBot extends DuelBot {
  constructor(match, p, post) {
    super(match, p, T.bot.spar.level);
    this.post = post;
    this.mode = 'stand';
    this.at = 0;            // attack: the next swing; guard: the next change
  }

  setMode(mode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.at = this.m.time + 1;
    this.m.guard.lower(this.p);
    this.reset();
  }

  update(dt) {
    if (this.mode === 'spar') { super.update(dt); return; }
    const m = this.m, p = this.p, G = m.guard;
    this.wish.x = this.wish.z = 0; this.sprint = false; this.jump = false;
    const st = m.stamina?.of(p);
    if (st) st.v = 100;                          // it never tires of holding its guard
    let foe = null;
    for (const q of m.players.values()) if (q.alive && q.role === 'soldier' && q.team !== p.team) foe = q;
    const d = foe ? Math.hypot(foe.pos.x - p.pos.x, foe.pos.z - p.pos.z) : Infinity;
    const chase = d < T.far && this.mode !== 'stand', to = chase ? foe.pos : this.post;
    const look = d < T.far ? foe.pos : this.post;
    const turn = wrap(Math.atan2(-(look.x - p.pos.x), -(look.z - p.pos.z)) - p.yaw), max = T.bot.turn * dt;
    if (!G.staggered(p)) p.yaw = wrap(p.yaw + Math.max(-max, Math.min(max, turn)));
    p.pitch = 0;
    const dx = to.x - p.pos.x, dz = to.z - p.pos.z, l = Math.hypot(dx, dz);
    if (l > (chase ? T.bot.stand : 1)) { this.wish.x = dx / l; this.wish.z = dz / l; }
    if (m.time < this.at || d > this.reach()) return;
    if (this.mode === 'attack') { if (G.swing(p) === null) this.at = m.time + T.bot.every; }
    else if (this.mode === 'guard') {
      const [up, down] = T.bot.guardFor;
      if (G.of(p).guardAt === null) { if (G.raise(p) === null) this.at = m.time + up; }
      else { G.lower(p); this.at = m.time + down; }
    }
  }
}
