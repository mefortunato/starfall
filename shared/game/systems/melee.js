// Melee (docs/DESIGN.md §17.2, work package N.2a): the actions only a melee weapon has, and stun.
//   - melee.dash (Lunge, a gap closer): jump next to an enemy up to 18 m away and strike it at once.
//   - melee.stagger (Stagger, a stun): a heavy blow; on a hit the target cannot move or attack for a moment.
// Both are C.2 actions (requires.melee) usable by any soldier holding a melee weapon (WEAPONS[id].melee: Arc Blade, Breaker); they need
// no ammo and ignore the ranged settle rule (melee never settles). Numbers and records: melee-data.js.
// Stun is a timestamp on the stunned thing (`stunUntil`): combat.js and actions.js stop a stunned soldier from attacking, the
// stat `speed` x MELEE.stagger.speed slows it (bots and the client's prediction read stats), systems/aliens.js freezes a stunned
// alien. Aliens flagged `stunImmune` (the Hive Tyrant) shrug it off; so do pets and walls. A fresh stun cannot be applied for
// MELEE.stagger.immune seconds after one ended.
// Wire: `dash { a, f: [x, y, z], to: [x, y, z] }` to soldiers near the lunge (for the streak); the rest rides on act / hit / shot.
//
// API: match.melee = { stun(obj, seconds, by) → bool, stunned(obj), stats: { dashes, staggers, stuns }, dash(p, ctx) }.

import { LANES } from '../lanes-data.js';
import { getRace } from '../../races.js';
import { combineStats } from '../stats.js';
import { WEAPON_COMBAT, COMBAT } from '../combat-data.js';
import { STRUCTURES } from '../data.js';
import { MELEE, ACTION_LIST } from '../melee-data.js';
import { tierOfWeapon } from '../units-data.js';

const r2 = (v) => Math.round(v * 100) / 100;

export default function melee(match) {
  const stats = { dashes: 0, staggers: 0, stuns: 0, breaches: 0 };
  const stunnedPlayers = new Set();
  const combat = () => match.combat;
  const radiusOf = (t) => (t.kind === 'player' ? getRace(t.obj.race).radius : t.kind === 'structure' ? STRUCTURES[t.obj.type].radius : t.obj.radius ?? 0.5);

  // ---------------------------------------------------------------- stun

  const stunned = (o) => (o?.stunUntil ?? 0) > match.time;

  /** Stun a soldier or an alien for `seconds`. False when it cannot be stunned (immune, a wall, already immune after a stun). */
  function stun(o, seconds, by = null) {
    if (!o || !(seconds > 0)) return false;
    const isPlayer = o.role === 'soldier' && !!o.arsenal;
    if (!isPlayer && !(o.ai && o.alive)) return false;       // pets, walls, decoys: not stunnable
    if (o.def?.stunImmune || (isPlayer && !o.alive)) return false;
    if ((o.stunImmuneUntil ?? 0) > match.time) return false;
    o.stunUntil = match.time + seconds;
    o.stunImmuneUntil = o.stunUntil + MELEE.stagger.immune;
    stats.stuns++;
    if (isPlayer) {
      stunnedPlayers.add(o);
      match.actions?.cancel(o, 'stunned');
      match.refreshStats(o);
      o.client?.send({ t: 'note', m: 'You are stunned!' });
    }
    return true;
  }

  function clear(p) {
    if (!p) return;
    p.stunUntil = 0; p.stunImmuneUntil = 0;
    if (stunnedPlayers.delete(p) && p.alive) match.refreshStats(p);
  }

  // ---------------------------------------------------------------- the actions

  /** A free landing spot on the line to the target, `travel` m from p (shortened until clear); null when nowhere works. */
  function landing(p, ux, uz, travel) {
    const D = MELEE.dash, h = getRace(p.race).height, py = p.pos.y;
    for (let dist = travel; dist >= 0; dist -= D.step) {
      const x = p.pos.x + ux * dist, z = p.pos.z + uz * dist;
      const ground = match.terrain.heightAt(x, z);
      const y = Math.max(ground, match.colliders.groundAt(x, z, py, ground));
      if (Math.hypot(x, z) > match.map.radius - 40) continue;
      if (!match.terrain.walkable(x, z, -LANES.block)) continue; // lane maps: never onto the cliffs
      if ([0.3, 0.5, 0.95].some((f) => match.colliders.pointBlocked(x, y + h * f, z))) continue;
      // Never through a wall: the straight path at body height must miss every solid.
      const a0 = [p.pos.x, py + h * 0.5, p.pos.z], a1 = [x, y + h * 0.5, z];
      const len = Math.hypot(a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]);
      if (len > 1e-3 && match.colliders.raycast(a0[0], a0[1], a0[2], (a1[0] - a0[0]) / len, (a1[1] - a0[1]) / len, (a1[2] - a0[2]) / len, len)) continue;
      return { x, y, z };
    }
    return null;
  }

  function dash(p, ctx) {
    const t = ctx.t, D = MELEE.dash, weapon = p.arsenal.cur;
    if (!t) return 'no_target';
    if (match.extras?.rooted(p)) return 'stunned';
    const committed = match.guard && tierOfWeapon(weapon) > 0;
    if (committed && match.guard.staggered(p)) return 'stunned';
    const dx = t.pos.x - p.pos.x, dz = t.pos.z - p.pos.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
    const reach = WEAPON_COMBAT[weapon].range;
    const travel = d - radiusOf(t) - D.stopShort;
    if (travel > 0) {
      const spot = landing(p, ux, uz, travel);
      if (!spot || Math.hypot(t.pos.x - spot.x, t.pos.z - spot.z) - radiusOf(t) > reach) return 'no_room';
      const from = { ...p.pos };
      p.pos.x = spot.x; p.pos.y = spot.y; p.pos.z = spot.z;
      p.vel.x = 0; p.vel.z = 0;
      p.client?.send({ t: 'correct', p: [spot.x, spot.y, spot.z] });
      match.broadcast({ t: 'dash', a: combat().idOf(p), f: [from.x, from.y, from.z].map(r2), to: [spot.x, spot.y, spot.z].map(r2) },
        (q) => !q.pos || (q.pos.x - spot.x) ** 2 + (q.pos.z - spot.z) ** 2 <= COMBAT.visualRange ** 2);
    }
    stats.dashes++;
    if (committed) { match.guard.swing(p, 'lunge'); return null; }   // committed swings (guard.js): the blow has a windup like any other
    combat().resolveAttack(p, ctx.target, { weapon, source: ctx.id, dmgMul: D.dmgMul, arMul: D.arMul });
    return null;
  }

  function stagger(p, ctx) {
    const S = MELEE.stagger, weapon = p.arsenal.cur;
    if (!ctx.t) return 'no_target';
    if (match.guard && tierOfWeapon(weapon)) { const err = match.guard.swing(p, 'heavy'); if (!err) stats.staggers++; return err ? 'stunned' : null; }   // the guard break (guard.js)
    const res = combat().resolveAttack(p, ctx.target, { weapon, source: ctx.id, dmgMul: S.dmgMul, arMul: S.arMul });
    stats.staggers++;
    if (res.r > 0 && ctx.t.kind !== 'structure') {
      const sec = (S.stun[weapon] ?? S.stun.arcblade) * (ctx.t.kind === 'entity' ? S.entityMul : 1);
      stun(ctx.t.obj, sec, p);
    }
    return null;
  }

  /** Breaching Blow (Breach Ram): one charged strike at an enemy structure. */
  function breach(p, ctx) {
    if (!ctx.t || ctx.t.kind !== 'structure') return 'no_target';
    combat().resolveAttack(p, ctx.target, { weapon: p.arsenal.cur, source: ctx.id, dmgMul: MELEE.breach.dmgMul });
    stats.breaches++;
    return null;
  }

  const handlers = { 'melee.dash': dash, 'melee.stagger': stagger, 'melee.breach': breach };
  let registered = false;
  function register() {
    if (registered || !match.actions?.register) return;
    registered = true;
    for (const rec of ACTION_LIST) match.actions.register(rec, (p, ctx) => handlers[rec.id](p, ctx));
  }

  match.melee = { stun, stunned, stats, dash, handlers };
  register();

  return {
    id: 'melee',

    tick() {
      register();
      for (const p of stunnedPlayers) {
        if (!p.alive || !stunned(p)) { stunnedPlayers.delete(p); if (p.alive) match.refreshStats(p); }
      }
    },

    onSpawn(p) { register(); clear(p); },
    onKill(victim) { clear(victim); },

    playerStats(s, p) {
      return p && stunned(p) ? combineStats(s, { speed: MELEE.stagger.speed }) : s;
    },
  };
}
