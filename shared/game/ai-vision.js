// The AI under the fog of war (B.3, DESIGN §17.13): a team's memory of what it has seen (TeamIntel), the placement
// score of a Scout Beacon spot, and the purpose points a team wants vision on. No rule here reads hidden enemy state:
// every enemy fact enters through match.vision (canSee / visibleTo / detected), the same fog people live under; the map
// shape (strongholds, wells, camp and nest sites, outposts) is always known. Numbers: ai-vision-data.js.
//
// intelOf(match, team) → TeamIntel (made on first use, one per team per match):
//   ensure()                         refresh the memory if it is older than AI_VISION.memory.refresh
//   sees(obj)                        the team sees obj now (match.vision.canSee; true with the fog off)
//   structures() → [entry]           remembered enemy structures { id, type, x, z, at } (ghosts until their spot is seen)
//   structure(id) → entry | null, conf(entry, kind) → 0..1 (1 = seen now, falling to 0 over decay[kind] s)
//   soldiers() → [entry]             enemy soldiers seen in the last decay.soldier s { id, x, z, at }
//   beacons() → [entry]              enemy Scout Beacons found in the last decay.beacon s { id, x, z, at }
//   camp(c) → { state, boss, mobs }  what the team believes of a Brood camp (seen now: the truth; else remembered or assumed)
//   looked(x, z) → time              when the spot was last in vision (memory of structure spots), -Infinity if never

import { AI_VISION as AV } from './ai-vision-data.js';
import { STRUCTURES } from './data.js';
import { SCOUT, VISION } from './vision-data.js';
import { onLanes } from './lanes.js';
import { LANES } from './lanes-data.js';

const MEM = AV.memory;
const intels = new WeakMap();

export function intelOf(m, team) {
  let pair = intels.get(m);
  if (!pair) { pair = [null, null]; intels.set(m, pair); }
  if (!pair[team]) pair[team] = new TeamIntel(m, team);
  return pair[team];
}

export class TeamIntel {
  constructor(m, team) {
    this.m = m;
    this.team = team;
    this.at = -Infinity;
    this.structs = new Map();   // enemy structure id → { id, type, x, z, at }
    this.foes = new Map();      // enemy player id → { id, x, z, at }
    this.found = new Map();     // enemy beacon id → { id, x, z, at }
    this.camps = new Map();     // camp id → { state, boss, mobs, at }
    this.stats = { looks: 0, sightings: 0, ghostsCleared: 0 };
    this.seeded = false;
    this.searched = new Set();  // indexes of AI_VISION.commander.search.shares the team has looked at
  }

  sees(obj) { return (!this.m.vision || this.m.vision.canSee(this.team, obj)) && !this.m.abilities?.isCloaked?.(obj); }
  visible(x, z, pad = 0) { return !this.m.vision || this.m.vision.visibleTo(this.team, x, z, pad); }

  ensure() { if (this.m.time - this.at >= MEM.refresh) this.update(); return this; }

  update() {
    const m = this.m, team = this.team, now = m.time;
    if (!m.vision) return; // the match is still being built: nothing is seen yet (it would count as everything seen)
    this.at = now;
    this.stats.looks++;
    if (!this.seeded) { // the enemy stronghold is known from the start only when the match says so (U.4: else it is discovered like the rest)
      this.seeded = true;
      const e = m.teams[1 - team]?.stronghold;
      if (e && (!m.vision?.discoverOn || VISION.discover.knownEnemyStronghold)) this.structs.set(e.id, { id: e.id, type: 'stronghold', x: e.x, z: e.z, at: -Infinity });
    }
    for (const s of m.structures.values()) {
      if (s.team === team || s.hp <= 0 || !this.sees(s)) continue;
      const e = this.structs.get(s.id);
      if (!e || e.at < now) this.stats.sightings++;
      this.structs.set(s.id, { id: s.id, type: s.type, x: s.x, z: s.z, at: now });
    }
    for (const [id, e] of this.structs) {
      if (m.structures.has(id) && m.structures.get(id).hp > 0) continue;
      if (this.visible(e.x, e.z, STRUCTURES[e.type]?.radius ?? 0)) { this.structs.delete(id); this.stats.ghostsCleared++; }
    }
    for (const q of m.players.values()) {
      if (q.team === team || q.role !== 'soldier') continue;
      if (!q.alive) { this.foes.delete(q.id); continue; } // deaths are told to everyone (`die`)
      if (this.sees(q)) this.foes.set(q.id, { id: q.id, x: q.pos.x, z: q.pos.z, at: now });
    }
    for (const [id, e] of this.foes) if (now - e.at > MEM.decay.soldier || !m.players.has(id)) this.foes.delete(id);
    if (m.vision) {
      for (const b of m.vision.detected(team)) this.found.set(b.id, { id: b.id, x: b.pos.x, z: b.pos.z, at: now });
      for (const [id, e] of this.found) {
        const gone = !m.vision.beaconById(id) && this.visible(e.x, e.z, MEM.look);
        if (gone || now - e.at > MEM.decay.beacon) this.found.delete(id);
      }
    }
    if (!this.enemyBase()) for (let i = 0; i < this.searchShares().length; i++) {
      const q = this.searchAt(i);
      if (this.visible(q.x, q.z, AV.commander.search.look)) this.searched.add(i);
    }
    for (const c of m.camps?.list?.() ?? []) {
      if (this.visible(c.x, c.z, MEM.look)) this.camps.set(c.id, { state: c.state, boss: !!c.boss, mobs: c.mobs?.length ?? 0, at: now });
    }
  }

  conf(entry, kind = 'structure') {
    if (!entry) return 0;
    const age = this.m.time - entry.at;
    return age <= 0 ? 1 : Math.max(0, 1 - age / (MEM.decay[kind] ?? MEM.decay.structure));
  }

  /** The enemy stronghold as the team knows it ({ id, x, z, ... }), or null while it is undiscovered (U.4). */
  enemyBase() {
    for (const e of this.ensure().structs.values()) if (e.type === 'stronghold') return e;
    return null;
  }

  /** While the enemy stronghold is unknown: the next point to search ({ x, z }), else null. */
  searchPoint() {
    this.ensure();
    if (this.enemyBase()) return null;
    const sh = this.searchShares(), i = sh.findIndex((_, k) => !this.searched.has(k));
    return this.searchAt(i < 0 ? sh.length - 1 : i);
  }

  /** Where the enemy base must lie: the stronghold as known, else the last search point (the far keep on a lane map). */
  farBase() { return this.enemyBase() ?? this.searchAt(this.searchShares().length - 1); }

  /** The shares of the way to the far side that the search walks (AI_VISION.commander.search). */
  searchShares() { return this.m.map.lanes ? AV.commander.search.laneShares : AV.commander.search.shares; }

  /** Search point i: its share of the way to the far side, pulled onto a lane on a lane map. */
  searchAt(i) {
    this.searchPts ??= this.searchShares().map((f) => onLanes(this.m.map, lanePoint(laneOf(this.m, this.team), f), LANES.goalMargin)); // the bases never move
    return this.searchPts[i];
  }

  structures() { return [...this.ensure().structs.values()]; }
  structure(id) { return this.ensure().structs.get(id) ?? null; }
  soldiers() { return [...this.ensure().foes.values()]; }
  beacons() { return [...this.ensure().found.values()]; }

  camp(c) {
    if (this.visible(c.x, c.z, MEM.look)) return { state: c.state, boss: !!c.boss, mobs: c.mobs?.length ?? 0 };
    const r = this.camps.get(c.id);
    if (!r || (r.state !== 'alive' && this.m.time - r.at > MEM.decay.camp)) return { state: 'alive', boss: true, mobs: r?.mobs || MEM.campMobs };
    return { state: r.state, boss: r.boss, mobs: r.mobs };
  }
}

/** Does `team` know the location (a discovered camp, nest, field, seam, well or outpost)? True with the exploration off. */
export const knows = (m, team, kind, id) => !m.vision?.knows || m.vision.knows(team, kind, id);

// ---------------------------------------------------------------- Scout Beacon spots

/** The two strongholds' line (the main lane) for a team: { home, enemy, dx, dz, len } (unit direction dx, dz). */
export function laneOf(m, team) {
  const home = m.teams[team].stronghold ?? m.map.bases[team], enemy = m.teams[1 - team].stronghold ?? m.map.bases[1 - team];
  const len = Math.hypot(enemy.x - home.x, enemy.z - home.z) || 1;
  return { home, enemy, dx: (enemy.x - home.x) / len, dz: (enemy.z - home.z) / len, len };
}

/** Distance from (x, z) to the segment between the strongholds. */
export function laneDist(L, x, z) {
  const t = Math.max(0, Math.min(L.len, (x - L.home.x) * L.dx + (z - L.home.z) * L.dz));
  return Math.hypot(L.home.x + L.dx * t - x, L.home.z + L.dz * t - z);
}

/** A point at share f along the lane, `side` shares of its length off to the side (+ right, - left). */
export function lanePoint(L, f, side = 0) {
  return { x: L.home.x + L.dx * L.len * f - L.dz * L.len * side, z: L.home.z + L.dz * L.len * f + L.dx * L.len * side };
}

/** Points a team wants vision on: [{ x, z, kind }] (approaches, the two flanks, its own-half camp sites, the wave rally). */
export function purposes(m, team, C = AV) {
  const L = laneOf(m, team), out = [];
  for (const [f, side] of C.bot.approach) out.push({ ...lanePoint(L, f, side), kind: 'approach' });
  for (const s of [-1, 1]) out.push({ ...lanePoint(L, C.commander.flankAt, s * C.commander.flankSide), kind: s < 0 ? 'left' : 'right' });
  for (const c of m.camps?.list?.() ?? []) {
    if (c.side !== team) continue;
    const l = Math.hypot(L.home.x - c.x, L.home.z - c.z) || 1, k = C.bot.campStand / l; // short of the camp, out of its mobs' reach
    out.push({ x: c.x + (L.home.x - c.x) * k, z: c.z + (L.home.z - c.z) * k, kind: 'camp' });
  }
  const rally = m.teams[team].ai?.wave?.rally;
  if (rally) out.push({ x: rally.x, z: rally.z, kind: 'rally' });
  // Lane maps: a point up in the highland is pulled down onto the nearest lane (bots cannot climb there).
  return m.map?.lanes ? out.map((q) => ({ ...q, ...onLanes(m.map, q, C.bot.laneMargin) })) : out;
}

/** Is a purpose point already covered by one of the team's beacons? */
export const covered = (own, x, z, r = AV.bot.covered) => own.some((b) => Math.hypot(b.x - x, b.z - z) < r);

/**
 * The placement score of a beacon at (x, z) for `team` (higher is better; see AI_VISION.score): hidden (a hollow, solids
 * next to it), away from the lane and from remembered enemy turrets and soldiers, giving new vision, near its purpose and
 * spread from the team's other beacons. intel: the team's TeamIntel; own: [{ x, z }] the team's beacons.
 */
export function spotScore(m, team, x, z, { purpose = null, intel = intelOf(m, team), own = [], lane = laneOf(m, team) } = {}, C = AV) {
  const S = C.score, h = m.terrain.heightAt(x, z);
  let mean = 0;
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; mean += m.terrain.heightAt(x + Math.sin(a) * S.ring, z + Math.cos(a) * S.ring); }
  mean /= 8;
  let score = h < mean ? Math.min(S.lowMax, (mean - h) * S.low) : -(h - mean) * S.high;
  let solids = 0;
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4, sx = x + Math.sin(a) * S.solidR, sz = z + Math.cos(a) * S.solidR;
    if (m.colliders.pointBlocked(sx, m.terrain.heightAt(sx, sz) + 0.6, sz)) solids++;
  }
  score += Math.min(S.solidMax, solids * S.solid);
  const ld = laneDist(lane, x, z);
  if (ld < S.lane) score -= (S.lane - ld) * S.lanePer;
  for (const e of intel.structures()) {
    const tu = STRUCTURES[e.type]?.turret;
    if (!tu) continue;
    const reach = tu.range + S.turret, d = Math.hypot(e.x - x, e.z - z);
    if (d < reach) score -= (reach - d) * S.turretPer;
  }
  for (const e of intel.soldiers()) if (Math.hypot(e.x - x, e.z - z) < S.enemy) score -= S.enemyPen;
  for (const c of m.camps?.list?.() ?? []) if (Math.hypot(c.x - x, c.z - z) < S.camp) score -= S.campPen; // its mobs would pull the planter in
  let fresh = 0;
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4 + 0.39;
    if (!intel.visible(x + Math.sin(a) * S.freshR, z + Math.cos(a) * S.freshR)) fresh++;
  }
  score += (fresh / 8) * S.fresh;
  if (purpose) score -= Math.hypot(purpose.x - x, purpose.z - z) * S.purpose;
  for (const b of own) { const d = Math.hypot(b.x - x, b.z - z); if (d < S.spread) score -= S.spreadPen * (1 - d / S.spread); }
  return score;
}

/** The quality bucket of a score: 'good' | 'fair' | 'poor'. */
export const quality = (s, Q = AV.bot.quality) => (s >= Q.good ? 'good' : s >= Q.fair ? 'fair' : 'poor');

/**
 * The best spot to plant near `purpose` for player p: { x, z, score } or null. rng: a seeded generator (determinism);
 * plantError(x, z): the vision system's refusal (null = allowed).
 */
export function bestSpot(m, p, purpose, rng, plantError, C = AV) {
  const intel = intelOf(m, p.team), lane = laneOf(m, p.team);
  const own = (m.vision?.beacons(p.team) ?? []).map((b) => ({ x: b.x, z: b.z }));
  let best = null;
  for (let i = 0; i < C.bot.samples; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * C.bot.sampleR;
    const x = purpose.x + Math.sin(a) * r, z = purpose.z + Math.cos(a) * r;
    if (plantError(x, z)) continue;
    if (m.terrain.walkable && !m.terrain.walkable(x, z, C.bot.laneMargin)) continue; // lane maps: not up the cliffs
    const score = spotScore(m, p.team, x, z, { purpose, intel, own, lane }, C);
    if (!best || score > best.score) best = { x, z, score };
  }
  return best && best.score >= C.bot.minScore ? best : null;
}

/** Charges a bot buys at spawn: its team's cap, its credits and whether it is a flank scout decide. */
export function botBuyCount(credits, { scout = false, teamHas = 0 } = {}, C = AV, cost = SCOUT.cost) {
  if (teamHas >= C.bot.teamCap) return 0;
  const reserve = scout ? C.bot.scoutReserve : C.bot.reserve, want = Math.min(scout ? C.bot.scoutBuy : C.bot.buy, C.bot.teamCap - teamHas);
  return Math.max(0, Math.min(want, Math.floor((credits - reserve) / cost)));
}
