// Tab-target combat (DESIGN §16, contract docs/contracts/combat.md): server-owned targets, the auto-attack
// loop and the hit/crit rolls. Everything that hurts a soldier, structure or entity with a weapon goes through
// resolveAttack, so people, bots, turrets and (in C.2) action specials roll the same way. Numbers: combat-data.js.
//
// Two target slots per soldier (DESIGN §16.8): the AIM (what Tab, clicks and the target frame select; actions use it,
// never attacked automatically) and the ENGAGED or fighting target (the only thing the auto-attack hits; "in combat").
//
// match.combat = createCombat(match):
//   idOf(obj), resolve(id)                   target ids ('p12', 's34', or an entity's own id)
//   setTarget(p, id), targetOf(p)            the aim: validated; sends `target` to p's client
//   engage(p, id) → null | reason            the fighting target: alive, not you, hostile (or a friend while the Mender is
//   disengage(p, reason?), engagedOf(p)      in hand), in select range, not cloaked; p.engaged mirrors it (read-only)
//   intent(p, msg)                           the `combat` message { on?, id?, chain? } (people; bots call engage directly)
//   inCombat(p)                              engaged, or hurt within ENGAGE.hurtWindow s (N.9 Recall Beacon, the face assist)
//   setOptions(p, { chain? }), optionsOf(p)  chain combat: a lost fighting target is replaced by the nearest hostile
//   setAttack(p, on), attacking(p)           compatibility: on = engage the aim, off = disengage; attacking = engaged
//   closestHostile(p, skip?)                 the nearest hostile in weapon range and sight (AUTO_ATTACK.priority) or null
//   canAttack(p, id, range)                  null | 'range' | 'los' | 'invalid'
//   hitChance(attacker, id, opts)            0..1
//   resolveAttack(attacker, id, opts)        { r, n }: damage, hit/shot events, onAttack hook
//   eyeOf(a), aimPoint(t)                    where an attacker's eye is / where attacks aim on a resolved target (aim mode, A.1)
//   mend(p, id) → bool                       one Nano Mender beam tick on friendly id (false: nothing to mend or not a friend); no ammo, no timing
//   turretFire(s, id)                        a turret's attack (resolveAttack with the turret's numbers)
//   settleLeft(p, weapon?)                   seconds until p's ranged weapon may attack (0: may; ranged settle, DESIGN §17.2)
//   settling(p)                              the settle wait if p's auto-attack was held back by moving this tick, else 0 (snap.me[5] = 2: engaged but waiting)
//   stunned(p)                               is p (a soldier or entity) stunned (p.stunUntil, set by systems/melee.js)?
//   attackersOf(p)                           enemy soldiers engaged with soldier p (outnumbered DEF, B.3)
//   stats                                    counters for tools/sim.mjs: { settleBlocks, meleeHits, meleeSwings, engages, switches, chains, blind } (blind: aims and engages refused on an enemy the team does not see, B.3)
//   tick(dt)                                 aim and fighting-target upkeep, chain, auto-attacks (called by the match each tick)
// attacker is a soldier or a turret (structure); a player's aim and fighting target live here (p.engaged is only a mirror).

import { getRace } from '../races.js';
import { mulberry32 } from '../terrain.js';
import { STRUCTURES, WEAPONS, PROJECTILES, MATCH } from './data.js';
import { COMBAT, WEAPON_COMBAT } from './combat-data.js';
import { AUTO_ATTACK, AUTO_DEFAULTS, ENGAGE } from './auto-attack-data.js';
import { hostileCandidates, pickClosest } from './auto-attack.js';
import { canFire, consume, startReload, update as updateArsenal } from './arsenal.js';
import { isMelee, settleOf } from './melee-data.js';
import { tierOfWeapon } from './units-data.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r2 = (v) => Math.round(v * 100) / 100;

export function createCombat(match) {
  const rnd = mulberry32((match.seed ^ 0xc0b47) >>> 0);
  const states = new WeakMap(); // player → { target (aim), engaged, chain, movedAt, settleLeft, blockedAt }
  const stateOf = (p) => { let s = states.get(p); if (!s) { s = { target: null, engaged: null, ...AUTO_DEFAULTS, movedAt: -1e9, settleLeft: 0, blockedAt: -1 }; states.set(p, s); } return s; };
  const stats = { settleBlocks: 0, meleeHits: 0, meleeSwings: 0, engages: 0, switches: 0, chains: 0, blind: 0 };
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
    if (Math.hypot(aim[0] - from[0], aim[1] - from[1], aim[2] - from[2]) - radiusOf(t) > range) return 'range';
    if (!match.los(from, aim, ignoreOf(t))) return 'los';
    return null;
  }

  // ---------------------------------------------------------------- the aim

  function notify(p, id, ok, reason) {
    p.client?.send(reason ? { t: 'target', id, ok, reason } : { t: 'target', id, ok });
  }

  /** Clear the aim (the fighting target stays). */
  function clear(p, tellIt, reason) {
    const s = stateOf(p);
    const had = s.target !== null;
    s.target = null;
    if (tellIt && had) notify(p, null, true, reason);
  }

  /** An enemy p's team does not see (B.3): aiming at or engaging it by id (in select range) is refused like a missing target. */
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
    if (t.obj === p) return fail('self');
    const d = flat(p, t);
    if (d > COMBAT.selectRange) return fail('range');
    if (cloaked(t) && d > COMBAT.cloakReveal) return fail('cloaked');
    if (blind(p, t)) return fail('invalid');
    s.target = id;
    notify(p, id, true);
    return null;
  }

  const targetOf = (p) => states.get(p)?.target ?? null;

  // ---------------------------------------------------------------- the fighting target (DESIGN §16.8)

  const tell = (p, msg) => p.client?.send({ t: 'combat', ...msg });

  /** Why p cannot fight id (null: it can). Hostile, or a friendly soldier or structure while the Mender is in hand. */
  function engageError(p, id, maxD = COMBAT.selectRange) {
    if (!p.alive || p.role !== 'soldier') return 'dead';
    const t = resolve(id);
    if (!t) return 'invalid';
    if (!t.alive) return 'dead';
    if (t.obj === p) return 'self';
    if (t.kind === 'player' && t.obj.role !== 'soldier') return 'invalid';
    if (t.team === p.team && !(p.arsenal?.cur === 'mender' && t.kind !== 'entity')) return 'team';
    const d = flat(p, t);
    if (d > maxD) return 'range';
    if (cloaked(t) && d > COMBAT.cloakReveal) return 'cloaked';
    return null;
  }

  function setEngaged(p, s, id) { s.engaged = id; p.engaged = id; }

  /** Engage id (switching from the current fighting target, if any). Out of weapon range is fine: attacks wait for it. */
  function engage(p, id) {
    if (id === null || id === undefined) { disengage(p); return null; }
    const s = stateOf(p);
    const err = typeof id === 'string' ? engageError(p, id) || (blind(p, resolve(id)) ? 'invalid' : null) : 'invalid';
    if (err) { tell(p, { id: s.engaged, ok: false, reason: err }); return err; }
    if (s.engaged === id) return null;
    if (s.engaged !== null) stats.switches++; else stats.engages++;
    setEngaged(p, s, id);
    return null;
  }

  /** Leave combat. A reason (the match ended it: dead, range, cloaked, team, invalid) is told to the client. */
  function disengage(p, reason) {
    const s = states.get(p);
    if (!s || s.engaged === null) return;
    setEngaged(p, s, null);
    if (reason) tell(p, { id: null, reason });
  }

  const engagedOf = (p) => states.get(p)?.engaged ?? null;
  const inCombat = (p) => !!p?.alive && (engagedOf(p) !== null || match.time - (p.lastHurt ?? -1e9) <= ENGAGE.hurtWindow);

  /** The `combat` message: on 1 engages id (or the aim), on 0 leaves combat; chain sets the option. */
  function intent(p, msg) {
    if (match.aim?.mode?.(p)) { if (msg.on === false || msg.on === 0) disengage(p); return; } // aim mode (A.2c): no tab combat, no chain; an engage that arrives anyway is ignored
    if ('chain' in msg) setOptions(p, { chain: msg.chain });
    else if ('persist' in msg || 'auto' in msg) setOptions(p, { chain: !!(msg.persist || msg.auto) }); // an old client's options
    if (!('on' in msg)) return;
    if (!(msg.on === true || msg.on === 1)) { disengage(p); return; }
    const id = typeof msg.id === 'string' ? msg.id : targetOf(p);
    if (id) engage(p, id); else tell(p, { id: engagedOf(p), ok: false, reason: 'no_target' });
  }

  // The single-target API, kept for tests and tools: on engages the aim, off leaves combat.
  const attacking = (p) => engagedOf(p) !== null;
  function setAttack(p, on) {
    if (!on) { disengage(p); return; }
    const aim = targetOf(p);
    if (aim) engage(p, aim);
  }

  const optionsOf = (p) => ({ chain: stateOf(p).chain });
  function setOptions(p, o = {}) {
    const s = stateOf(p);
    if (o.chain !== undefined) s.chain = o.chain === true || o.chain === 1;
  }

  /** The nearest hostile in weapon range and line of sight (kinds by AUTO_ATTACK.priority); skip: an id to pass over. */
  function closestHostile(p, skip = null) {
    const range = weaponRange(p);
    if (!p.alive || !range || p.arsenal.cur === 'mender') return null;
    const cands = hostileCandidates(match, p, range + AUTO_ATTACK.prefilterSlack);
    const ok = (c) => { const t = resolve(c.id); return !!t && !(cloaked(t) && c.d > COMBAT.cloakReveal) && canAttack(p, c.id, range) === null; };
    return pickClosest(cands, ok, { skip });
  }

  // ---------------------------------------------------------------- ranged settle and stun

  const stunned = (o) => (o?.stunUntil ?? 0) > match.time;

  /** Remember when each soldier last moved; a ranged attack waits until it has stood still for its settle time. */
  function trackMoves() {
    for (const p of match.players.values()) {
      if (!p.alive || !p.arsenal) continue;
      if (speedOf({ kind: 'player', obj: p }) > COMBAT.movingSpeed) stateOf(p).movedAt = match.time;
    }
  }

  function settleLeft(p, weapon = p.arsenal?.cur) {
    const base = settleOf(weapon);
    if (!base) return 0;
    const need = match.reduce('rangedSettle', base, p, weapon);
    return Math.max(0, need - (match.time - stateOf(p).movedAt));
  }
  /** Seconds p has stood still (above COMBAT.movingSpeed counts as moving); used by race x profession synergies. */
  const stillFor = (p) => Math.max(0, match.time - stateOf(p).movedAt);
  const settling = (p) => { const s = states.get(p); return s && s.blockedAt === match.time ? s.settleLeft : 0; };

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
    return match.statsOf(p).def + (COMBAT.raceDef[p.race] ?? 0) + move + coverOf(t, from) + outnumbered(p);
  }

  /** Enemy soldiers engaged with soldier p right now (B.3: being focused by several makes each less accurate). */
  function attackersOf(p) {
    const id = idOf(p);
    let n = 0;
    for (const q of match.players.values()) {
      if (q.alive && q.team !== p.team && q.role === 'soldier' && states.get(q)?.engaged === id) n++;
    }
    return n;
  }
  /** DEF a soldier gets for being outnumbered: COMBAT.outnumbered.def per attacking enemy soldier beyond the first. */
  function outnumbered(p) {
    const O = COMBAT.outnumbered;
    if (!O?.def) return 0;
    return Math.min(O.max, Math.max(0, attackersOf(p) - 1)) * O.def;
  }

  function arOf(a, weapon) {
    if (isStructure(a)) return COMBAT.turret.ar;
    const st = match.statsOf(a);
    const base = WEAPON_COMBAT[weapon ?? a.arsenal?.cur]?.ar ?? 10;
    return base * st.ar / st.spread * (COMBAT.raceAr[a.race] ?? 1);
  }

  function hitChance(a, targetId, { arMul = 1, arAdd = 0, weapon = null } = {}) {
    const t = resolve(targetId);
    if (!t) return 0;
    if (t.kind === 'structure') return 1;
    const ar = arOf(a, weapon) * arMul + arAdd;
    return clamp(COMBAT.base + (ar - defOf(t, eyeOf(a))) * COMBAT.k, COMBAT.minHit, COMBAT.maxHit);
  }

  // ---------------------------------------------------------------- resolving an attack

  function resolveAttack(a, targetId, opts = {}) {
    const t = resolve(targetId);
    const miss = { r: 0, n: 0 };
    if (!t || !t.alive || t.obj === a || t.team === a.team) return miss;
    const turret = isStructure(a);
    const weapon = opts.weapon ?? (turret ? a.type : a.arsenal?.cur);
    let info = {
      weapon, source: opts.source ?? 'auto', dmg: opts.dmg ?? WEAPON_COMBAT[weapon]?.dmg ?? [1, 1],
      dmgMul: opts.dmgMul ?? 1, arMul: opts.arMul ?? 1, critAdd: opts.critAdd ?? 0, noMiss: !!opts.noMiss,
    };
    info = match.reduce('modifyAttack', info, a, targetId);

    // The roll.
    let r = 0, dmg = 0;
    const hit = t.kind === 'structure' || info.noMiss || rnd() < hitChance(a, targetId, { arMul: info.arMul, weapon });
    if (hit) {
      const st = turret ? null : match.statsOf(a);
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
    if (head) hit.head = 1; // aim mode (A.1): the ray hit the head
    if (!isStructure(a)) a.client?.send(hit);
    if (t.kind === 'player' && t.obj !== a) t.obj.client?.send(hit);
    const o = isStructure(a) ? { x: a.x, z: a.z } : a.pos;
    const shot = { t: 'shot', a: aid, v: targetId, w, r };
    if (end) shot.e = end.map(r2); // aim mode (A.1): where the ray ended, for the tracer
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
    match.broadcast({ t: 'mend', id: p.id, o: from.map(r2), e: to.map(r2) }, (q) => q.id !== p.id);
    const result = { r: 1, n: Math.round(amount) };
    announce(p, targetId, t, { ...result, w: 'mender', heal: true });
    match.hook('onAttack', p, targetId, result, { weapon: 'mender', source: 'auto', heal: true });
  }

  /** One mender tick on friendly id without the auto-attack's timing or ammo (aim mode). False when there is nothing to mend. */
  function mendById(p, id) {
    const t = resolve(id);
    if (!t || !t.alive || t.team !== p.team || t.kind === 'entity' || t.obj === p || !needsMending(t)) return false;
    mend(p, id, t);
    return true;
  }

  // ---------------------------------------------------------------- the loop

  function autoAttack(p, s, t, dt) {
    const a = p.arsenal, id = a.cur, wc = WEAPON_COMBAT[id];
    if (!wc || stunned(p) || match.actions?.casting(p)) return; // no auto-attack shots while a cast runs
    if (!match.reduce('canAutoAttack', true, p)) return;        // a system vetoes it (aim mode, A.1: shots are the player's own)
    const healing = id === 'mender', friendly = t.team === p.team;
    if (healing ? !friendly || t.kind === 'entity' : friendly) return;
    if (match.guard && tierOfWeapon(id)) { if (canAttack(p, s.engaged, wc.range) === null && match.guard.of(p).guardAt === null && !p.bot?.ward) match.guard.swing(p); return; }   // committed swings (guard.js)
    // A burst of attacks per tick when the interval is shorter than a tick.
    for (let i = 0; i < 4; i++) {
      const now = match.time;
      updateArsenal(a, now);
      if (a.reloading) return;
      if (Number.isFinite(a.ammo[id]) && a.ammo[id] <= 0) { startReload(a, now); return; }
      if (!canFire(a, now)) return;
      if (healing && !needsMending(t)) return;
      if (canAttack(p, s.engaged, wc.range)) return;
      const wait = settleLeft(p, id); // ranged weapons wait until the shooter has stood still (a clear state, no ammo spent)
      if (wait > 0) {
        if (s.blockedAt < match.time - dt * 1.5) stats.settleBlocks++; // count each stretch of waiting once
        s.blockedAt = match.time; s.settleLeft = wait;
        return;
      }
      match.hook('beforeAttack', p, id);
      consume(a, clamp(a.nextFire, now - dt, now));
      if (healing) mend(p, s.engaged, t); else resolveAttack(p, s.engaged, { weapon: id, source: 'auto' });
      if (!p.alive || !resolve(s.engaged)?.alive) return;
    }
  }

  /** Upkeep of the fighting target: drop it when invalid; with chain on, engage the nearest hostile instead. */
  function keepEngaged(p, s) {
    const err = engageError(p, s.engaged, COMBAT.selectRange * COMBAT.selectSlack) || (blind(p, resolve(s.engaged)) ? 'invalid' : null);
    if (!err) return;
    setEngaged(p, s, null);
    const next = s.chain ? closestHostile(p) : null;
    if (next && !engageError(p, next) && !blind(p, resolve(next))) {
      setEngaged(p, s, next);
      stats.chains++;
      tell(p, { id: next, chain: 1 });
    } else tell(p, { id: null, reason: err });
  }

  function tick(dt) {
    trackMoves();
    for (const p of match.players.values()) {
      const s = states.get(p);
      if (!s || (s.target === null && s.engaged === null)) continue;
      if (!p.alive) { clear(p, true); disengage(p); continue; }
      if (s.target !== null) {
        const t = resolve(s.target);
        if (!t || !t.alive) clear(p, true, 'dead');
        else {
          const d = flat(p, t);
          if (d > COMBAT.selectRange * COMBAT.selectSlack) clear(p, true, 'range');
          else if (cloaked(t) && d > COMBAT.cloakReveal) clear(p, true, 'cloaked');
        }
      }
      if (s.engaged === null) continue;
      keepEngaged(p, s);
      if (s.engaged !== null) autoAttack(p, s, resolve(s.engaged), dt);
    }
  }

  return {
    idOf, resolve, attackersOf, setTarget, targetOf, engage, disengage, engagedOf, intent, inCombat, setAttack, attacking,
    eyeOf, aimPoint, mend: mendById, setOptions, optionsOf, closestHostile, canAttack, hitChance, resolveAttack, turretFire, tick, clear, settleLeft, stillFor, settling, stunned, stats,
  };
}
