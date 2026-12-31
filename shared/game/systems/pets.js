// Pets (docs/DESIGN.md §17.1, work package N.1b): the creature or drone a Beastcaller or Dronewright brings to the
// fight. A pet is a match entity (match.addEntity, like the aliens and decoys) owned by a soldier: shots, splash,
// turrets, the auto-target and bots see it as an enemy when it is, and it takes damage through its damage() callback.
// Numbers live in ../pets-data.js. Pets are part of the shared simulation: deterministic (seeded rnd, no
// Math.random), and they use the same movement helpers as the aliens (terrain height, colliders, the nav flow fields).
//
// API (match.pets), also what the AI work package (N.1d) calls:
//   summon(owner, kind?)   → { pet } | { error }   the owner's pet appears beside them (kind defaults to their
//                           profession's; it must match it). Cap 1 per owner: an existing pet is replaced. After a
//                           pet was killed the owner has to wait PET_SYSTEM.deathCooldown. No cast or cooldown here:
//                           those belong to the C.2 action (professions-data.js ACTION_LIST).
//   command(owner, order)  → { ok, mode, pet } | { error }   order: 'assist' | 'guard' | 'follow' | 'cycle' | 'attack', or
//                           { mode?, cycle?, attack? (true = my target, or a target id), at? ([x, z]: guard there) }
//   action(actionId, p, ctx)  the handler of the four profession actions (professions.js calls it): undefined or an error text
//   of(owner) → pet | null, list(), byId(id), count, kill(pet, killer?), despawn(pet, why?), readyAt(owner), stats
// Hook for other systems: onPetKilled(pet, killer (a soldier or null), team).
//
// A pet: { id 'k<n>', num, team, owner (player id), ownerP, kind 'pet', pet: true, type ('beast' | 'drone'), def, targetable,
//   pos, vel, yaw, radius, height, body, hp, maxHp, defense, mode, guard, order, damage() }.
// Wire (docs/ARCHITECTURE.md): welcome.sys.pets, snap.sys.pets, petadd / petdel / petmode / petatk, petcmd (client → match).
//
// AI (think every PET_SYSTEM.thinkEvery s): an explicit order first; then by mode. assist: the owner's target, else whatever
// attacks the owner, else whoever hit the pet; otherwise it follows. guard: whoever hit it, else the nearest enemy that comes
// within its guard aggro around it, never farther than the leash from its point; otherwise it holds the point. follow: only
// follows (a drone still mends). The beast closes in to bite; the drone keeps its distance and shoots in sight. Damage goes
// through the owner (damagePlayer / damageEntity attacker = owner), so kills count for them and bots hit back at the owner.
// Aliens in reach of a pet may hit it (the alien brain only knows soldiers and structures), and bots see enemy pets like decoys.

import { mulberry32 } from '../../terrain.js';
import { cliffStop } from '../physics.js';
import { MATCH } from '../data.js';
import { getRace } from '../../races.js';
import { petMods } from '../synergies.js';
import {
  PETS, PET_RANKS, PET_KINDS, PET_MODES, PET_OF_PROFESSION, PET_SYSTEM as S, PET_ERRORS as ERR,
} from '../pets-data.js';

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const angleDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2; return d; };
const ANIM = { IDLE: 0, MOVE: 1, ATTACK: 2, HURT: 3 };

export default function pets(match) {
  const rnd = mulberry32((match.seed ^ 0xbe457) >>> 0);
  const byId = new Map();       // id → pet
  const byOwner = new Map();    // owner (player object) → pet
  const readyAt = new Map();    // owner → match time they may summon again (after a death)
  const alienBite = new WeakMap(); // alien → time of its next hit on a pet
  const stats = { summoned: 0, replaced: 0, killed: 0, lost: 0, attacks: 0, commands: 0, rockets: 0 };
  let cache = [], dirty = false, nextNum = 1, fieldBuilds = 0, contactAt = 0;

  const list = () => { if (dirty) { cache = [...byId.values()]; dirty = false; } return cache; };
  const combat = () => match.combat;
  const cloaked = (q) => !!match.abilities?.isCloaked?.(q);
  const roll = ([lo, hi]) => lo + (hi - lo) * rnd();
  const isSoldier = (p) => !!p && p.role === 'soldier' && !!p.alive && !!p.pos && !!match.players.get(p.id);
  const ground = (x, z) => match.terrain.heightAt(x, z);

  // ---------------------------------------------------------------- spawning and dying

  function place(pet, x, z) {
    const def = pet.def, pos = pet.pos;
    const max = match.map.radius - S.arenaMargin, r2m = x * x + z * z;
    if (r2m > max * max) { const k = max / Math.sqrt(r2m); x *= k; z *= k; }
    pos.x = x; pos.z = z; pos.y = ground(x, z);
    if (!def.flying) match.colliders.resolve(pos, pet.body, x, z);
    if (def.flying) pos.y += def.hover;
    pet.vel.x = pet.vel.z = 0;
  }

  const kindOf = (owner) => PET_OF_PROFESSION[match.extras?.prof(owner) ?? owner?.prof];

  function summon(owner, kind = kindOf(owner)) {
    if (!isSoldier(owner)) return { error: ERR.dead };
    if (!PETS[kind] || kindOf(owner) !== kind) return { error: ERR.notPet };
    const rank = match.extras?.rank(owner) ?? null;      // null: a match without the profession extras, every pet full-grown
    if (rank === 0) return { error: ERR.rank };
    if ((readyAt.get(owner) ?? 0) > match.time) return { error: ERR.recovering };
    const old = byOwner.get(owner);
    if (old) { stats.replaced++; despawn(old, 'replaced'); }
    const def = rank === null ? PETS[kind] : { ...PETS[kind], ...PET_RANKS[kind][rank - 1] }, num = nextNum++, t = match.time;
    const mods = match.reduce('petMods', petMods(owner), owner); // race x profession synergies (§17.8) and other systems (personal perks), fixed when the pet is called
    const pet = {
      id: `k${num}`, num, team: owner.team, owner: owner.id, ownerP: owner, kind: 'pet', pet: true, last: true, type: kind,
      typeIndex: PET_KINDS.indexOf(kind), def, targetable: true,
      pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: owner.yaw ?? 0,
      radius: def.radius, height: def.height, body: { radius: def.radius, height: def.height, step: def.step },
      mods, hp: Math.round(def.hp * mods.hpMul), maxHp: Math.round(def.hp * mods.hpMul), defense: def.defense,
      rank: rank ?? 3, stillUntil: 0, rigAt: t + 2, mode: 'assist', guard: null, order: null, tgt: null, revenge: null,
      moving: false, wx: 0, wz: 0, speedMul: 1, face: null, want: false,
      atkAt: t + 0.5, thinkAt: t + (num % 4) * 0.05, hurtUntil: 0, attackUntil: 0, repairAt: t + 1,
      tpAt: 0, stuckT: 0, lpx: 0, lpz: 0, strafe: 1, strafeAt: 0, los: true, losAt: 0,
      damage(dmg, attacker, weapon) { hurt(pet, dmg, attacker, weapon); },
    };
    const f = S.spawnDistance, yaw = owner.yaw ?? 0;
    place(pet, owner.pos.x - Math.sin(yaw) * f, owner.pos.z - Math.cos(yaw) * f);
    pet.lpx = pet.pos.x; pet.lpz = pet.pos.z;
    match.addEntity(pet);
    byId.set(pet.id, pet);
    byOwner.set(owner, pet);
    dirty = true;
    stats.summoned++;
    match.broadcast({ t: 'petadd', id: pet.id, o: owner.id, k: pet.typeIndex, x: r1(pet.pos.x), y: r1(pet.pos.y), z: r1(pet.pos.z), hp: r2(1), ...(rank === null ? null : { r: rank }) });
    owner.client?.send({ t: 'petmode', id: pet.id, m: 0 });
    return { pet };
  }

  /** Takes a pet out of the world. Returns false when it was already gone. */
  function drop(pet) {
    if (!pet.alive) return false;
    match.removeEntity(pet);
    byId.delete(pet.id);
    if (byOwner.get(pet.ownerP) === pet) byOwner.delete(pet.ownerP);
    dirty = true;
    return true;
  }

  /** Removes a pet without a death (the owner died, left or called another): why = 'owner' | 'replaced' | 'left' | 'over'. */
  function despawn(pet, why = 'owner') {
    if (!drop(pet)) return;
    match.broadcast({ t: 'petdel', id: pet.id, why, by: null });
  }

  /** A pet was killed: a small reward to the soldier who did it (never to a commander), a wait before the next summon. */
  function kill(pet, killer = null) {
    if (!drop(pet)) return;
    pet.hp = 0;
    stats.killed++;
    readyAt.set(pet.ownerP, match.time + S.deathCooldown);
    const q = killer && killer.role === 'soldier' && killer.arsenal && killer.team !== pet.team && killer !== pet.ownerP ? killer : null;
    if (q) q.credits = Math.min(MATCH.maxCredits, q.credits + S.killCredits);
    match.broadcast({ t: 'petdel', id: pet.id, why: 'killed', by: q?.id ?? null });
    match.hook('onPetKilled', pet, q, q?.team ?? killer?.team ?? null);
  }

  function hurt(pet, dmg, attacker, weapon) {
    if (!pet.alive || match.over || !(dmg > 0)) return;
    const t = match.time;
    pet.hp -= dmg;
    pet.lastHurt = match.time;
    pet.hurtUntil = t + S.hurtAnim;
    // Who to hit back: a pet that hit us (passed as the weapon), else the attacker (soldier or alien), not a turret.
    const src = weapon?.pet ? weapon : attacker?.pos ? attacker : null;
    if (src && src.team !== pet.team && src.alive !== false) pet.revenge = { src, at: t };
    if (pet.hp <= 0) kill(pet, attacker?.role === 'soldier' ? attacker : weapon?.pet ? weapon.ownerP : null);
  }

  // ---------------------------------------------------------------- targets

  /** combat.resolve(id) when it is something this pet may attack (an enemy soldier, alien, decoy or pet), else null. */
  function hostileOf(pet, id) {
    const r = combat().resolve(id);
    if (!r || !r.alive || r.team === pet.team || r.obj === pet || r.kind === 'structure') return null;
    if (r.kind === 'player') return r.obj.role === 'soldier' && !cloaked(r.obj) ? r : null;
    return r.obj.dormant || r.obj.structure ? null : r;
  }

  /** Enemy things within `radius` of (x, z), as [{ id, d }] (d from the pet), nearest first. */
  function nearby(pet, x, z, radius) {
    const out = [], r2m = radius * radius;
    const add = (id, p) => {
      const dx = p.x - x, dz = p.z - z;
      if (dx * dx + dz * dz <= r2m) out.push({ id, d: flat(p, pet.pos) });
    };
    for (const q of match.players.values()) {
      if (q.team === pet.team || !q.alive || q.role !== 'soldier' || cloaked(q)) continue;
      add(`p${q.id}`, q.pos);
    }
    for (const e of match.entities.values()) {
      if (!e.alive || e.targetable === false || e.team === pet.team || e.dormant || e.structure || e === pet) continue;
      add(e.id, e.pos);
    }
    return out.sort((a, b) => a.d - b.d || (a.id < b.id ? -1 : 1));
  }

  /** What attacks the owner now: soldiers whose attack is on them or who hurt them lately, aliens that chase them. */
  function threatsToOwner(pet) {
    const o = pet.ownerP, t = match.time, mine = `p${o.id}`, out = [];
    for (const q of match.players.values()) {
      if (q.team === pet.team || !q.alive || q.role !== 'soldier') continue;
      const recent = t - (o.damagers?.get(q.id) ?? -99) <= S.retaliateWindow;
      if (recent || combat().engagedOf(q) === mine) out.push(`p${q.id}`);
    }
    for (const a of match.aliens?.list?.() ?? []) if (a.alive && a.ai?.tp === o) out.push(a.id);
    return out;
  }

  /** The target for this think: { id, obj, kind } or null. */
  function pick(pet) {
    const o = pet.ownerP, t = match.time, c = combat();
    if (pet.order) {
      const r = t < pet.order.until ? hostileOf(pet, pet.order.id) : null;
      if (r && flat(r.pos, o.pos) <= S.orderRange * 1.5) return { id: pet.order.id, obj: r.obj, kind: r.kind };
      pet.order = null;
    }
    if (pet.mode === 'follow') return null;
    const guard = pet.mode === 'guard';
    const ax = guard ? pet.guard.x : o.pos.x, az = guard ? pet.guard.z : o.pos.z;
    const leash = guard ? S.guardLeash : S.assistRange;
    const ok = (id) => {
      const r = hostileOf(pet, id);
      return r && Math.hypot(r.pos.x - ax, r.pos.z - az) <= leash ? { id, obj: r.obj, kind: r.kind } : null;
    };
    // Whoever hit the pet lately.
    const rv = pet.revenge;
    if (rv && t - rv.at <= S.retaliateWindow && rv.src.alive !== false) {
      const got = ok(c.idOf(rv.src));
      if (got) return got;
    }
    if (guard) {
      for (const n of nearby(pet, pet.pos.x, pet.pos.z, pet.def.guardAggro)) {
        const got = ok(n.id);
        if (got) return got;
      }
      return null;
    }
    // Assist: the target its owner chose with Tab, whoever the owner fights, then what attacks the owner (nearest to the pet first).
    for (const id of [c.targetOf(o), c.engagedOf(o), match.extras?.lastBlow(o)]) if (id) { const got = ok(id); if (got) return got; }
    if (match.settings.duel) for (const n of nearby(pet, pet.pos.x, pet.pos.z, leash)) { const got = ok(n.id); if (got && got.kind === 'player') return got; }
    let best = null, bd = Infinity;
    for (const id of threatsToOwner(pet)) {
      const got = ok(id);
      if (!got) continue;
      const d = flat(got.obj.pos, pet.pos);
      if (d < bd || (d === bd && id < best.id)) { best = got; bd = d; }
    }
    return best;
  }

  // ---------------------------------------------------------------- brain

  /** Sets the waypoint towards (tx, tz): a beast far away follows a nav flow field (one new field per tick across pets). */
  function steer(pet, tx, tz) {
    pet.wx = tx; pet.wz = tz;
    const nav = match.nav;
    if (pet.def.flying || !nav) return;
    const dx = tx - pet.pos.x, dz = tz - pet.pos.z;
    if (dx * dx + dz * dz <= S.directRange * S.directRange) return;
    const s = S.navSnap, goal = { kind: 'point', x: Math.round(tx / s) * s, z: Math.round(tz / s) * s };
    const f = nav.fieldBudgeted(pet.team, goal, match.time);
    if (!f) return;
    const nx = nav.next(f, pet.pos.x, pet.pos.z);
    if (nx) { pet.wx = nx.x; pet.wz = nx.z; }
  }

  function teleportToOwner(pet) {
    const o = pet.ownerP, a = (pet.num * 2.399 + match.time) % (Math.PI * 2), r = pet.def.followDist;
    place(pet, o.pos.x + Math.sin(a) * r, o.pos.z + Math.cos(a) * r);
    pet.tpAt = match.time + S.teleportCooldown;
    pet.stuckT = 0; pet.lpx = pet.pos.x; pet.lpz = pet.pos.z;
    pet.moving = false;
  }

  function think(pet) {
    const t = match.time, o = pet.ownerP, def = pet.def, pos = pet.pos;
    pet.thinkAt = t + S.thinkEvery;
    const dOwner = flat(pos, o.pos);
    if (pet.mode !== 'guard' && dOwner > S.teleportDist && t >= pet.tpAt) { teleportToOwner(pet); return; }
    // Stuck: wants to move, hardly moved since the last decision.
    const mx = pos.x - pet.lpx, mz = pos.z - pet.lpz;
    pet.lpx = pos.x; pet.lpz = pos.z;
    if (pet.moving && mx * mx + mz * mz < (def.speed * S.thinkEvery * 0.1) ** 2) pet.stuckT += S.thinkEvery; else pet.stuckT = 0;
    if (pet.stuckT >= S.stuckTime) {
      if (pet.mode !== 'guard' && t >= pet.tpAt && dOwner > def.followDist + 6) { teleportToOwner(pet); return; }
      pet.stuckT = 0;
    }

    const tr = pick(pet);
    pet.tgt = tr;
    pet.want = false;
    pet.face = null;
    if (tr) {
      const tp = tr.obj.pos, dx = tp.x - pos.x, dz = tp.z - pos.z, d = Math.hypot(dx, dz) || 0.01;
      const edge = d - pet.radius - (tr.obj.radius ?? 0.45);
      pet.face = Math.atan2(-dx, -dz);
      pet.want = true;
      if (def.melee) {
        if (edge <= def.melee.range) pet.moving = false;
        else { steer(pet, tp.x, tp.z); pet.moving = true; pet.speedMul = 1; }
      } else {
        const R = def.ranged;
        if (t >= pet.losAt) {
          pet.losAt = t + 0.5;
          pet.los = edge <= R.range && match.los([pos.x, pos.y + def.height * 0.5, pos.z], [tp.x, tp.y + (tr.obj.height ?? 1.8) * 0.6, tp.z], tr.kind === 'entity' ? tr.id : null);
        }
        if (edge < R.keepMin) { pet.wx = pos.x - dx / d * 10; pet.wz = pos.z - dz / d * 10; pet.moving = true; pet.speedMul = 1; }
        else if (edge > R.keepMax || !pet.los) { steer(pet, tp.x, tp.z); pet.moving = true; pet.speedMul = 1; }
        else {
          if (t >= pet.strafeAt) { pet.strafe = rnd() < 0.5 ? -1 : 1; pet.strafeAt = t + 1.5 + rnd() * 1.5; }
          pet.wx = pos.x + (-dz / d) * pet.strafe * 8; pet.wz = pos.z + (dx / d) * pet.strafe * 8;
          pet.moving = true; pet.speedMul = 0.5;
        }
      }
      return;
    }
    if (pet.mode === 'guard') {
      const g = pet.guard;
      if (Math.hypot(g.x - pos.x, g.z - pos.z) > S.guardArrive) { steer(pet, g.x, g.z); pet.moving = true; pet.speedMul = 1; } else pet.moving = false;
      return;
    }
    const stay = def.followDist + S.followSlack;
    if (dOwner > stay) { steer(pet, o.pos.x, o.pos.z); pet.moving = true; pet.speedMul = dOwner > S.catchUpDist ? S.catchUpMul : 1; } else pet.moving = false;
  }

  /** Moves the pet one tick towards its waypoint and turns it. */
  function move(pet, dt) {
    const def = pet.def, vel = pet.vel, pos = pet.pos;
    let wx = 0, wz = 0;
    if (pet.moving) {
      const dx = pet.wx - pos.x, dz = pet.wz - pos.z, d = Math.hypot(dx, dz);
      if (d > 0.6) { wx = dx / d; wz = dz / d; }
    }
    const sp = def.speed * pet.speedMul * pet.mods.speedMul, k = 1 - Math.exp(-S.accel * dt);
    vel.x += (wx * sp - vel.x) * k;
    vel.z += (wz * sp - vel.z) * k;
    const v2 = vel.x * vel.x + vel.z * vel.z;
    const px = pos.x, pz = pos.z;
    if (v2 > 0.0025) {
      pos.x += vel.x * dt; pos.z += vel.z * dt;
      const max = match.map.radius - S.arenaMargin, rr = pos.x * pos.x + pos.z * pos.z;
      if (rr > max * max) { const s = max / Math.sqrt(rr); pos.x *= s; pos.z *= s; }
      cliffStop(pos, vel, px, pz, match.terrain); // lane maps: not up the cliffs
    }
    const th = ground(pos.x, pos.z);
    if (def.flying) {
      const base = Math.max(th, match.colliders.groundAt(pos.x, pos.z, pos.y, th, 6));
      pos.y += (base + def.hover - pos.y) * Math.min(1, 6 * dt);
    } else {
      pos.y = th;
      if (v2 > 0.0025 && match.colliders.resolve(pos, pet.body, px, pz)) pos.y = ground(pos.x, pos.z);
    }
    let want = null;
    if (pet.face !== null && (pet.want || !pet.moving)) want = pet.face;
    else if (v2 > 1) want = Math.atan2(-vel.x, -vel.z);
    if (want !== null) pet.yaw += angleDiff(pet.yaw, want) * Math.min(1, S.turn * dt);
  }

  // ---------------------------------------------------------------- attacking

  function deal(pet, tr, dmg) {
    const owner = pet.ownerP;
    if (tr.kind === 'player') {
      dmg *= pet.def.soldiers ?? 1;
      if (pet.def.melee && match.guard) {          // teeth on a blade: a raised guard blunts them, a timed one throws the beast back
        const how = match.guard.guarding(tr.obj, pet.pos);
        dmg *= match.guard.bite(tr.obj, pet.pos);
        if (how === 'fresh' && pet.def.stunned) { pet.stillUntil = match.time + pet.def.stunned; match.extras?.timed(tr.obj, pet); }
      }
      match.damagePlayer(tr.obj, dmg, owner, pet.def.weapon);
    }
    else match.damageEntity(tr.obj, dmg, owner, pet);
  }

  function strike(pet) {
    const t = match.time, def = pet.def;
    if (!pet.want || t < pet.atkAt || !pet.tgt || match.guard?.frozen) return;
    const tr = pet.tgt, r = hostileOf(pet, tr.id);
    if (!r) { pet.tgt = null; pet.want = false; return; }
    const tp = r.pos, d = flat(tp, pet.pos), edge = d - pet.radius - (r.obj.radius ?? 0.45);
    const a = def.melee ?? def.ranged;
    if (def.melee) {
      if (edge > def.melee.range + 0.4 || Math.abs(tp.y - pet.pos.y) > 3) return;
    } else {
      if (edge > def.ranged.range || !pet.los) return;
      if (!match.los([pet.pos.x, pet.pos.y + def.height * 0.5, pet.pos.z], [tp.x, tp.y + (r.obj.height ?? 1.8) * 0.6, tp.z], tr.kind === 'entity' ? tr.id : null)) { pet.los = false; return; }
    }
    pet.atkAt = t + a.cooldown * (0.9 + rnd() * 0.2);
    pet.attackUntil = t + S.attackAnim;
    stats.attacks++;
    deal(pet, tr, roll(a.dmg) * pet.mods.dmgMul);
    const o = pet.pos, h = (r.obj.height ?? 1.8) * 0.6, R2 = 120 * 120;
    match.broadcast({
      t: 'petatk', id: pet.id, v: tr.id, x: r1(o.x), y: r1(o.y + def.height * 0.5), z: r1(o.z), tx: r1(tp.x), ty: r1(tp.y + h), tz: r1(tp.z),
    }, (q) => !q.pos || (q.pos.x - o.x) ** 2 + (q.pos.z - o.z) ** 2 <= R2);
  }

  /** The siege launcher a drone of the third rank carries: enemy structures in range and sight. */
  function siege(pet) {
    const R = pet.def.rig, t = match.time;
    if (!R || t < pet.rigAt || pet.mode === 'follow') return;
    pet.rigAt = t + 0.5;
    const from = [pet.pos.x, pet.pos.y + pet.def.height * 0.5, pet.pos.z], want = combat().foeOf(pet.ownerP);
    let best = null, bd = R.range;
    for (const s of match.structures.values()) {
      if (s.team === pet.team || s.hp <= 0) continue;
      const d = Math.hypot(s.x - pet.pos.x, s.z - pet.pos.z) - (want === `s${s.id}` ? 1000 : 0);
      if (d < bd && d + (want === `s${s.id}` ? 1000 : 0) < R.range && match.los(from, [s.x, s.y + 2.5, s.z], s.id)) { bd = d; best = s; }
    }
    if (!best) return;
    pet.rigAt = t + R.every * (match.pperks?.mod?.(pet.ownerP, 'rig') ?? 1); pet.attackUntil = t + S.attackAnim;
    stats.rockets++;
    match.broadcast({ t: 'petatk', id: pet.id, v: `s${best.id}`, w: 'rig', x: r1(from[0]), y: r1(from[1]), z: r1(from[2]), tx: r1(best.x), ty: r1(best.y + 2.5), tz: r1(best.z) });
    match.damageStructure(best, R.dmg * pet.mods.dmgMul, pet.ownerP);
  }

  /** A drone mends its owner a little while they are hurt and near. */
  function repair(pet) {
    const R = pet.def.repair, t = match.time, o = pet.ownerP;
    if (!R || t < pet.repairAt) return;
    if (o.hp >= o.maxHp * R.below || flat(o.pos, pet.pos) > R.range) return;
    pet.repairAt = t + R.every;
    const before = o.hp;
    o.hp = Math.min(o.maxHp, o.hp + R.amount * pet.mods.repairMul * match.statsOf(o).heal);
    const n = o.hp - before;
    if (n <= 0) return;
    o.client?.send({ t: 'hit', a: pet.id, v: `p${o.id}`, r: 1, n: Math.round(n), w: pet.def.weapon, heal: 1 });
    match.hook('onHeal', o, o, n);
  }

  /** Aliens in reach of a pet hit it (a melee alien at its feet, a spitter at range with no other target). */
  function contact() {
    const t = match.time, A = S.alien;
    const aliens = match.aliens?.list?.();
    if (!aliens?.length) return;
    for (const pet of list()) {
      if (!pet.alive) continue;
      for (const a of aliens) {
        if (!a.alive || a.dormant || !a.ai || a.ai.state === 'return' || a.def.speed <= 0) continue;
        const dx = a.pos.x - pet.pos.x, dz = a.pos.z - pet.pos.z;
        if (dx * dx + dz * dz > 40 * 40) continue;
        if (t < (alienBite.get(a) ?? 0)) continue;
        const edge = Math.hypot(dx, dz) - a.radius - pet.radius, def = a.def;
        let dmg = 0, cd = 0;
        if (def.melee && !pet.def.flying && edge <= def.melee.range + 0.5) { dmg = def.melee.dmg; cd = def.melee.cooldown; }
        else if (def.spit && !a.ai.tp && !a.ai.ts && !a.ai.te && edge <= Math.min(def.spit.range, A.spitRange)
          && match.los([a.pos.x, a.pos.y + a.height * 0.8, a.pos.z], [pet.pos.x, pet.pos.y + pet.height * 0.6, pet.pos.z])) { dmg = def.spit.dmg; cd = def.spit.cooldown; }
        if (!dmg) continue;
        alienBite.set(a, t + cd * (0.9 + rnd() * 0.2));
        a.attackUntil = t + S.attackAnim;
        match.damageEntity(pet, dmg * (a.scale ?? 1) * A.dmgMul, a, a);
        if (!pet.alive) break;
      }
    }
  }

  // ---------------------------------------------------------------- commands

  const modeIndex = (m) => PET_MODES.indexOf(m);

  function setMode(pet, mode, at = null) {
    pet.mode = mode;
    const o = pet.ownerP;
    pet.guard = mode === 'guard' ? { x: at ? at[0] : o.pos.x, z: at ? at[1] : o.pos.z } : null;
    pet.thinkAt = match.time;
    o.client?.send({ t: 'petmode', id: pet.id, m: modeIndex(mode), g: pet.guard ? [r1(pet.guard.x), r1(pet.guard.z)] : undefined });
  }

  function command(owner, order) {
    const pet = byOwner.get(owner);
    if (!pet || !pet.alive || !isSoldier(owner)) return { error: ERR.none };
    const o = typeof order === 'string'
      ? (order === 'cycle' ? { cycle: true } : order === 'attack' ? { attack: true } : { mode: order })
      : order ?? {};
    if (o.mode !== undefined || o.cycle) {
      const mode = o.cycle ? PET_MODES[(modeIndex(pet.mode) + 1) % PET_MODES.length] : o.mode;
      if (!PET_MODES.includes(mode)) return { error: ERR.unknown };
      let at = null;
      if (mode === 'guard' && Array.isArray(o.at) && o.at.length === 2 && o.at.every(Number.isFinite)) {
        if (Math.hypot(o.at[0], o.at[1]) > match.map.radius - S.arenaMargin || Math.hypot(o.at[0] - owner.pos.x, o.at[1] - owner.pos.z) > S.orderRange) return { error: ERR.range };
        at = [o.at[0], o.at[1]];
      }
      setMode(pet, mode, at);
    }
    if (o.attack) {
      const id = o.attack === true ? combat().foeOf(owner) : o.attack;
      const r = typeof id === 'string' ? hostileOf(pet, id) : null;
      if (!r) return { error: ERR.badTarget };
      if (flat(r.pos, owner.pos) > S.orderRange) return { error: ERR.range };
      pet.order = { id, until: match.time + S.orderTime };
      pet.thinkAt = match.time;
    }
    stats.commands++;
    return { ok: true, mode: pet.mode, pet };
  }

  /** The four profession actions (professions.js): returns undefined, or an error text. */
  function action(id, p, ctx = {}) {
    if (/\.(summon|deploy)$/.test(id)) return summon(p, PET_OF_PROFESSION[id.split('.')[1]]).error;
    const t = ctx.t;
    const order = t && t.team !== p.team && t.obj !== p ? { attack: ctx.target }
      : !t && ctx.ground ? { mode: 'guard', at: ctx.ground } : 'cycle';
    return command(p, order).error;
  }

  // ---------------------------------------------------------------- bots see enemy pets like decoys

  const ab = match.abilities;
  if (ab?.decoys && !ab.decoys.withPets) {
    const orig = ab.decoys;
    ab.decoys = () => [...orig(), ...list().map((e) => ({ id: e.id, team: e.team, x: e.pos.x, y: e.pos.y, z: e.pos.z }))];
    ab.decoys.withPets = true;
  }

  match.pets = {
    summon, command, action, list, byId: (id) => byId.get(id) ?? null, of: (owner) => byOwner.get(owner) ?? null,
    /** The Duel Yard: a fresh pet beside its owner, whatever happened to the last one. */
    renew(owner) { const old = byOwner.get(owner); if (old) despawn(old, 'replaced'); readyAt.delete(owner); return kindOf(owner) ? summon(owner).pet ?? null : null; },
    kill: (pet, killer = null) => kill(pet, killer), despawn, readyAt: (owner) => readyAt.get(owner) ?? 0, stats,
    get count() { return byId.size; },
  };

  const animOf = (pet, t) => (pet.hurtUntil > t ? ANIM.HURT : pet.attackUntil > t ? ANIM.ATTACK
    : pet.vel.x * pet.vel.x + pet.vel.z * pet.vel.z > 1 ? ANIM.MOVE : ANIM.IDLE);
  const row = (pet, t) => [pet.num, pet.owner, pet.typeIndex, r1(pet.pos.x), r1(pet.pos.y), r1(pet.pos.z), r2(pet.yaw),
    Math.max(1, Math.round(pet.hp / pet.maxHp * 100)), animOf(pet, t), pet.rank];

  // ---------------------------------------------------------------- hooks

  return {
    id: 'pets',
    observe: true, // spectators see it (index.js)

    tick(dt) {
      if (match.over || !byId.size) return;
      const t = match.time;
      fieldBuilds = 0;
      for (const pet of list()) {
        if (!pet.alive) continue;
        const o = pet.ownerP;
        if (!isSoldier(o)) { despawn(pet, match.players.get(o.id) === o ? 'owner' : 'left'); continue; }
        if (t < pet.stillUntil) { pet.vel.x = pet.vel.z = 0; continue; }       // reeling, or a move of its own (extras/beastcaller.js)
        if (t >= pet.thinkAt) think(pet);
        move(pet, dt);
        strike(pet);
        siege(pet);
        repair(pet);
        if (pet.mods.regenShare && pet.hp < pet.maxHp && t - (pet.lastHurt ?? -1e9) > (getRace(o.race).regenDelay ?? 0)) pet.hp = Math.min(pet.maxHp, pet.hp + getRace(o.race).regen * match.statsOf(o).regen * pet.mods.regenShare * dt);
      }
      if (t >= contactAt) { contactAt = t + S.contactEvery; contact(); }
    },

    onKill(victim) {
      const pet = byOwner.get(victim);
      if (pet) despawn(pet, 'owner');
    },

    onFinish() { for (const pet of [...byId.values()]) despawn(pet, 'over'); },

    onLeave(p) {
      const pet = byOwner.get(p);
      if (pet) despawn(pet, 'left');
      readyAt.delete(p);
    },

    messages: {
      petcmd(p, msg) {
        const o = {};
        if (typeof msg.mode === 'string') o.mode = msg.mode;
        if (msg.cycle) o.cycle = true;
        if (msg.attack === true || msg.attack === 1) o.attack = true;
        else if (typeof msg.attack === 'string') o.attack = msg.attack;
        if (Array.isArray(msg.at)) o.at = msg.at;
        const r = command(p, o);
        if (r.error) p.client?.send({ t: 'err', m: r.error });
      },
    },

    welcome() {
      if (!byId.size) return undefined;
      const t = match.time;
      return { pets: list().map((pet) => row(pet, t)) };
    },

    snapshot(p) {
      const mine = p ? byOwner.get(p) : null;
      if (!byId.size) return undefined;
      const t = match.time, all = list();
      const everyone = !p?.pos || p.role === 'commander', at = everyone ? null : match.viewPos(p);
      const R2 = S.snapshotRange * S.snapshotRange;
      const out = [];
      for (const pet of all) {
        if (!everyone && pet !== mine && (pet.pos.x - at.x) ** 2 + (pet.pos.z - at.z) ** 2 > R2) continue;
        out.push(row(pet, t));
      }
      const data = { p: out };
      if (mine) data.m = modeIndex(mine.mode);
      return data;
    },
  };
}
