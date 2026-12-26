// Brood camps (DESIGN §17.5, roadmap N.5): small groups of Vey around one camp boss, a seeded map feature in the open
// land and an item source. Numbers: ../camps-data.js. The mobs and the boss are ordinary aliens (match.aliens.spawn,
// so shots, splash, turrets, pets and every action already hit them); this system owns the sites, the camp life
// cycle (aggro tuning, leash, clearing, respawn), the boss's damage reflect, the loot and the wire data.
//
// - Sites: drawn from the map seed (mulberry32) in point-reflected pairs: a site and its mirror through the centre. The
//   first `outpostPairs` pairs stand in the surround of an abandoned outpost (V.2d), the rest in open ground, always
//   away from bases, wells, nests and supply sites. 6 to 10 camps by arena size.
// - A camp: 4 or 5 small camp creatures (Sporecaps, Gloomtoads, a few Gravelmaws late) in a ring around the camp boss (Hoarfur). Mobs aggro one
//   by one (shorter aggro than in nests, no nest alarm); the boss only wakes when it is hurt, when its ring is dead (CAMPS.halfRing)
//   (while the fight lasts) or when someone is inside its zone. Mobs and boss walk back and re-form when dragged out
//   (leash); a cleared camp fills again after `respawnSeconds`. Retaliation leash (A.5): a hit from beyond the camp leash
//   sends the camp's awake or provoked creatures after the shooter past it, with no evade (alien-brain.js retaliate).
// - OWNER RULE, boss reflect: while any small mob lives the boss returns a share of the damage it takes to whoever (or
//   whatever) dealt it: reflect = base x alive mobs / starting mobs, exactly 0 with the ring dead. Implemented through the
//   modifyEntityDamage hook, so every damage source is covered (soldier attacks and actions, pets, turrets, splash).
//   Reflected damage is capped per hit and never kills outright.
// - Loot: a small mob may drop a cheap crate (mostly Tier 1, rarely 2); the boss always drops a Tier 1-2 item and has a
//   chance at a Tier 3 (rarely 4) one. Seeded per camp and kill index (deterministic).
//
// API (match.camps): list() → [camp view], reflectOf(boss) → 0..base, nearest(pos, team) → camp view | null,
//   byId(id), dropFor(camp|id, role, index) → [rolled item descriptions] (pure, for tests and bots), stats.
//   Camp view: { id, x, z, side, pair, kind ('open'|'outpost'), state ('alive'|'cleared'), boss, mobs [alive], start,
//   reflect, respawnAt }.
// Wire: welcome.sys.camps { camps: [{ id, x, z, side, kind, n, a, b, r }] }; message camp { id, n, a, b, r } on every
//   change (n starting mobs, a mobs alive, b boss alien number or 0, r respawn time or null). No snapshot data.

import { SEA_LEVEL } from '../../constants.js';
import { mulberry32 } from '../../terrain.js';
import { SUPPLY_SITES } from '../loot-data.js';
import { CAMPS as D, campPairs, mobCount, mixAt, reflectFraction, campTierWeights } from '../camps-data.js';
import { ALIENS } from '../aliens-data.js';
import { ARMOR_FAMILIES, ARMOR_PIECES, rollItem } from '../items.js';
import { bandFor } from './loot.js';
import { walkableOn } from '../lanes.js';
import { LANES } from '../lanes-data.js';

const r1 = (v) => Math.round(v * 10) / 10;
const between = (rng, [lo, hi]) => lo + rng() * (hi - lo);

const ARMOR_FAMILY_KEYS = Object.keys(ARMOR_FAMILIES);

/** Seeded armor family and two favoured pieces for a camp pair (mirrored camps share the same signature). */
export function campSignature(seed, pair) {
  const rng = mulberry32(((seed ^ D.seedSalt ^ D.signature.seedXor) + pair * 0x9e3779b1) >>> 0);
  const family = ARMOR_FAMILY_KEYS[Math.floor(rng() * ARMOR_FAMILY_KEYS.length)];
  const pool = [...ARMOR_PIECES];
  const pieces = [];
  for (let i = 0; i < D.signature.pieces && pool.length; i++) {
    const idx = Math.floor(rng() * pool.length);
    pieces.push(pool.splice(idx, 1)[0]);
  }
  return { family, pieces };
}

/** Camp tier (1..3) by kind and distance from both strongholds. */
export function campTier(site, map) {
  if (site.kind === 'outpost') return D.tiers.outpost;
  const bases = map?.bases || [];
  if (!bases.length) return 1;
  const d = Math.min(...bases.map((b) => Math.hypot(site.x - b.x, site.z - b.z)));
  if (d >= D.tiers.tier3Dist) return 3;
  if (d >= D.tiers.tier2Dist) return 2;
  return 1;
}

/**
 * The camp sites of a map: [{ id, x, z, side, pair, kind, tier, signature }]. Pairs (a site and its point reflection) are drawn from the
 * seed; ids c0.. are team 0's half, then their mirrors. Pure: also used by tests and the client.
 */
export function campSites(map, terrain) {
  const rng = mulberry32((map.seed ^ D.seedSalt) >>> 0);
  const P = map.lanes ? { ...D.place, ...LANES.place.camps } : D.place;
  const cu = Math.cos(map.angle), su = Math.sin(map.angle);
  const toWorld = (u, v) => ({ x: u * cu - v * su, z: u * su + v * cu });
  const supply = [];
  for (const s of SUPPLY_SITES) {
    const a = toWorld(s.u, s.v);
    supply.push(a, { x: -a.x, z: -a.z });
  }
  const far = (p, list, d) => list.every((q) => Math.hypot(p.x - q.x, p.z - q.z) >= d);
  const placed = [];
  const dry = (p) => {
    const r = D.ring.radius + 2.5;
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < 9; k++) {
      const a = k * Math.PI * 2 / 8, rr = k === 8 ? 0 : r;
      const h = terrain.heightAt(p.x + Math.cos(a) * rr, p.z + Math.sin(a) * rr);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    return lo >= SEA_LEVEL + P.minAboveSea && hi - lo <= P.maxSlope;
  };
  const okAt = (p) => Math.hypot(p.x, p.z) <= map.radius - P.edgeMargin
    && far(p, map.bases, P.baseMin) && far(p, map.wells, P.wellMin) && far(p, map.nests || [], P.nestMin)
    && far(p, supply, P.supplyMin) && far(p, map.outposts || [], P.outpostMin) && far(p, map.fields || [], P.fieldMin) && far(p, placed, P.campMin) && walkableOn(map, p.x, p.z, D.ring.radius + 4) && dry(p);
  const ok = (p) => Math.hypot(p.x * 2, p.z * 2) >= P.pairMin && okAt(p) && okAt({ x: -p.x, z: -p.z });

  const half0 = (map.outposts || []).filter((o) => o.side === 0);
  const sites = [];
  const pairs = campPairs(map.radius);
  for (let i = 0; i < pairs; i++) {
    const wantOutpost = i < D.outpostPairs && half0.length > 0;
    for (let t = 0; t < P.tries; t++) {
      // Every roll is drawn whether or not the try is usable, so the stream does not depend on the terrain.
      const ru = rng(), rv = rng(), ra = rng(), rd = rng();
      let p, kind = 'open';
      if (wantOutpost && t < P.tries / 2) {
        const o = half0[(i + t) % half0.length];
        const a = ra * Math.PI * 2, d = P.outpostRing[0] + rd * (P.outpostRing[1] - P.outpostRing[0]);
        p = { x: o.x + Math.cos(a) * d, z: o.z + Math.sin(a) * d };
        kind = 'outpost';
      } else {
        p = toWorld(P.u[0] + ru * (P.u[1] - P.u[0]), P.v[0] + rv * (P.v[1] - P.v[0]));
      }
      if (!ok(p)) continue;
      if (p.x * cu + p.z * su > 0) p = { x: -p.x, z: -p.z };
      placed.push(p, { x: -p.x, z: -p.z });
      sites.push({ x: p.x, z: p.z, pair: i, kind });
      break;
    }
  }
  const addMeta = (s, id, side, x, z) => ({
    id, x, z, side, pair: s.pair, kind: s.kind,
    tier: campTier({ x, z, kind: s.kind }, map),
    signature: campSignature(map.seed, s.pair),
  });
  const out = sites.map((s, i) => addMeta(s, `c${i}`, 0, s.x, s.z));
  sites.forEach((s, i) => out.push(addMeta(s, `c${sites.length + i}`, 1, -s.x, -s.z)));
  return out;
}

export default function camps(match) {
  const band = bandFor(match.settings?.gearBudget);
  const stats = {
    cleared: 0, clearsByTeam: [0, 0], bossKills: 0, mobKills: 0, spawned: 0,
    campItems: 0, campItemsByTeam: [0, 0],
    drops: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, bossDrops: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    reflected: 0, reflectHits: 0, reflectCapped: 0, pulls: 0, quietKills: 0, assists: 0, evaded: 0,
  };
  const byId = new Map();
  let list = [];
  const enabled = match.settings.camps !== false && !!match.aliens;

  const seedBase = (match.seed ^ D.seedSalt) >>> 0;
  const num = (c) => Number(c.id.slice(1));

  /** Mix of one camp fill: the same for both halves of a pair (and the same ring turned half a circle). */
  function layout(camp, th) {
    const rng = mulberry32((seedBase ^ 0x3c3c3c + camp.pair * 0x9e3779b1 + camp.gen * 0x85ebca6b) >>> 0);
    const n = mobCount(th);
    const mix = mixAt(th);
    const counts = {};
    const types = [];
    for (let i = 0; i < n; i++) {
      const pool = mix.filter((e) => !e.cap || (counts[e.type] ?? 0) < e.cap);
      const total = pool.reduce((s, e) => s + e.weight, 0);
      let r = rng() * total, pick = pool[pool.length - 1];
      for (const e of pool) { r -= e.weight; if (r < 0) { pick = e; break; } }
      counts[pick.type] = (counts[pick.type] ?? 0) + 1;
      types.push(pick.type);
    }
    const phase = rng() * Math.PI * 2;
    const sign = camp.side === 1 ? -1 : 1;
    const slots = types.map((type, i) => {
      const a = phase + (i / n) * Math.PI * 2 + (rng() - 0.5) * 0.25;
      const r = D.ring.radius + (rng() - 0.5) * 2 * D.ring.jitter;
      return { type, dx: Math.cos(a) * r * sign, dz: Math.sin(a) * r * sign };
    });
    return slots;
  }

  const send = (camp) => match.broadcast({ t: 'camp', ...row(camp) });
  const row = (camp) => ({
    id: camp.id, n: camp.start, a: aliveMobs(camp), b: camp.boss?.alive ? camp.boss.num : 0,
    r: camp.respawnAt === null ? null : r1(camp.respawnAt),
    st: camp.streakTeam, sk: camp.streak,
  });

  function aliveMobs(camp) {
    let n = 0;
    for (const m of camp.mobs) if (m.alive) n++;
    return n;
  }

  /** Fills (or refills) a camp: the boss at the centre, the ring around it. */
  function fill(camp) {
    const th = (match.threat ?? 1) + (D.tiers.threatBonus[camp.tier] ?? 0);
    camp.gen++;
    camp.mobs = new Set();
    camp.respawnAt = null;
    camp.state = 'alive';
    camp.fightAt = -1e9; camp.bossHurtAt = -1e9;
    camp.retal = null; camp.members = new Set();
    camp.lastKillerTeam = null;
    const slots = layout(camp, th);
    const boss = match.aliens.spawn(D.boss, camp.x, camp.z, { threat: th });
    boss.camp = camp.id; boss.campRole = 'boss'; boss.aggro = D.aggro.bossZone;
    boss.ai.hx = camp.x; boss.ai.hz = camp.z;
    boss.pack = camp; camp.members.add(boss);
    camp.boss = boss;
    for (const s of slots) {
      const x = camp.x + s.dx, z = camp.z + s.dz;
      const m = match.aliens.spawn(s.type, x, z, { threat: th });
      m.camp = camp.id; m.campRole = 'mob'; m.aggro = D.aggro[s.type] ?? m.def.aggro;
      m.ai.hx = x; m.ai.hz = z;
      m.pack = camp; camp.members.add(m);
      camp.mobs.add(m);
    }
    camp.start = slots.length;
    stats.spawned += slots.length + 1;
    send(camp);
  }

  function view(camp) {
    const alive = aliveMobs(camp);
    return {
      id: camp.id, x: camp.x, z: camp.z, side: camp.side, pair: camp.pair, kind: camp.kind,
      tier: camp.tier, signature: camp.signature, streakTeam: camp.streakTeam, streak: camp.streak,
      state: camp.state, boss: camp.boss?.alive ? camp.boss : null, mobs: [...camp.mobs].filter((m) => m.alive),
      start: camp.start, reflect: reflectFraction(alive, camp.start, D.reflect.base), respawnAt: camp.respawnAt,
    };
  }

  // ---------------------------------------------------------------- loot

  function pickWeighted(rng, weights) {
    const entries = Object.entries(weights).filter(([, w]) => w > 0);
    const total = entries.reduce((s, [, w]) => s + w, 0);
    let r = rng() * total;
    for (const [k, w] of entries) { r -= w; if (r < 0) return k; }
    return entries[entries.length - 1][0];
  }

  function rollCampItem(rng, camp, tierWeights) {
    const kind = pickWeighted(rng, D.loot.kindWeights);
    if (kind === 'armor' && camp?.signature) {
      const S = D.signature;
      const useFam = rng() < S.familyChance;
      const usePiece = rng() < S.pieceChance;
      if (useFam || usePiece) {
        const fam = useFam ? camp.signature.family : ARMOR_FAMILY_KEYS[Math.floor(rng() * ARMOR_FAMILY_KEYS.length)];
        const piece = usePiece ? camp.signature.pieces[Math.floor(rng() * camp.signature.pieces.length)] : ARMOR_PIECES[Math.floor(rng() * ARMOR_PIECES.length)];
        return rollItem(rng, { base: `armor.${fam}.${piece}`, tierWeights });
      }
    }
    return rollItem(rng, { kind, tierWeights });
  }

  /** Rolled item descriptions for the `index`-th kill in a camp: role 'mob' or 'boss'. Pure and seeded. */
  function dropFor(c, role, index, opts = {}) {
    const camp = typeof c === 'string' ? byId.get(c) : c;
    const L = D.loot;
    const rng = mulberry32(((match.seed ^ L.seedXor) + num(camp) * 0x9e3779b1 + index * 0x85ebca6b + (role === 'boss' ? 0x51ed51ed : 0)) >>> 0);
    const tw = (w) => campTierWeights(w, camp.tier, opts.bandBoost ?? 0);
    if (role === 'mob') return rng() < L.mob.chance ? [rollCampItem(rng, camp, tw(L.mob.tierWeights))] : [];
    const items = [
      rollCampItem(rng, camp, tw(L.boss.common.tierWeights)),
      rollCampItem(rng, camp, tw(L.boss.uncommon.tierWeights)),
    ];
    if (rng() < Math.min(1, L.boss.chance + (opts.streakBonus ?? 0))) items.push(rollCampItem(rng, camp, tw(L.boss.tierWeights)));
    return items;
  }

  function drop(camp, alien, role, index, killerTeam = null, streakBonus = 0) {
    const inv = match.inventory;
    if (!inv) return;
    const cap = band.campMaxItems ?? Infinity;
    const left = cap - stats.campItems;
    if (left <= 0) return;
    let descs = dropFor(camp, role, index, { streakBonus, bandBoost: band.campTierBoost ?? 0 });
    if (!descs.length) return;
    if (descs.length > left) descs = descs.slice(0, left);
    stats.campItems += descs.length;
    if (killerTeam === 0 || killerTeam === 1) stats.campItemsByTeam[killerTeam] += descs.length;
    for (const d of descs) (role === 'boss' ? stats.bossDrops : stats.drops)[d.tier]++;
    // The boss's items lie in separate crates so a small pack still gets one; a mob's single item is its crate.
    descs.forEach((d, i) => {
      const a = i * 2.4;
      inv.spawnCrate({ x: alien.pos.x + Math.cos(a) * (i ? 1.6 : 0), z: alien.pos.z + Math.sin(a) * (i ? 1.6 : 0), items: [inv.newItem(d)], kind: 'crate', ttl: D.loot.ttl });
    });
  }

  // ---------------------------------------------------------------- reflect

  /** The reflect share of a camp boss right now (0 for anything else). */
  function reflectOf(boss) {
    if (!boss || boss.campRole !== 'boss') return 0;
    const camp = byId.get(boss.camp);
    return camp ? reflectFraction(aliveMobs(camp), camp.start, D.reflect.base) : 0;
  }

  /** Sends `amount` back at whoever or whatever dealt the damage (a pet, a turret, or the soldier), capped so it never kills. */
  function reflectBack(boss, amount, attacker, weapon) {
    const R = D.reflect;
    const cap = (hp, maxHp, mult = 1) => Math.min(amount, R.maxPerHit, maxHp * R.maxHpFrac, Math.max(0, (hp - 1) / mult));
    let dealt = 0, wanted = amount;
    if (weapon && typeof weapon === 'object' && match.entities.get(weapon.id) === weapon && weapon.hp > 0) {
      dealt = cap(weapon.hp, weapon.maxHp ?? weapon.hp);               // a pet (or other entity) that hit: it takes it
      if (dealt > 0) match.damageEntity(weapon, dealt, boss, boss);
    } else if (weapon && typeof weapon === 'object' && match.structures.get(weapon.id) === weapon && weapon.hp > 0) {
      dealt = cap(weapon.hp, weapon.maxHp);                             // a turret
      if (dealt > 0) match.damageStructure(weapon, dealt, null);
    } else if (attacker?.alive && attacker.role === 'soldier' && attacker.pos) {
      dealt = cap(attacker.hp, attacker.maxHp, Math.max(1, match.statsOf(attacker).dmgTaken ?? 1));
      if (dealt > 0) match.damagePlayer(attacker, dealt, null, 'reflect');
    } else return;
    if (dealt < wanted - 1e-9) stats.reflectCapped++;
    if (dealt > 0) { stats.reflected += dealt; stats.reflectHits++; }
  }

  // ---------------------------------------------------------------- life cycle

  function onBossHurt(boss, camp, attacker) {
    camp.bossHurtAt = match.time;
    boss.aggro = D.aggro.bossProvoked;
    boss.provoked = true; // awake for the retaliation leash (A.5)
    if (attacker?.alive && attacker.role === 'soldier') { boss.ai.rescanAt = 0; boss.ai.thinkAt = Math.min(boss.ai.thinkAt, match.time + 0.05); }
  }

  /** Leash, boss aggro, clearing and respawn. */
  function update() {
    const t = match.time;
    for (const camp of list) {
      if (camp.state === 'cleared') {
        if (t >= camp.respawnAt && !soldierNear(camp, D.respawnClear)) fill(camp);
        continue;
      }
      let engaged = false;
      for (const m of camp.mobs) {
        if (!m.alive) continue;
        const ai = m.ai;
        // A lured mob (N.5c) fought away from the boss is not "the camp's fight", and the Lure keeps its own leash (dropRange).
        if ((ai.tp || ai.ts) && !(m.lure && farFromBoss(camp, m.lure.by?.pos ?? m.pos))) engaged = true; // its fight is where the caster is
        if (!m.lure && ai.state !== 'return' && !retaliating(m) && (m.pos.x - camp.x) ** 2 + (m.pos.z - camp.z) ** 2 > D.leash.mob ** 2) sendHome(m);
      }
      if (engaged) camp.fightAt = t;
      const boss = camp.boss;
      if (boss?.alive) {
        if (boss.ai.state !== 'return' && !retaliating(boss) && (boss.pos.x - camp.x) ** 2 + (boss.pos.z - camp.z) ** 2 > D.leash.boss ** 2) sendHome(boss);
        const dead = camp.start - aliveMobs(camp);
        const half = camp.start > 0 && dead >= Math.ceil(camp.start * D.halfRing);
        const provoked = t - camp.bossHurtAt < D.provokeSeconds || (half && t - camp.fightAt < D.provokeSeconds);
        boss.aggro = provoked ? D.aggro.bossProvoked : D.aggro.bossZone;
        boss.provoked = provoked;
      }
    }
  }

  /** Is point `at` farther than the Lure's provokeRadius from its camp's boss (or the camp centre without one)? */
  function farFromBoss(camp, at) {
    const b = camp.boss?.alive ? camp.boss.pos : camp;
    return (at.x - b.x) ** 2 + (at.z - b.z) ** 2 > D.lure.provokeRadius ** 2;
  }

  /** A ring mob hit while not lured (N.5c): its ring mates within assist.radius join the fight on the attacker. */
  function assist(mob, attacker) {
    if (mob.lure || !attacker?.alive || attacker.role !== 'soldier') return;
    const camp = byId.get(mob.camp);
    if (!camp || (mob.pos.x - camp.x) ** 2 + (mob.pos.z - camp.z) ** 2 > D.assist.atRing ** 2) return;
    const R2 = D.assist.radius ** 2, t = match.time;
    if (D.assist.boss && camp.boss?.alive && camp.boss.ai.state !== 'return') onBossHurt(camp.boss, camp, attacker);
    for (const m of camp.mobs) {
      if (m === mob || !m.alive || m.lure || m.ai.tp || m.ai.ts || m.ai.state === 'return') continue;
      if ((m.pos.x - mob.pos.x) ** 2 + (m.pos.z - mob.pos.z) ** 2 > R2) continue;
      m.ai.tp = attacker; m.ai.ts = null; m.ai.state = 'chase'; m.ai.thinkAt = t + D.assist.delay; m.ai.rescanAt = t + D.assist.delay + D.assist.hold;
      stats.assists++;
    }
  }

  /** Is camp creature a chasing a shooter past the camp leash (A.5 retaliation)? */
  const retaliating = (a) => !!a.retalBy && !!match.aliens?.retaliating?.(a);

  function sendHome(a) {
    a.ai.tp = null; a.ai.ts = null; a.ai.state = 'return'; a.ai.thinkAt = match.time;
  }

  function soldierNear(camp, r) {
    for (const p of match.players.values()) {
      if (p.alive && p.role === 'soldier' && p.pos && (p.pos.x - camp.x) ** 2 + (p.pos.z - camp.z) ** 2 < r * r) return true;
    }
    return false;
  }

  function teamOf(k) {
    if (!k) return null;
    if (k.team === 0 || k.team === 1) return k.team;
    if (k.owner != null) return match.players.get(k.owner)?.team ?? null;
    return null;
  }

  function checkCleared(camp, killer) {
    if (camp.state === 'cleared' || camp.boss?.alive || aliveMobs(camp) > 0) return;
    camp.state = 'cleared';
    camp.respawnAt = match.time + D.respawnSeconds;
    stats.cleared++;
    const kt = teamOf(killer) ?? camp.lastKillerTeam ?? null;
    if (kt === 0 || kt === 1) {
      stats.clearsByTeam[kt]++;
      if (camp.streakTeam === kt) camp.streak++;
      else { camp.streakTeam = kt; camp.streak = 1; }
    }
  }

  // ---------------------------------------------------------------- setup

  if (enabled) {
    const sites = campSites(match.map, match.terrain);
    for (const s of sites) {
      const camp = { ...s, gen: 0, state: 'alive', boss: null, mobs: new Set(), start: 0, respawnAt: null, kills: 0, fightAt: -1e9, bossHurtAt: -1e9,
        streakTeam: null, streak: 0, lastKillerTeam: null,
        // The retaliation leash's group (A.5, alien-brain.js retaliate): home is the camp centre, the leash the camp's.
        packKind: 'camp', members: new Set(), retal: null, retalRules: D.retaliate, leashOf: (a) => (a.campRole === 'boss' ? D.leash.boss : D.leash.mob) };
      byId.set(camp.id, camp);
      list.push(camp);
    }
    match.map.camps = sites;
    for (const camp of list) fill(camp);
  }

  const api = {
    list: () => list.map(view),
    byId: (id) => (byId.has(id) ? view(byId.get(id)) : null),
    reflectOf,
    nearest(pos, team = null) {
      let best = null, bd = Infinity;
      for (const camp of list) {
        if (camp.state !== 'alive') continue;
        const d = Math.hypot(camp.x - pos.x, camp.z - pos.z) - (camp.side === team ? 0.5 : 0); // ties lean to the asker's own half
        if (d < bd) { best = camp; bd = d; }
      }
      return best ? view(best) : null;
    },
    dropFor,
    stats,
    get sites() { return list; },
  };
  match.camps = api;

  let acc = 0;
  return {
    id: 'camps',
    observe: true, // spectators see it (index.js)

    tick(dt) {
      if (match.over || !list.length) return;
      acc += dt;
      if (acc < D.tickEvery) return;
      acc = 0;
      update();
    },

    modifyEntityDamage(dmg, e, attacker, weapon) {
      if (D.evade && e.camp && e.alive && e.ai?.state === 'return' && !e.lure && !retaliating(e)) { stats.evaded++; return 0; } // walking home: no hits
      if (e.campRole === 'mob' && e.alive && dmg > 0) { if (dmg < e.hp) assist(e, attacker); return dmg; } // a one-shot kill calls no one
      if (e.campRole !== 'boss' || !e.alive) return dmg;
      const camp = byId.get(e.camp);
      if (!camp) return dmg;
      onBossHurt(e, camp, attacker);
      const frac = reflectFraction(aliveMobs(camp), camp.start, D.reflect.base);
      if (frac > 0) reflectBack(e, dmg * frac, attacker, weapon);
      return dmg;
    },

    onAlienKilled(alien, killer) {
      const camp = alien.camp ? byId.get(alien.camp) : null;
      if (!camp) return;
      const kt = teamOf(killer);
      if (kt !== null) camp.lastKillerTeam = kt;
      if (alien.campRole === 'boss') {
        stats.bossKills++;
        const streakSteps = (kt !== null && camp.streakTeam === kt) ? Math.min(D.streak.maxSteps, camp.streak) : 0;
        drop(camp, alien, 'boss', camp.gen, kt, streakSteps * D.streak.step);
        match.broadcast({ t: 'note', m: `${ALIENS[D.boss].name} is slain!` });
      } else {
        stats.mobKills++;
        const dead = camp.start - aliveMobs(camp);
        if (dead === 1 && !camp.boss?.ai?.tp) stats.pulls++;
        drop(camp, alien, 'mob', camp.kills++, kt, 0);
        // A lured mob killed away from the boss does not provoke it (N.5c): pulling it out is the point of the Lure.
        const quiet = alien.lure && farFromBoss(camp, alien.pos);
        if (quiet) stats.quietKills++;
        else {
          camp.fightAt = match.time;
          if (camp.boss?.alive && dead >= Math.ceil(camp.start * D.halfRing)) { camp.boss.aggro = D.aggro.bossProvoked; camp.boss.ai.rescanAt = 0; camp.boss.ai.thinkAt = match.time; }
        }
      }
      checkCleared(camp, killer);
      send(camp);
    },

    // Camps are the item source, not the alien XP source (DESIGN §17.12): a camp kill gives CAMPS.axp x its XP (0).
    alienXp(xp, alien) { return alien?.camp ? xp * D.axp : xp; },

    welcome() {
      if (!list.length) return undefined;
      return {
        camps: list.map((c) => ({
          id: c.id, x: r1(c.x), z: r1(c.z), side: c.side, kind: c.kind,
          tier: c.tier, sig: c.signature, ...row(c),
        })),
      };
    },
  };
}
