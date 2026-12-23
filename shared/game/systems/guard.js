// Guard and committed swings (DESIGN §17.19 A). Every unit's own weapon fights this way (units-data.js: the numbers per unit;
// guard-data.js: what they share). `settings.guard: false` turns it off: match.guard does not exist and melee rolls to hit.
//
// A melee swing is a commitment: a visible windup, then it lands on whoever is in reach and in front at that moment, with no
// hit roll. A guard covers the front: raised in time it stops the blow and staggers the attacker, held too long it only softens
// it, and a guard break beats it. Creatures and structures are hit the same way; a guard also softens a creature's bite.
// Swings are started by aim.js (a `shot` with a unit's weapon), combat.js (auto-attack in tab mode) and melee.js (Lunge, Stagger).
//
// match.guard (people and bots alike):
//   swing(p, kind, K?, land?) → null | error   kind: light | lunge | heavy, or a move of its own (extras.js). Lowers the guard first. Errors: frozen, dead, weapon, staggered, busy
//   raise(p) / lower(p)                  null | error (also: again, stamina)
//   of(p) → { swing: { kind, at, impact, free } | null, guardAt | null, staggerUntil, nextSwing, nextGuard }   (read only)
//   unit(p)                              the UNIT_TIERS record of the melee weapon p carries
//   guarding(p, from) → null | 'fresh' | 'held'   would p's guard stop a blow from position `from` now?
//   bite(p, from) → multiplier            a creature strikes p from there: what the guard leaves of it
//   frozen                                nobody swings or guards (the Duel Yard's countdown)
//   interrupt(v)                          a blow stops v's fragile windup
//   stats                                 { swings, hits, fresh, held, broken, missed, stopped, bites }
// Messages in: guard { on }, swing {} (a light one; Lunge and Stagger go out as actions). Out, to everyone near: swing { a, k, w, s } (s = windup), guard { a, on },
// clash { a, v, r, n, s } (r: hit | guard | held | break | miss | stop; n = damage, s = seconds of stagger it caused).
// snap.sys.guard = [guard up, stagger seconds left].

import { getRace } from '../../races.js';
import { COMBAT, WEAPON_COMBAT } from '../combat-data.js';
import { STRUCTURES } from '../data.js';
import { combineStats } from '../stats.js';
import { selectWeapon } from '../arsenal.js';
import { isMelee, MELEE } from '../melee-data.js';
import { unitTier, tierOfItems, tierOfWeapon } from '../units-data.js';
import { GUARD } from '../guard-data.js';

/** The cooldowns the units' own ones replace (perks and pairings still scale the result). */
const BASE = { 'melee.dash': MELEE.dash.cooldown, 'melee.stagger': MELEE.stagger.cooldown };
const r2 = (v) => Math.round(v * 100) / 100;

/** Angle (rad, 0..pi) between where a soldier at `pos` with camera yaw `yaw` faces and the point `at`. */
export function offAngle(pos, yaw, at) {
  const dx = at.x - pos.x, dz = at.z - pos.z, l = Math.hypot(dx, dz);
  if (l < 1e-6) return 0;
  return Math.acos(Math.max(-1, Math.min(1, (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / l)));
}

export default function guardSystem(match) {
  if (match.settings.guard === false) return { id: 'guard' };
  const S = GUARD.stamina;
  const states = new WeakMap();
  const fresh = () => ({ swing: null, guardAt: null, staggerUntil: 0, nextSwing: 0, nextGuard: 0, riposteUntil: 0, mul: 1 });
  const of = (p) => { let s = states.get(p); if (!s) states.set(p, s = fresh()); return s; };
  const stats = { swings: 0, hits: 0, fresh: 0, held: 0, broken: 0, missed: 0, stopped: 0, bites: 0 };
  const unit = (p) => unitTier(tierOfItems(p.arsenal?.items));
  const armed = (p) => tierOfWeapon(p.arsenal?.cur) > 0;      // its unit's weapon is in hand
  const idOf = (p) => `p${p.id}`;
  const now = () => match.time;
  const staggered = (p) => of(p).staggerUntil > now() || match.combat.stunned(p);
  const near = (p) => (q) => !q.pos || (q.pos.x - p.pos.x) ** 2 + (q.pos.z - p.pos.z) ** 2 <= COMBAT.visualRange ** 2;
  const tell = (p, msg) => match.broadcast(msg, near(p));

  function spend(p, n) {
    const st = match.stamina?.of(p);
    if (!st) return true;
    st.v = Math.max(0, st.v - n);
    st.idle = 0;              // the refill waits, as after a sprint
    return st.v > 0;
  }

  /** The movement speed of p's state; stats are only recomputed (and sent) when it changes. */
  function pace(p) {
    const s = of(p);
    const mul = s.staggerUntil > now() ? GUARD.speed.stagger : s.guardAt !== null ? GUARD.speed.guard : s.swing && now() < s.swing.impact ? GUARD.speed.windup : 1;
    if (mul === s.mul) return;
    s.mul = mul;
    match.refreshStats(p);
  }

  function ready(p) {
    if (api.frozen || match.over) return 'frozen';
    if (!p?.alive || p.role !== 'soldier' || !p.arsenal) return 'dead';
    if (match.services?.isOpen(p) || match.actions?.casting(p)) return 'busy';
    return staggered(p) ? 'staggered' : null;
  }

  function lower(p, again = unit(p).guard.again) {
    const s = of(p);
    if (s.guardAt === null) return null;
    s.guardAt = null;
    s.nextGuard = Math.max(s.nextGuard, now() + again);
    tell(p, { t: 'guard', a: idOf(p), on: 0 });
    pace(p);
    return null;
  }

  function raise(p) {
    const err = ready(p);
    if (err) return err;
    const s = of(p);
    if (s.guardAt !== null) return null;
    if (s.swing) return 'busy';
    if (now() < s.nextGuard) return 'again';
    if ((match.stamina?.of(p)?.v ?? S.raise + 1) <= S.raise) return 'stamina';
    if (!armed(p) && (!tierOfItems(p.arsenal.items) || !selectWeapon(p.arsenal, unit(p).weapon))) return 'weapon';   // the client draws it too
    if (match.extras?.stowing(p)) return 'again';
    spend(p, S.raise);
    s.guardAt = now();
    tell(p, { t: 'guard', a: idOf(p), on: 1 });
    pace(p);
    return null;
  }

  /** A swing of p's unit, or (extras.js) any other committed move: K has its windup, interval and recover, `land(p)` is what it does. */
  function swing(p, kind = 'light', own = null, land = null) {
    const U = unit(p), K = own ?? U.swings[kind], err = ready(p);
    if (err) return err;
    if (!armed(p) && !(own && tierOfItems(p.arsenal.items) && selectWeapon(p.arsenal, U.weapon))) return 'weapon';
    const s = of(p);
    if (s.swing || now() < s.nextSwing - 1e-6) return 'busy';
    lower(p);
    const sure = !own && U.guard.riposte && s.riposteUntil > now() ? U.guard.riposte.mul : 1, slow = own ? 1 : match.reduce('swingTime', 1, p), windup = K.windup * slow;
    if (!own) s.riposteUntil = 0;
    s.swing = { kind, w: p.arsenal.cur, K, mul: sure, at: now(), impact: now() + windup, free: now() + windup + K.recover * slow, landed: false, land };
    s.nextSwing = now() + K.interval * slow;
    if (!own) stats.swings++;
    tell(p, { t: 'swing', a: idOf(p), k: kind, w: p.arsenal.cur, s: r2(windup) });
    pace(p);
    return null;
  }

  function stagger(p, seconds) {
    const s = of(p);
    s.staggerUntil = Math.max(s.staggerUntil, now() + seconds);
    s.swing = null;
    lower(p);
    match.actions?.cancel(p, 'stunned');
    pace(p);
  }

  function guarding(p, from) {
    const s = of(p), G = unit(p).guard;
    if (s.guardAt === null || now() < s.guardAt + G.raise - 1e-6 || offAngle(p.pos, p.yaw, from) > G.arc) return null;
    return now() - s.guardAt <= G.fresh ? 'fresh' : 'held';
  }

  /**
   * What a swing of p lands on now, nearest first: enemy soldiers and creatures in reach, in front and not behind a wall; a
   * structure only when nobody living is there (or when it is the one p attacks). A soldier in tab mode always reaches toward
   * the target they fight: there the facing is not theirs to steer finely.
   */
  function victims(p, K) {
    const out = [], c = match.combat, mine = match.aim?.mode(p) ? null : c.engagedOf(p), eye = c.eyeOf(p);
    const add = (id, at, d, reach, h, ignore = null, after = 0) => {
      if (d > reach || (id !== mine && offAngle(p.pos, p.yaw, at) > K.arc)) return;
      if (match.los(eye, [at.x, at.y + h * 0.6, at.z], ignore)) out.push({ id, d: id === mine ? -1 : d + after });     // `last` things (a banner) only when nobody else is there
    };
    for (const q of match.players.values()) {
      if (!q.alive || q.role !== 'soldier' || q.team === p.team || match.extras?.leaping(q)) continue;     // (blades pass under a Vault)
      add(idOf(q), q.pos, Math.hypot(q.pos.x - p.pos.x, q.pos.y - p.pos.y, q.pos.z - p.pos.z), K.reach, getRace(q.race).height);
    }
    for (const e of match.entities.values()) {
      if (!e.alive || e.team === p.team || e.targetable === false || !e.pos) continue;
      const d = Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
      if (d < K.reach + 8 && Math.abs(e.pos.y - p.pos.y) < K.reach + (e.height ?? 1)) add(e.id, e.pos, d, K.reach + (e.radius ?? 0.5), e.height ?? 1, e, e.last ? 9 : 0);
    }
    out.sort((x, y) => x.d - y.d);
    const n = K.targets ?? 1;
    if (out.length && !(mine?.[0] === 's' && !out.some((o) => o.id === mine))) return out.slice(0, n).map((o) => o.id);
    let best = null, bd = Infinity;
    for (const s of match.structures.values()) {
      if (s.team === p.team || s.hp <= 0) continue;
      const R = STRUCTURES[s.type].radius, d = Math.hypot(s.x - p.pos.x, s.z - p.pos.z), id = `s${s.id}`;
      if (d - R > K.reach + 1 || (id !== mine && (d >= bd || offAngle(p.pos, p.yaw, s) > GUARD.cone + Math.asin(Math.min(1, R / (d || 1)))))) continue;
      if (c.canAttack(p, id, K.reach) !== null) continue;
      best = id; bd = id === mine ? -1 : d;
    }
    return best ? [best, ...out.slice(0, n - 1).map((o) => o.id)] : out.slice(0, n).map((o) => o.id);
  }

  /** The blow itself, through combat.js: perks, gear and professions count, nothing rolls to hit and only gear brings crits. */
  const strike = (p, id, sw, dmg) => match.combat.resolveAttack(p, id, { weapon: sw.w, source: 'guard', dmg, noMiss: true, critAdd: -COMBAT.critBase, quiet: true }).n;

  /** A blow in the windup of a fragile move stops it. */
  function interrupt(v) {
    const s = of(v), w = s.swing;
    if (!w?.K.fragile || now() >= w.impact) return;
    s.swing = null; stats.stopped++;
    tell(v, { t: 'clash', a: idOf(v), v: null, r: 'stop', n: 0, k: w.kind });
    pace(v);
  }

  function land({ p, id, sw, how }) {
    const a = idOf(p), K = sw.K;
    if (!id) { stats.missed++; tell(p, { t: 'clash', a, v: null, r: 'miss', n: 0 }); return; }
    if (id[0] !== 'p') {                         // a creature or a structure: no guard; the guard break stuns creatures
      const W = WEAPON_COMBAT[sw.w].dmg, mul = K.dmg / unitTier(tierOfWeapon(sw.w)).swings.light.dmg * sw.mul, t = match.combat.resolve(id);
      const n = strike(p, id, sw, [W[0] * mul, W[1] * mul]);
      if (K.breaks && t?.kind === 'entity') match.melee?.stun(t.obj, MELEE.stagger.stun[sw.w] * MELEE.stagger.entityMul, p);
      stats.hits++;
      tell(p, { t: 'clash', a, v: id, r: 'hit', n: Math.round(n), s: 0 });
      match.hook('onBlow', p, id, 'hit', sw);
      return;
    }
    const v = match.players.get(+id.slice(1));
    let r = 'hit', sec = 0, dmg = K.dmg * sw.mul;
    if (how && K.breaks) {
      r = 'break'; sec = GUARD.broken.stagger; stats.broken++;
      lower(v, GUARD.broken.again);
      stagger(v, sec);
    } else if (how) {
      const G = unit(v).guard;
      dmg *= Math.max(G.share, K.through ?? 0);
      r = how === 'fresh' ? 'guard' : 'held';
      stats[how]++;
      if (how === 'fresh') {
        sec = G.stagger;
        stagger(p, sec);
        if (G.riposte) of(v).riposteUntil = now() + G.riposte.for;
        const st = match.stamina?.of(v);
        if (st) st.v = Math.min(st.v + S.refund, 100);
      }
    } else {
      stats.hits++;
      interrupt(v);
    }
    const n = strike(p, id, sw, [dmg / COMBAT.pvpDamage, dmg / COMBAT.pvpDamage]);   // damagePlayer applies pvpDamage
    tell(p, { t: 'clash', a, v: id, r, n: Math.round(n), s: sec });
    match.hook('onBlow', p, id, r, sw);
  }

  function bite(p, from) {
    if (!guarding(p, from)) return 1;
    stats.bites++;
    if (!spend(p, S.ranged)) lower(p, GUARD.broken.again);
    return GUARD.creature;
  }

  const api = match.guard = { swing, interrupt, raise, lower, of, unit, guarding, bite, stagger, staggered, frozen: false, stats, clear: (p) => { states.set(p, fresh()); match.refreshStats(p); } };

  return {
    id: 'guard',

    // After everyone has moved: blows that fall in the same tick are all judged before any is dealt, so neither side is favoured.
    afterMove(dt) {
      const due = [], own = [];
      for (const p of match.players.values()) {
        if (!p.alive || p.role !== 'soldier') continue;
        const s = of(p);
        if (s.guardAt !== null && !spend(p, S.drain * dt)) lower(p, GUARD.broken.again);   // out of breath
        if (s.swing && p.arsenal.cur !== s.swing.w) s.swing = null;                         // put the blade away
        if (s.guardAt !== null && !armed(p)) lower(p);
        if (s.swing && !s.swing.landed && now() >= s.swing.impact - 1e-6) {
          s.swing.landed = true;
          if (s.swing.land) { own.push([p, s.swing.land]); continue; }
          const hit = victims(p, s.swing.K);
          for (const id of hit.length ? hit : [null]) due.push({ p, id, sw: s.swing, how: id?.[0] === 'p' ? guarding(match.players.get(+id.slice(1)), p.pos) : null });
        }
        if (s.swing?.landed && now() >= s.swing.free) s.swing = null;
        if (s.asked && !s.swing && now() >= s.nextSwing - 1e-6) { s.asked = false; swing(p); }
        pace(p);
      }
      for (const d of due) land(d);
      for (const [p, fn] of own) if (p.alive && !staggered(p)) fn(p);
    },

    onSpawn(p) { states.set(p, fresh()); },
    onLeave(p) { states.delete(p); },
    onKill(v) { states.set(v, fresh()); },

    modifyPlayerDamage(dmg, v, attacker, weapon) {
      if (!attacker?.pos || !weapon || isMelee(weapon) || GUARD.unguardable.includes(weapon) || !guarding(v, attacker.pos)) return dmg;
      if (!spend(v, S.ranged)) lower(v, GUARD.broken.again);
      return dmg * GUARD.ranged;
    },

    playerStats(s, p) {
      const mul = states.get(p)?.mul ?? 1;
      return mul === 1 ? s : combineStats(s, { speed: mul });
    },

    canAutoAttack: (ok, p) => ok && !staggered(p) && !api.frozen,

    actionCooldown: (sec, p, id) => (BASE[id] && p?.arsenal && armed(p) ? sec * unit(p).cooldowns[id] / BASE[id] : sec),

    messages: {
      guard(p, msg) { if (msg.on) { of(p).asked = false; raise(p); } else lower(p); },
      swing(p) { const s = of(p); if (swing(p) === 'busy' && s.nextSwing - now() <= GUARD.buffer) s.asked = true; },
    },

    welcome: () => ({ on: 1 }),
    snapshot(p) {
      if (!p.alive || p.role !== 'soldier') return undefined;
      const s = of(p);
      return [s.guardAt !== null ? 1 : 0, r2(Math.max(0, s.staggerUntil - now()))];
    },
  };
}
