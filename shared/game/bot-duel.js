// The Duel Yard's opponent (DESIGN §17.19, package M.1). It takes the place of a normal bot's brain (bots.js) and plays by
// the same rules as a person: it only calls match.guard and match.actions, turns at a limited speed, and answers what it
// sees after a reaction time. Skill is one of DUEL_LEVELS (duel-data.js).

import { selectWeapon } from './arsenal.js';
import { DUEL_LEVELS, DUEL_BOT as B } from './duel-data.js';
import { EXTRA_FX } from './extras-data.js';
import { offAngle } from './systems/guard.js';
import { aimTick } from './bot-aim.js';
import { WEAPONS } from './data.js';
import { useExtra, slamJump, dodgeChance, unseen, stalk } from './bot-extras.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class DuelBot {
  constructor(match, p, level) {
    this.m = match; this.p = p; this.level = level;
    this.wish = { x: 0, z: 0 }; this.sprint = false; this.jump = false;
    this.style = 'duellist'; this.skill = level / DUEL_LEVELS.length; this.used = {};
    this.reset();
  }

  get L() { return DUEL_LEVELS[this.level - 1]; }
  /** How far a quick swing of p (this bot unless given) reaches. */
  reach(p = this.p) { return this.m.guard.unit(p).swings.light.reach; }
  within([a, b]) { return a + (b - a) * this.m.rnd(); }
  chance(p) { return this.m.rnd() < p; }

  reset() {
    this.seenSwing = null; this.seenLeap = null; this.face = null; this.seenStagger = 0; this.seenGuard = null;
    this.guardFrom = null; this.guardTo = 0; this.noticed = 0; this.strikeAt = null; this.strikeKind = 'light';
    this.next = this.m.time + this.within(this.L.pause) * 0.5;
    this.jumpAt = null;
    this.side = this.chance(0.5) ? 1 : -1; this.sideAt = 0;
    this.lostFrom = this.lostTo = 0; this.backUntil = 0; this.saw = { x: 0, z: 0 }; this.near = this.reach() + this.within(B.inReach);
  }

  // The rest of a bot's interface (bots.js), which the match calls.
  onSpawn() { this.reset(); }
  onHurt() {}
  pickSpawn() { return null; }
  chooseLoadout() { return { unit: this.p.unit, primary: null, mender: false, grenades: false }; }

  /** Plan an attack `delay` from now. */
  strike(delay, kind = 'light') { this.strikeAt = this.m.time + delay; this.strikeKind = kind; }

  /** Notice what the foe just did, once per event, and decide on an answer. */
  watch(foe, d) {
    const m = this.m, t = m.time, L = this.L, f = m.guard.of(foe), me = m.guard.of(this.p);
    if (f.swing && f.swing !== this.seenSwing && f.swing.at < t) {      // (never within the tick it began: the order of play must not matter)
      this.seenSwing = f.swing;
      const at = t + this.within(L.react);
      if (f.swing.kind === 'vault') { this.lostFrom = f.swing.impact; this.lostTo = f.swing.impact + EXTRA_FX.vault.flight * 0.8 + this.within(L.react); return; }   // over its head: nobody turns before they have seen where to
      const jump = slamJump(m, this.p, foe, d), far = f.swing.kind === 'hook';
      if (jump !== null) { if (this.chance(dodgeChance(this.skill))) this.jumpAt = Math.max(at, jump); }
      else if ((far || (d < this.reach(foe) + B.threat && f.swing.kind !== 'vial')) && !me.swing) {
        if (f.swing.kind === 'heavy' && this.chance(L.stop)) this.strike(at - t);
        else if (this.chance(L.read)) {
          this.noticed = f.swing.at + B.hold;    // until then its own swing may still start: a trade
          this.guardFrom = Math.max(at, f.swing.impact - this.within(L.late));
          this.guardTo = f.swing.impact + B.dropAfter;
        }
      }
      if (this.chance(L.punish)) this.next = Math.min(this.next, f.swing.impact + this.within(L.react));
    }
    const leap = m.extras?.pounceAt(this.p);                           // a beast crouches: guard toward it
    if (leap && leap.pet !== this.seenLeap) {
      this.seenLeap = leap.pet;
      if (this.chance(L.read) && !me.swing) { this.noticed = t; this.guardFrom = Math.max(t + this.within(L.react), leap.land - 0.35); this.guardTo = leap.land + B.dropAfter; this.face = { at: leap.pet.pos, from: this.guardFrom - 0.25, to: leap.land }; }
    } else if (!leap) this.seenLeap = null;
    if (f.staggerUntil > t && f.staggerUntil !== this.seenStagger) {
      this.seenStagger = f.staggerUntil;
      if (this.chance(L.counter)) { this.guardFrom = null; this.strike(this.within(L.react)); }
    }
    if (f.guardAt === null) this.seenGuard = null;
    else if (this.seenGuard !== f.guardAt && t - f.guardAt > B.heldFor) {
      this.seenGuard = f.guardAt;
      if (this.chance(L.breaker) && (m.actions?.readyAt(this.p, 'melee.stagger') ?? 0) <= t) this.strike(this.within(L.react), 'heavy');
    }
  }

  /** A Deadeye's guns: shoot from afar, giving ground; the blade when the foe is about to arrive. True: that was its turn. */
  shoot(foe, d, dt) {
    const m = this.m, p = this.p, a = p.arsenal, E = m.extras, S = B.gun;
    const gun = E?.rank(p) && a.items.find((id) => WEAPONS[id].mag && a.ammo[id] + (a.reserve?.[id] ?? 0) >= 1);
    if (!gun) return false;
    const out = !!WEAPONS[a.cur].mag, G = m.guard;
    if (out ? d < S.stow : d < S.draw) { if (out) selectWeapon(a, G.unit(p).weapon, m.time); return false; }
    if (G.staggered(p) || G.of(p).swing) return false;
    G.lower(p);
    this.guardFrom = this.strikeAt = null;
    if (a.cur !== gun && a.reloading === null) selectWeapon(a, gun, m.time);
    m.combat.setTarget(p, `p${foe.id}`);
    p.pitch = 0;
    aimTick(this, dt);
    if (m.time >= this.sideAt) { this.sideAt = m.time + this.within(B.circle); if (this.chance(0.5)) this.side = -this.side; }
    const ux = (foe.pos.x - p.pos.x) / d, uz = (foe.pos.z - p.pos.z) / d, still = E.rank(p) >= 3 && d > S.rest, back = d < S.keep && !still ? -1 : 0, s = still ? 0 : this.side * S.strafe;
    this.wish.x = ux * back - uz * s; this.wish.z = uz * back + ux * s;
    return true;
  }

  update(dt) {
    const m = this.m, p = this.p, t = m.time, L = this.L, G = m.guard;
    this.wish.x = this.wish.z = 0; this.sprint = false; this.jump = false;
    let foe = null;
    for (const q of m.players.values()) if (q.alive && q.role === 'soldier' && q.team !== p.team && (!foe || flat(q.pos, p.pos) < flat(foe.pos, p.pos))) foe = q;
    if (!foe) { G.lower(p); return; }
    const d = flat(foe.pos, p.pos), me = G.of(p);
    if (unseen(m, foe, d)) {      // a Veil: it stands ready where it saw them last
      this.strikeAt = null;
      const turn = wrap(Math.atan2(-(this.saw.x - p.pos.x), -(this.saw.z - p.pos.z)) - p.yaw);
      if (!G.staggered(p) && !G.frozen) p.yaw = wrap(p.yaw + Math.max(-L.turn * dt, Math.min(L.turn * dt, turn)));
      return;
    }
    this.saw = { ...foe.pos };
    // Turn to face, at the level's speed.
    const look = this.face && t >= this.face.from && t < this.face.to ? this.face.at : foe.pos;
    const want = Math.atan2(-(look.x - p.pos.x), -(look.z - p.pos.z)), turn = wrap(want - p.yaw), max = L.turn * dt;
    if (!G.staggered(p) && !(m.extras?.leaping(p)) && (t < this.lostFrom || t >= this.lostTo)) p.yaw = wrap(p.yaw + Math.max(-max, Math.min(max, turn)));
    p.pitch = 0;
    if (G.frozen) return;
    this.watch(foe, d);
    if (this.shoot(foe, d, dt)) return;

    // Guard: a planned one, or a nervous one.
    if (this.guardFrom === null && me.guardAt === null && !me.swing && d < this.reach(foe) + B.threat && this.chance(L.fidget * dt)) {
      this.guardFrom = this.noticed = t; this.guardTo = t + this.within(B.fidget);
    }
    if (this.guardFrom !== null) {
      if (t >= this.guardTo) { this.guardFrom = null; G.lower(p); }
      else if (t >= this.guardFrom && me.guardAt === null) G.raise(p);
    } else if (me.guardAt !== null) G.lower(p);

    // Its profession's extra, and a jump over the other side's Shockwave.
    if (this.jumpAt !== null && t >= this.jumpAt) { this.jump = p.onGround; if (t > this.jumpAt + 0.2) this.jumpAt = null; }
    if (this.guardFrom === null && this.strikeAt === null && !me.swing && !G.staggered(p) && useExtra(m, p, foe, d, this.skill, dt)) { if (me.swing?.kind === 'vault') { this.next = me.nextSwing; this.strike(me.nextSwing - t); } return; }

    // Attack.
    const facing = offAngle(p.pos, p.yaw, foe.pos) < B.aimed, open = (this.guardFrom === null || t < this.noticed) && !me.swing && !G.staggered(p);
    if (this.strikeAt === null && open && t >= this.next && d < this.near && !stalk(m, p, foe, d)) {
      const up = G.of(foe).guardAt !== null;
      if (!up || this.chance(L.rash)) this.strike(0);
      else this.next = t + this.within(L.react);        // look again in a moment
    }
    if (this.strikeAt !== null && t >= this.strikeAt && open && facing && d < this.near) {
      const err = this.strikeKind === 'heavy' ? m.actions?.use(p, 'melee.stagger', `p${foe.id}`) : G.swing(p);
      if (!err) { this.near = this.reach() + this.within(B.inReach); this.next = me.nextSwing + this.within(L.pause) * Math.min(1, m.guard.unit(p).swings.light.interval / B.tempo); if (G.of(foe).staggerUntil > me.nextSwing && this.chance(L.counter)) this.next = me.nextSwing + this.within(B.again);   // a long stagger takes a second blow
        this.backUntil = me.nextSwing - (1 - L.space) * B.retreat; }
      if (!err || this.strikeKind === 'heavy') this.strikeAt = null;
    } else if (this.strikeAt !== null && t > this.strikeAt + 1) this.strikeAt = null;
    if (open && facing && d > B.lunge[0] && d < B.lunge[1] && this.chance(L.lunge * dt * 5)) m.actions?.use(p, 'melee.dash', `p${foe.id}`);

    // Feet: in to strike, out of reach between attacks, circling meanwhile.
    if (t >= this.sideAt) { this.sideAt = t + this.within(B.circle); if (this.chance(0.5)) this.side = -this.side; }
    const ux = (foe.pos.x - p.pos.x) / (d || 1), uz = (foe.pos.z - p.pos.z) / (d || 1);
    const going = this.strikeAt !== null || t >= this.next - 0.25 || (me.swing && !me.swing.landed);
    const wait = this.reach(foe) + B.wait, goal = going ? this.reach() + B.hit : B.close + (wait - B.close) * L.space;
    let fwd = d > goal + 0.2 ? 1 : d < (going ? B.close : goal - 0.3) ? -1 : 0;
    if (!going && t < this.backUntil && L.space > 0.4 && d < wait) fwd = -1;
    const cloud = L.space > 0.4 && !going ? m.extras?.cloudAt(p) ?? m.extras?.wireAt(p) : null;      // walk out of a Lethargy cloud, round a Tripwire
    const s = d < B.runFrom ? this.side * L.strafe : 0;
    let x = ux * fwd - uz * s, z = uz * fwd + ux * s;
    if (cloud) { x += (p.pos.x - cloud.x) * 0.5; z += (p.pos.z - cloud.z) * 0.5; }
    const back = this.strikeAt === null ? stalk(m, p, foe, d) : null;             // veiled: around to their back
    if (back) { x = back.x - p.pos.x; z = back.z - p.pos.z; }
    const l = Math.hypot(x, z);
    if (l > 1) { x /= l; z /= l; }
    this.wish.x = x; this.wish.z = z;
    this.sprint = d > B.runFrom || !!back;
  }
}
