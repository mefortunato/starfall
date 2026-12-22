// Guard and committed swings (DESIGN §17.19 A, package M.1; numbers: guard-data.js). Runs only when the match sets
// `settings.guard`; otherwise match.guard does not exist and melee works as before.
//
// A melee swing is a commitment: a visible windup, then it lands on whoever is in reach and in front at that moment, with no
// hit roll. A guard covers the front: raised in time it stops the blow and staggers the attacker, held too long it only softens
// it, and a heavy swing breaks it. aim.js (a `shot` with a melee weapon) and melee.js (Lunge, Stagger) start swings through here.
//
// match.guard (people and bots alike):
//   swing(p, kind) → null | error        kind: a key of GUARD.swings. Lowers the guard first. Errors: frozen, dead, weapon, staggered, busy
//   raise(p) / lower(p)                  null | error (also: again, stamina)
//   of(p) → { swing: { kind, at, impact, free } | null, guardAt | null, staggerUntil, nextSwing, nextGuard }   (read only)
//   guarding(p, from) → null | 'fresh' | 'held'   would p's guard stop a blow from position `from` now?
//   frozen                                nobody swings or guards (the Duel Yard's countdown)
//   stats                                 { swings, hits, fresh, held, broken, missed, stopped }
// Messages in: guard { on }, swing {} (a light one; Lunge and Stagger go out as actions). Out, to everyone near: swing { a, k, w, s } (s = windup), guard { a, on },
// clash { a, v, r, n, s } (r: hit | guard | held | break | miss | stop; n = damage, s = seconds of stagger it caused).
// snap.sys.guard = [guard up, stagger seconds left].

import { getRace } from '../../races.js';
import { COMBAT } from '../combat-data.js';
import { combineStats } from '../stats.js';
import { selectWeapon } from '../arsenal.js';
import { isMelee } from '../melee-data.js';
import { GUARD } from '../guard-data.js';

const r2 = (v) => Math.round(v * 100) / 100;

/** Angle (rad, 0..pi) between where a soldier at `pos` with camera yaw `yaw` faces and the point `at`. */
export function offAngle(pos, yaw, at) {
  const dx = at.x - pos.x, dz = at.z - pos.z, l = Math.hypot(dx, dz);
  if (l < 1e-6) return 0;
  return Math.acos(Math.max(-1, Math.min(1, (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / l)));
}

export default function guardSystem(match) {
  if (!match.settings.guard) return { id: 'guard' };
  const G = GUARD.guard, S = GUARD.stamina;
  const states = new WeakMap();
  const fresh = () => ({ swing: null, guardAt: null, staggerUntil: 0, nextSwing: 0, nextGuard: 0, mul: 1 });
  const of = (p) => { let s = states.get(p); if (!s) states.set(p, s = fresh()); return s; };
  const stats = { swings: 0, hits: 0, fresh: 0, held: 0, broken: 0, missed: 0, stopped: 0 };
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
    return staggered(p) ? 'staggered' : null;
  }

  function lower(p, again = G.again) {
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
    if (!isMelee(p.arsenal.cur) && !selectWeapon(p.arsenal, GUARD.weapon)) return 'weapon';
    spend(p, S.raise);
    s.guardAt = now();
    tell(p, { t: 'guard', a: idOf(p), on: 1 });
    pace(p);
    return null;
  }

  function swing(p, kind = 'light') {
    const K = GUARD.swings[kind], err = ready(p);
    if (err) return err;
    if (!isMelee(p.arsenal.cur)) return 'weapon';
    const s = of(p);
    if (s.swing || now() < s.nextSwing) return 'busy';
    lower(p);
    s.swing = { kind, at: now(), impact: now() + K.windup, free: now() + K.windup + K.recover, landed: false };
    s.nextSwing = now() + K.interval;
    stats.swings++;
    tell(p, { t: 'swing', a: idOf(p), k: kind, w: p.arsenal.cur, s: K.windup });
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
    const s = of(p);
    if (s.guardAt === null || now() < s.guardAt + G.raise - 1e-6 || offAngle(p.pos, p.yaw, from) > G.arc) return null;
    return now() - s.guardAt <= G.fresh ? 'fresh' : 'held';
  }

  /** Who a swing of p lands on now: the nearest enemy soldier in reach, in front and not behind a wall. */
  function victimOf(p, K) {
    let best = null, bd = Infinity;
    for (const q of match.players.values()) {
      if (!q.alive || q.role !== 'soldier' || q.team === p.team) continue;
      const d = Math.hypot(q.pos.x - p.pos.x, q.pos.y - p.pos.y, q.pos.z - p.pos.z);
      if (d > K.reach || d >= bd || offAngle(p.pos, p.yaw, q.pos) > K.arc) continue;
      if (!match.los(match.combat.eyeOf(p), [q.pos.x, q.pos.y + getRace(q.race).height * 0.6, q.pos.z])) continue;
      best = q; bd = d;
    }
    return best;
  }

  function land({ p, v, K, how }) {
    const a = idOf(p);
    if (!v) { stats.missed++; tell(p, { t: 'clash', a, v: null, r: 'miss', n: 0 }); return; }
    const id = idOf(v), hurt = (dmg) => match.damagePlayer(v, dmg / COMBAT.pvpDamage, p, p.arsenal.cur);   // damagePlayer applies pvpDamage and gear
    let r = 'hit', sec = 0, dmg = K.dmg;
    if (how && K.breaks) {
      r = 'break'; sec = GUARD.broken.stagger; stats.broken++;
      lower(v, GUARD.broken.again);
      stagger(v, sec);
    } else if (how) {
      dmg *= G.share;
      r = how === 'fresh' ? 'guard' : 'held';
      stats[how]++;
      if (how === 'fresh') {
        sec = GUARD.stagger;
        stagger(p, sec);
        const st = match.stamina?.of(v);
        if (st) st.v = Math.min(st.v + S.refund, 100);
      }
    } else {
      stats.hits++;
      const s = of(v), w = s.swing;
      if (w && GUARD.swings[w.kind].fragile && now() < w.impact) {   // a quick blow stops a slow one
        s.swing = null; stats.stopped++;
        tell(v, { t: 'clash', a: id, v: null, r: 'stop', n: 0 });
        pace(v);
      }
    }
    const n = hurt(dmg);
    tell(p, { t: 'clash', a, v: id, r, n: Math.round(n), s: sec });
    match.hook('onAttack', p, id, { r: 1, n }, { weapon: p.arsenal.cur, source: 'guard', dmg: [dmg, dmg], dmgMul: 1 });
  }

  const api = match.guard = { swing, raise, lower, of, guarding, stagger, staggered, frozen: false, stats, clear: (p) => { states.set(p, fresh()); match.refreshStats(p); } };

  return {
    id: 'guard',

    // After everyone has moved: blows that fall in the same tick are all judged before any is dealt, so neither side is favoured.
    afterMove(dt) {
      const due = [];
      for (const p of match.players.values()) {
        if (!p.alive || p.role !== 'soldier') continue;
        const s = of(p);
        if (s.guardAt !== null && !spend(p, S.drain * dt)) lower(p, GUARD.broken.again);   // out of breath
        if (s.swing && !isMelee(p.arsenal.cur)) s.swing = null;                              // put the blade away
        if (s.swing && !s.swing.landed && now() >= s.swing.impact - 1e-6) {
          s.swing.landed = true;
          const K = GUARD.swings[s.swing.kind], v = victimOf(p, K);
          due.push({ p, v, K, how: v && guarding(v, p.pos) });
        }
        if (s.swing?.landed && now() >= s.swing.free) s.swing = null;
        pace(p);
      }
      for (const d of due) land(d);
    },

    onSpawn(p) { states.set(p, fresh()); },
    onLeave(p) { states.delete(p); },
    onKill(v) { states.set(v, fresh()); },

    modifyPlayerDamage(dmg, v, attacker, weapon) {
      if (!attacker?.pos || !weapon || isMelee(weapon) || !guarding(v, attacker.pos)) return dmg;
      if (!spend(v, S.ranged)) lower(v, GUARD.broken.again);
      return dmg * G.ranged;
    },

    playerStats(s, p) {
      const maxHp = GUARD.hp * (GUARD.raceHp[p.race] ?? 1) - getRace(p.race).hp, mul = states.get(p)?.mul ?? 1;
      return combineStats(s, { maxHp, speed: mul });
    },

    actionCooldown: (sec, p, id) => GUARD.cooldowns[id] ?? sec,

    messages: {
      guard(p, msg) { if (msg.on) raise(p); else lower(p); },
      swing(p) { swing(p); },
    },

    welcome: () => ({ on: 1 }),
    snapshot(p) {
      if (!p.alive || p.role !== 'soldier') return undefined;
      const s = of(p);
      return [s.guardAt !== null ? 1 : 0, r2(Math.max(0, s.staggerUntil - now()))];
    },
  };
}
