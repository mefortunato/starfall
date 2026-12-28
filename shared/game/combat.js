// Attacks and targets (DESIGN §16.9, contract docs/contracts/combat.md): how a weapon's damage is worked out, the chosen target, and who fights
// whom. Everything that hurts a soldier, structure or entity with a weapon goes through resolveAttack, so people, bots, turrets
// and action specials follow the same rules. Numbers: combat-data.js.
//
// Soldiers aim for themselves (systems/aim.js for guns, systems/guard.js for blades): their attacks never roll to hit. Attack
// rating (AR) and defence (DEF) change the damage instead (rating()). Turrets do roll: AR against DEF, movement and cover.
//
// match.combat = createCombat(match):
//   idOf(obj), resolve(id)                   target ids ('p12', 's34', or an entity's own id)
//   setTarget(p, id), targetOf(p)            the chosen target (Tab): validated; sends `target` to p's client. Nothing attacks it by itself:
//                                            support actions, pet orders and the target frame use it
//   fight(p, id), engagedOf(p)               the enemy p attacked last, for FIGHT.window s (null: none). Attacks set it; pets, bots
//                                            and focus marks read it
//   foeOf(p)                                 the enemy p means: the chosen target if it is one, else engagedOf (pet orders)
//   disengage(p)                             forget it
//   inCombat(p)                              attacked or was hurt within FIGHT.window / FIGHT.hurtWindow s
//   closestHostile(p, skip?)                 the nearest hostile in weapon range and sight (FIGHT.priority) or null
//   canAttack(p, id, range)                  null | 'range' | 'los' | 'invalid'
//   rating(p, id, { arMul?, weapon? })       x damage from soldier p's AR against the target's DEF
//   hitChance(turret, id)                    0..1
//   resolveAttack(attacker, id, opts)        { r, n }: damage, hit/shot events, onAttack hook
//   eyeOf(a), aimPoint(t)                    where an attacker's eye is / where attacks aim on a resolved target
//   mend(p, id) → bool                       one Nano Mender beam tick on friendly id (false: nothing to mend or not a friend); no ammo, no timing
//   turretFire(s, id)                        a turret's attack (resolveAttack with the turret's numbers)
//   stillFor(p)                              seconds p has stood still
//   stunned(p)                               is p (a soldier or entity) stunned (p.stunUntil, set by systems/melee.js)?
//   stats                                    counters for tools/sim.mjs: { meleeHits, meleeSwings, blind } (blind: targets refused on an enemy the team does not see, B.3)
//   tick(dt)                                 upkeep of targets and fights (called by the match each tick)
// attacker is a soldier or a turret (structure).

import { getRace } from '../races.js';
import { mulberry32 } from '../terrain.js';
import { STRUCTURES, WEAPONS, PROJECTILES, MATCH } from './data.js';
import { COMBAT, FIGHT, WEAPON_COMBAT } from './combat-data.js';
import { AIM } from './aim-data.js';
import { hostileCandidates, pickClosest } from './closest.js';
import { isMelee } from './melee-data.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r2 = (v) => Math.round(v * 100) / 100;

export function createCombat(match) {
  const rnd = mulberry32((match.seed ^ 0xc0b47) >>> 0);
  const states = new WeakMap(); // player → { target (the chosen target), engaged, foughtAt, movedAt }
  const stateOf = (p) => { let s = states.get(p); if (!s) { s = { target: null, engaged: null, foughtAt: -1e9, movedAt: -1e9 }; states.set(p, s); } return s; };
  const stats = { meleeHits: 0, meleeSwings: 0, blind: 0 };
  const roll = ([lo, hi]) => lo + (hi - lo) * rnd();

  const isStructure = (o) => typeof o.type === 'string' && match.structures.get(o.id) === o;

  function idOf(o) {
    if (typeof o.id === 'string') return o.id;
    return (isStructure(o) ? 's' : 'p') + o.id;
  }

  function resolve(id) {
    if (typeof id !== 'string') return null;
    if (/^p\d+$/.test(id)) {
      const p = match.players.get(+id.slice(1));
      return p ? { kind: 'player', obj: p, team: p.team, pos: p.pos, alive: !!p.alive } : null;
    }
    if (/^s\d+$/.test(id)) {
      const s = match.structures.get(+id.slice(1));
      return s ? { kind: 'structure', obj: s, team: s.team, pos: { x: s.x, y: s.y, z: s.z }, alive: s.hp > 0 } : null;
    }
    const e = match.entities.get(id);
    return e ? { kind: 'entity', obj: e, team: e.team, pos: e.pos, alive: !!e.alive && e.targetable !== false } : null;
  }

  // ---------------------------------------------------------------- geometry

  const bodyHeight = (t) => (t.kind === 'player' ? getRace(t.obj.race).height : t.obj.height ?? 0);
  const radiusOf = (t) => (t.kind === 'player' ? getRace(t.obj.race).radius
    : t.kind === 'structure' ? STRUCTURES[t.obj.type].radius : t.obj.radius ?? 0.5);

  /** Where attacks aim on a target: the chest of a body, the middle of a structure's low part. */
  function aimPoint(t) {
    if (t.kind === 'structure') {
      const s = t.obj, top = Math.min(...STRUCTURES[s.type].solids.map((q) => q.h));
      return [s.x, s.y + Math.min(top * 0.5, COMBAT.structAimHeight), s.z];
    }
    const h = bodyHeight(t);
    return [t.pos.x, t.pos.y + h * (h ? COMBAT.aimHeight : 0), t.pos.z];
  }

  function eyeOf(a) {
    if (isStructure(a)) return [a.x, a.y + (STRUCTURES[a.type].turret?.muzzle ?? 2), a.z];
    return [a.pos.x, a.pos.y + getRace(a.race).height * 0.9, a.pos.z];
  }

  const ignoreOf = (t) => (t.kind === 'structure' ? t.obj.id : t.kind === 'entity' ? t.obj.id : null);
  const weaponRange = (p) => WEAPON_COMBAT[p.arsenal?.cur]?.range ?? 0;
  const cloaked = (t) => t.kind === 'player' && !!match.abilities?.isCloaked?.(t.obj);
  const flat = (p, t) => Math.hypot(t.pos.x - p.pos.x, t.pos.z - p.pos.z);

  function canAttack(p, id, range = weaponRange(p)) {
    const t = resolve(id);
    if (!t || !t.alive) return 'invalid';
    const from = eyeOf(p), aim = aimPoint(t);
    // A perched creature (the Broodmother in her hive) is as wide low down as at her chest: reach counts at the attacker's own height.
    const y = t.obj.def?.perch ? Math.max(t.pos.y, Math.min(from[1], aim[1])) : aim[1];
    if (Math.hypot(aim[0] - from[0], y - from[1], aim[2] - from[2]) - radiusOf(t) > range) return 'range';
    if (!match.los(from, aim, ignoreOf(t))) return 'los';
    return null;
  }

  // ---------------------------------------------------------------- the chosen target

  function notify(p, id, ok, reason) {
    p.client?.send(reason ? { t: 'target', id, ok, reason } : { t: 'target', id, ok });
  }

  /** Clear the chosen target. */
  function clear(p, tellIt, reason) {
    const s = stateOf(p);
    const had = s.target !== null;
    s.target = null;
    if (tellIt && had) notify(p, null, true, reason);
  }

  /** An enemy p's team does not see (B.3): choosing it by id (in select range) is refused like a missing target. */
  function blind(p, t) {
    if (!t || !match.vision || t.team === p.team || match.vision.canSee(p.team, t.obj)) return false;
    stats.blind++;
    return true;
  }

  function setTarget(p, id) {
    const s = stateOf(p);
    if (id === null || id === undefined) { clear(p, true); return null; }
    const fail = (reason) => { notify(p, s.target, false, reason); return reason; };
    if (!p.alive) return fail('dead');
    const t = resolve(id);
    if (!t) return fail('invalid');
    if (!t.alive) return fail('dead');
    const d = flat(p, t);
    if (d > COMBAT.selectRange) return fail('range');
    if (cloaked(t) && d > COMBAT.cloakReveal) return fail('cloaked');
    if (blind(p, t)) return fail('invalid');
    s.target = id;
    notify(p, id, true);
    return null;
  }

  const targetOf = (p) => states.get(p)?.target ?? null;

  // ---------------------------------------------------------------- who fights whom

  /** Soldier p attacked enemy id just now. */
  function fight(p, id) {
    const s = stateOf(p);
    s.engaged = id; s.foughtAt = match.time;
  }
  function disengage(p) { const s = states.get(p); if (s) s.engaged = null; }

  const engagedOf = (p) => states.get(p)?.engaged ?? null;
  /** The enemy p means: the one chosen with Tab, else the one p is fighting. */
  const foeOf = (p) => { const t = resolve(targetOf(p)); return t && t.team !== p.team ? targetOf(p) : engagedOf(p); };
  const inCombat = (p) => !!p?.alive && (engagedOf(p) !== null || match.time - (p.lastHurt ?? -1e9) <= FIGHT.hurtWindow);

  /** The nearest hostile in weapon range and line of sight (kinds by FIGHT.priority); skip: an id to pass over. */
  function closestHostile(p, skip = null) {
    const range = weaponRange(p);
    if (!p.alive || !range || p.arsenal.cur === 'mender') return null;
    const cands = hostileCandidates(match, p, range + FIGHT.prefilterSlack);
    const ok = (c) => { const t = resolve(c.id); return !!t && !(cloaked(t) && c.d > COMBAT.cloakReveal) && canAttack(p, c.id, range) === null; };
    return pickClosest(cands, ok, { skip });
  }

  // ---------------------------------------------------------------- standing still and stun

  const stunned = (o) => (o?.stunUntil ?? 0) > match.time;

  /** Remember when each soldier last moved (stillFor). */
  function trackMoves() {
    for (const p of match.players.values()) {
      if (!p.alive || !p.arsenal) continue;
      if (speedOf({ kind: 'player', obj: p }) > COMBAT.movingSpeed) stateOf(p).movedAt = match.time;
    }
  }

  /** Seconds p has stood still (above COMBAT.movingSpeed counts as moving); used by race x profession synergies. */
  const stillFor = (p) => Math.max(0, match.time - stateOf(p).movedAt);

  // ---------------------------------------------------------------- rolls

  function speedOf(t) {
    if (t.kind === 'player') {
      const p = t.obj;
      if (!p.bot && match.time - (p.lastUpdate ?? 0) > COMBAT.moveStale) return 0;
      return Math.hypot(p.vel.x, p.vel.z);
    }
    return t.obj.vel ? Math.hypot(t.obj.vel.x, t.obj.vel.z) : 0;
  }

  function coverOf(t, from) {
    const h = bodyHeight(t);
    if (!h) return 0;
    for (const f of COMBAT.coverHeights) {
      if (!match.los(from, [t.pos.x, t.pos.y + h * f, t.pos.z], ignoreOf(t))) return COMBAT.coverDef;
    }
    return 0;
  }

  function defOf(t, from) {
    if (t.kind === 'structure') return 0;
    if (t.kind === 'entity') return (t.obj.defense ?? t.obj.def?.defense ?? 0) + coverOf(t, from);
    const p = t.obj;
    const move = clamp((speedOf(t) - COMBAT.moveDefFrom) * COMBAT.moveDefPer, 0, COMBAT.moveDefMax);
    return match.statsOf(p).def + (COMBAT.raceDef[p.race] ?? 0) + move + coverOf(t, from);
  }

  /** The chance that turret a hits: its AR against the victim's DEF, movement and cover. */
  function hitChance(a, targetId, { arMul = 1 } = {}) {
    const t = resolve(targetId);
    if (!t) return 0;
    if (t.kind === 'structure') return 1;
    return clamp(COMBAT.base + (COMBAT.turret.ar * arMul - defOf(t, eyeOf(a))) * COMBAT.k, COMBAT.minHit, COMBAT.maxHit);
  }

  /**
   * x damage of soldier a's attack: attack rating above 1 (gear, perks, effects, the attack's own arMul) adds, the target's
   * DEF takes away. Buildings, and an attack at nobody in particular: no DEF.
   */
  function rating(a, targetId, { arMul = 1, weapon = null } = {}) {
    const t = resolve(targetId), R = COMBAT.rating, st = match.statsOf(a), w = weapon ?? a.arsenal?.cur;
    const tight = WEAPONS[w]?.mag && !AIM.scatterWeapons.includes(w) ? (1 / st.spread - 1) * R.spread : 0;   // (a scattergun's pellets really fly closer: systems/aim.js)
    const def = t?.kind === 'player' ? match.statsOf(t.obj).def : t?.kind === 'entity' ? t.obj.defense ?? t.obj.def?.defense ?? 0 : 0;
    return clamp(1 + (st.ar * arMul - 1) * R.ar + tight - def * R.def, R.min, R.max);
  }

  // ---------------------------------------------------------------- resolving an attack

  function resolveAttack(a, targetId, opts = {}) {
    const t = resolve(targetId);
    const miss = { r: 0, n: 0 };
    if (!t || !t.alive || t.obj === a || t.team === a.team) return miss;
    const turret = isStructure(a);
    const weapon = opts.weapon ?? (turret ? a.type : a.arsenal?.cur);
    let info = {
      weapon, source: opts.source ?? 'weapon', dmg: opts.dmg ?? WEAPON_COMBAT[weapon]?.dmg ?? [1, 1],
      dmgMul: opts.dmgMul ?? 1, arMul: opts.arMul ?? 1, critAdd: opts.critAdd ?? 0,
    };
    info = match.reduce('modifyAttack', info, a, targetId);

    // A turret rolls to hit; a soldier aimed for themselves.
    let r = 0, dmg = 0;
    const hit = !turret || t.kind === 'structure' || rnd() < hitChance(a, targetId, { arMul: info.arMul });
    if (!turret) fight(a, targetId);
    if (hit) {
      const st = turret ? null : match.statsOf(a);
      if (!turret) info = { ...info, dmgMul: info.dmgMul * rating(a, targetId, { arMul: info.arMul, weapon }) };
      const critChance = clamp(COMBAT.critBase + (st?.crit ?? 0) + info.critAdd, 0, 1);
      r = rnd() < critChance ? 2 : 1;
      dmg = roll(info.dmg) * info.dmgMul * (r === 2 ? COMBAT.critMul * (st?.critMul ?? 1) : 1);
    }

    // The effect.
    const player = turret ? null : a;
    let n = 0;
    const proj = turret ? STRUCTURES[a.type].turret.projectile : WEAPONS[weapon]?.projectile;
    if (proj) {
      launch(a, t, proj, hit, dmg || roll(info.dmg));
      n = dmg;
    } else if (hit) {
      if (t.kind === 'player') n = match.damagePlayer(t.obj, dmg, player, turret ? null : weapon, turret ? a : null);
      else if (t.kind === 'structure') n = match.damageStructure(t.obj, dmg * (WEAPONS[weapon]?.structMul ?? 1), player);
      else n = match.damageEntity(t.obj, t.obj.structure ? dmg * (WEAPONS[weapon]?.structMul ?? 1) : dmg, player, turret ? a : weapon) ?? 0;
    }
    n = Math.round(n);
    if (!turret && isMelee(weapon)) { stats.meleeSwings++; if (r > 0) stats.meleeHits++; }
    if (!opts.quiet) announce(a, targetId, t, { r, n, w: weapon, head: !!opts.head, end: opts.end });
    const result = { r, n };
    match.hook('onAttack', a, targetId, result, info);
    return result;
  }

  /** `hit` to the attacker and a soldier victim, `shot` to everyone near the attacker. */
  function announce(a, targetId, t, { r, n, w, heal = false, head = false, end = null }) {
    const aid = idOf(a);
    const hit = { t: 'hit', a: aid, v: targetId, r, n, w };
    if (heal) hit.heal = 1;
    if (head) hit.head = 1; // the ray hit the head
    if (!isStructure(a)) a.client?.send(hit);
    if (t.kind === 'player' && t.obj !== a) t.obj.client?.send(hit);
    const o = isStructure(a) ? { x: a.x, z: a.z } : a.pos;
    const shot = { t: 'shot', a: aid, v: targetId, w, r };
    if (end) shot.e = end.map(r2); // where the ray ended, for the tracer
    const range2 = COMBAT.visualRange ** 2;
    match.broadcast(shot, (q) => q !== a && (!q.pos || (q.pos.x - o.x) ** 2 + (q.pos.z - o.z) ** 2 <= range2));
  }

  /** A projectile weapon's attack: it flies to the target (hit) or lands near it (miss) and blasts there. */
  function launch(a, t, kind, hit, dmg) {
    const def = PROJECTILES[kind], from = eyeOf(a), aim = aimPoint(t);
    const dest = [...aim];
    if (!hit) {
      const ang = rnd() * Math.PI * 2, rr = (COMBAT.missRing[0] + rnd() * (COMBAT.missRing[1] - COMBAT.missRing[0])) * def.splash;
      dest[0] += Math.cos(ang) * rr; dest[2] += Math.sin(ang) * rr;
      dest[1] = Math.max(dest[1] - 0.5, match.terrain.heightAt(dest[0], dest[2]) + 0.3);
    }
    let dx = dest[0] - from[0], dy = dest[1] - from[1], dz = dest[2] - from[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const off = isStructure(a) ? 2.5 : 0.8;
    const start = [from[0] + dx / len * off, from[1] + dy / len * off, from[2] + dz / len * off];
    dx = dest[0] - start[0]; dy = dest[1] - start[1]; dz = dest[2] - start[2];
    const T = Math.max(COMBAT.minFlight, Math.hypot(dx, dy, dz) / def.speed);
    // Initial velocity of the arc that reaches dest after T seconds (arsenal.stepProjectile integrates in steps).
    const vel = [dx / T, dy / T + 0.5 * def.gravity * (T + COMBAT.flightStep), dz / T];
    const turret = isStructure(a);
    const pr = match.launch(kind, start, vel, a.team, turret ? null : a.id, turret ? a.id : null);
    pr.fuse = T + 0.03;
    pr.def = { ...def, dmg };
    return pr;
  }

  function turretFire(s, targetId) {
    const tur = STRUCTURES[s.type].turret;
    const base = tur.dmg ?? PROJECTILES[tur.projectile].dmg, v = COMBAT.turret.dmgVar;
    return resolveAttack(s, targetId, { weapon: s.type, dmg: [base * (1 - v), base * (1 + v)], source: 'turret' });
  }

  // ---------------------------------------------------------------- Nano Mender

  /** Does target t need the mender (a hurt soldier, a hurt or unfinished structure)? */
  function needsMending(t) {
    if (t.kind === 'player') return t.obj.hp < t.obj.maxHp;
    if (t.kind === 'structure') return t.obj.progress < 1 || t.obj.hp < t.obj.maxHp;
    return false;
  }

  function mend(p, targetId, t) {
    if (match.services?.isOpen(p)) return false;
    const w = WEAPON_COMBAT.mender, boost = p.race === 'lumen' ? 1.5 : 1;
    let amount = 0;
    if (t.kind === 'player') {
      const q = t.obj, before = q.hp;
      q.hp = Math.min(q.maxHp, q.hp + roll(w.heal) * boost * match.statsOf(p).heal);
      amount = q.hp - before;
      match.hook('onHeal', p, q, amount);
      p.credits = Math.min(MATCH.maxCredits, p.credits + COMBAT.menderCredits.heal);
    } else {
      const s = t.obj;
      amount = roll(w.repair) * boost;
      if (s.progress < 1 && match.construction?.assist?.(s, p)) {
        // N6d: on a construction site the mender's beam makes its holder a builder for a moment (builder rules, diminishing returns).
      } else if (s.progress < 1) {
        // Speeds construction: the mender's repair rate counts as building work.
        const add = amount / s.maxHp;
        s.progress = Math.min(1, s.progress + add);
        s.hp = Math.min(s.maxHp, s.hp + s.maxHp * 0.9 * add);
        if (s.progress >= 1) match.completeStructure(s);
      } else s.hp = Math.min(s.maxHp, s.hp + amount);
      match.dirty.add(s.id);
      p.credits = Math.min(MATCH.maxCredits, p.credits + COMBAT.menderCredits.repair);
    }
    const from = eyeOf(p), to = aimPoint(t);
    match.broadcast({ t: 'mend', id: p.id, v: targetId, o: from.map(r2), e: to.map(r2) }, (q) => q.id !== p.id);
    const result = { r: 1, n: Math.round(amount) };
    announce(p, targetId, t, { ...result, w: 'mender', heal: true });
    match.hook('onAttack', p, targetId, result, { weapon: 'mender', source: 'aim', heal: true });
  }

  /** One mender tick on friendly id without timing or ammo (systems/aim.js has those). False when there is nothing to mend. */
  function mendById(p, id) {
    const t = resolve(id);
    if (!t || !t.alive || t.team !== p.team || t.kind === 'entity' || t.obj === p || !needsMending(t)) return false;
    mend(p, id, t);
    return true;
  }

  // ---------------------------------------------------------------- upkeep

  function tick() {
    trackMoves();
    for (const p of match.players.values()) {
      const s = states.get(p);
      if (!s || (s.target === null && s.engaged === null)) continue;
      if (!p.alive) { clear(p, true); disengage(p); continue; }
      if (s.engaged !== null && (match.time - s.foughtAt > FIGHT.window || !resolve(s.engaged)?.alive)) s.engaged = null;
      if (s.target === null) continue;
      const t = resolve(s.target);
      if (!t || !t.alive) { clear(p, true, 'dead'); continue; }
      const d = flat(p, t);
      if (d > COMBAT.selectRange * COMBAT.selectSlack) clear(p, true, 'range');
      else if (t.team !== p.team && cloaked(t) && d > COMBAT.cloakReveal) clear(p, true, 'cloaked');
    }
  }

  return {
    idOf, resolve, setTarget, targetOf, fight, disengage, engagedOf, foeOf, inCombat,
    eyeOf, aimPoint, mend: mendById, closestHostile, canAttack, rating, hitChance, resolveAttack, turretFire, tick, clear, stillFor, stunned, stats,
  };
}
