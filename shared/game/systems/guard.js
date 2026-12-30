// Guard and committed swings (DESIGN §17.19 A). Every unit's own weapon fights this way (units-data.js: the numbers per unit;
// guard-data.js: what they share). `settings.guard: false` turns it off: match.guard does not exist and a swing lands at once.
//
// A melee swing is a commitment: a visible windup, then it lands on whoever is in reach and in front at that moment, with no
// hit roll. A guard covers the front: raised in time it stops the blow and staggers the attacker, held too long it only softens
// it, and a guard break beats it. Creatures and structures are hit the same way; a guard also softens a creature's bite.
// Swings are started by aim.js (a `shot` with a unit's weapon) and melee.js (Lunge, Stagger).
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
// Lag (online play): a person's client reports `lag { rtt, view }` (round trip, and how far in the past it draws others; capped by
// GUARD.lag). Their swing then lands on people and creatures where their screen showed them when the blade came down (position
// history: aim.js), from where they stood then; a guard press counts from when it was made, and a blow at someone who could still
// guard it in time on their screen is held until their answer can have arrived. Bots report nothing: no rewind, no wait.
//
// Messages in: lag { rtt, view } (s), guard { on }, swing {} (a light one; Lunge and Stagger go out as actions). Out, to everyone near: swing { a, k, w, s } (s = windup), guard { a, on },
// clash { a, v, r, n, s } (r: hit | guard | held | break | miss | stop; n = damage, s = seconds of stagger it caused).
// snap.sys.guard = [guard up, stagger seconds left].

import { getRace } from '../../races.js';
import { COMBAT, WEAPON_COMBAT } from '../combat-data.js';
import { STRUCTURES } from '../data.js';
import { combineStats } from '../stats.js';
import { selectWeapon, drawLeft } from '../arsenal.js';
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
  const fresh = () => ({ swing: null, guardAt: null, staggerUntil: 0, nextSwing: 0, nextGuard: 0, riposteUntil: 0, freeAt: 0, was: null, mul: 1 });
  const of = (p) => { let s = states.get(p); if (!s) states.set(p, s = fresh()); return s; };
  const lags = new WeakMap(), NO_LAG = { rtt: 0, view: 0 };   // outlives spawns and deaths, unlike the states
  const lagOf = (p) => lags.get(p) ?? NO_LAG;
  let pending = [];      // blows that have come down and wait to be judged: { p, id, sw, until }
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
    s.was = { from: s.guardAt, until: now() - lagOf(p).rtt };      // for a blow that came down before this and is judged after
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
    if (!armed(p) && (!tierOfItems(p.arsenal.items) || !selectWeapon(p.arsenal, unit(p).weapon, now()))) return 'weapon';   // the client draws it too
    if (match.extras?.stowing(p)) return 'again';
    if (drawLeft(p.arsenal, now()) > 1e-6) return 'drawing';                            // (the client asks again while the button is down)
    spend(p, S.raise);
    const back = lagOf(p).rtt;       // pressed that long ago, on their screen: but not while they still could not have
    s.guardAt = Math.min(now(), Math.max(now() - back, s.nextGuard - back, s.staggerUntil, s.freeAt, p.arsenal.drawUntil ?? 0));   // nor before the blade was out
    s.was = null;
    tell(p, { t: 'guard', a: idOf(p), on: 1 });
    pace(p);
    return null;
  }

  /** A swing of p's unit, or (extras.js) any other committed move: K has its windup, interval and recover, `land(p)` is what it does. */
  function swing(p, kind = 'light', own = null, land = null) {
    const U = unit(p), K = own ?? U.swings[kind], err = ready(p);
    if (err) return err;
    if (!armed(p) && !(own && tierOfItems(p.arsenal.items) && selectWeapon(p.arsenal, U.weapon, now()))) return 'weapon';
    const s = of(p);
    if (s.swing || now() < s.nextSwing - 1e-6) return 'busy';
    lower(p);
    const sure = !own && U.guard.riposte && s.riposteUntil > now() ? U.guard.riposte.mul : 1, slow = own ? 1 : match.reduce('swingTime', 1, p);
    const draw = drawLeft(p.arsenal, now()), windup = draw + K.windup * slow;              // a blade still coming out: the windup waits for it
    if (!own) s.riposteUntil = 0;
    s.swing = { kind, w: p.arsenal.cur, K, mul: sure, at: now(), impact: now() + windup, free: now() + windup + K.recover * slow, landed: false, land };
    s.freeAt = s.swing.free;
    s.nextSwing = now() + draw + K.interval * slow;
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

  /** Would p's guard stop a blow from `from` that came down at time `at`? (A guard let go since still counts for a blow before that.) */
  function guarding(p, from, at = now()) {
    const s = of(p), G = unit(p).guard, up = s.guardAt ?? (s.was && at < s.was.until ? s.was.from : null);
    if (up === null || at < up + G.raise - 1e-6 || offAngle(p.pos, p.yaw, from) > G.arc) return null;
    return at - up <= G.fresh ? 'fresh' : 'held';
  }

  /** The blade has come down: who is under it, as the swinger saw it. Each blow then waits for whoever might still answer it. */
  function launch(p, sw) {
    const L = lagOf(p), look = () => victims(p, sw.K);
    const hit = (L.rtt || L.view) && match.aim ? match.aim.rewound(sw.impact - L.view, p, look) : look();
    for (const id of hit.length ? hit : [null]) {
      const v = id?.[0] === 'p' ? match.players.get(+id.slice(1)) : null;
      const wait = v && !of(v).swing && !staggered(v) ? lagOf(v).rtt : 0;
      pending.push({ p, id, sw, until: sw.impact + wait });
    }
  }

  /** Judges every blow that is ready (its victim's guard is in, or can no longer be on its way), then deals them all. */
  function resolve() {
    const due = [], waiting = [];
    for (const d of pending) {
      const v = d.id?.[0] === 'p' ? match.players.get(+d.id.slice(1)) : null;
      if (d.id?.[0] === 'p' && !v?.alive) continue;
      const how = v ? guarding(v, d.p.pos, d.sw.impact) : null;
      if (!how && now() < d.until - 1e-6) waiting.push(d);
      else due.push({ ...d, how });
    }
    pending = waiting;                 // (before dealing: a kill may launch the dead one's own blow, see onKill)
    for (const d of due) land(d);
  }

  const drop = (p) => { const id = idOf(p); pending = pending.filter((d) => d.p !== p && d.id !== id); };

  /**
   * What a swing of p lands on now, nearest first: enemy soldiers and creatures in reach, in front and not behind a wall; a
   * structure only when nobody living is there.
   */
  function victims(p, K) {
    const out = [], c = match.combat, eye = c.eyeOf(p);
    const add = (id, at, d, reach, h, ignore = null, after = 0) => {
      if (d > reach || offAngle(p.pos, p.yaw, at) > K.arc) return;
      if (match.los(eye, [at.x, at.y + h * 0.6, at.z], ignore)) out.push({ id, d: d + after });     // `last` things (a banner) only when nobody else is there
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
    if (out.length) return out.slice(0, n).map((o) => o.id);
    let best = null, bd = Infinity;
    for (const s of match.structures.values()) {
      if (s.team === p.team || s.hp <= 0) continue;
      const R = STRUCTURES[s.type].radius, d = Math.hypot(s.x - p.pos.x, s.z - p.pos.z), id = `s${s.id}`;
      if (d - R > K.reach + 1 || d >= bd || offAngle(p.pos, p.yaw, s) > GUARD.cone + Math.asin(Math.min(1, R / (d || 1)))) continue;
      if (c.canAttack(p, id, K.reach) !== null) continue;
      best = id; bd = d;
    }
    return best ? [best] : [];
  }

  /** The blow itself, through combat.js: perks, gear and professions count, nothing rolls to hit and only gear brings crits. */
  const strike = (p, id, sw, dmg) => match.combat.resolveAttack(p, id, { weapon: sw.w, source: 'guard', dmg, critAdd: -COMBAT.critBase, quiet: true }).n;

  /** A blow in the windup of a fragile move stops it. */
  function interrupt(v, at = now()) {
    const s = of(v), w = s.swing;
    if (!w?.K.fragile || at >= w.impact || at < w.at) return;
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
      interrupt(v, sw.impact);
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

  const api = match.guard = { swing, interrupt, raise, lower, of, unit, guarding, bite, stagger, staggered, frozen: false, stats, clear: (p) => { drop(p); states.set(p, fresh()); match.refreshStats(p); } };

  return {
    id: 'guard',
    observe: true, // spectators see it (index.js)

    // After everyone has moved: blows that fall in the same tick are all judged before any is dealt, so neither side is favoured.
    afterMove(dt) {
      const own = [];
      for (const p of match.players.values()) {
        if (!p.alive || p.role !== 'soldier') continue;
        const s = of(p);
        if (s.guardAt !== null && !spend(p, S.drain * dt)) lower(p, GUARD.broken.again);   // out of breath
        if (s.swing && p.arsenal.cur !== s.swing.w) s.swing = null;                         // put the blade away
        if (s.guardAt !== null && !armed(p)) lower(p);
        // (a swinger with lag: their own steps of the windup are still on the way, so the blow is looked at once they are in)
        if (s.swing && !s.swing.landed && now() >= s.swing.impact + (s.swing.land ? 0 : lagOf(p).rtt) - 1e-6) {
          s.swing.landed = true;
          if (s.swing.land) { own.push([p, s.swing.land]); continue; }
          launch(p, s.swing);
        }
        if (s.swing?.landed && now() >= s.swing.free) s.swing = null;
        if (s.asked && !s.swing && now() >= s.nextSwing - 1e-6) { s.asked = false; swing(p); }
        pace(p);
      }
      resolve();
      for (const [p, fn] of own) if (p.alive && !staggered(p)) fn(p);
    },

    onSpawn(p) { drop(p); states.set(p, fresh()); },
    onLeave(p) { drop(p); states.delete(p); },
    onKill(v) {
      const w = states.get(v)?.swing;
      if (w && !w.landed && !w.land && now() >= w.impact - 1e-6) launch(v, w);     // it had come down before they fell: it still counts
      states.set(v, fresh());
    },

    modifyPlayerDamage(dmg, v, attacker, weapon) {
      if (!attacker?.pos || !weapon || isMelee(weapon) || GUARD.unguardable.includes(weapon) || !guarding(v, attacker.pos)) return dmg;
      if (!spend(v, S.ranged)) lower(v, GUARD.broken.again);
      return dmg * GUARD.ranged;
    },

    playerStats(s, p) {
      const mul = states.get(p)?.mul ?? 1;
      return mul === 1 ? s : combineStats(s, { speed: mul });
    },


    actionCooldown: (sec, p, id) => (BASE[id] && p?.arsenal && armed(p) ? sec * unit(p).cooldowns[id] / BASE[id] : sec),

    messages: {
      lag(p, msg) {
        const cap = (x, max) => (Number.isFinite(x) ? Math.min(Math.max(x, 0), max) : 0), rtt = cap(msg.rtt, GUARD.lag.rtt);
        lags.set(p, { rtt: rtt < GUARD.lag.floor ? 0 : rtt, view: cap(msg.view, GUARD.lag.view) });
      },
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
