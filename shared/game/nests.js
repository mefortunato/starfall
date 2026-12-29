// Alien nests on the map (DESIGN §7.2, contract-aliens): pure data and placement helpers.
//
// 7 sites: 4 'home' (2 near each base, outside its territory, mirrored through the centre), 2 'flank'
// (a mirrored pair) and 1 'lair' at the centre. Sites are laid out in the map's own (u, v) frame like the
// flux wells, then nudged to dry ground if needed. Placement is deterministic from the seed's stream
// (the same mulberry32 generateMap uses, drawn after the wells so well positions never change).

import { SEA_LEVEL } from '../constants.js';
import { Terrain } from '../terrain.js';
import { terrainOpts, onLanes, walkableOn, reservedSites, laneCandidates, laneCentreDist, supplySites } from './lanes.js';
import { LANES } from './lanes-data.js';

export const NESTS = {
  regrowSeconds: 180,
  // Base layout for team 0's half in the (u, v) frame (u < 0 is team 0's side); team 1 gets the mirror.
  home: [[-255, 100], [-300, -115]],
  flank: [[-110, -175]],           // mirrored to (110, 175)
  lair: [0, 0],
  jitter: { u: 14, v: 14 },        // random offset drawn from the seed per site
  // Flat added to map.flats for each kind (a clearing around the nest).
  flat: {
    home: { radius: 11, blend: 14 },
    flank: { radius: 13, blend: 16 },
    lair: { radius: 17, blend: 20 },
  },
  radius: { home: 11, flank: 13, lair: 17 }, // the nest's own radius (where its pack lives)
  minAboveSea: 1.5,
  maxGround: 30,
  // Placement limits (metres).
  place: {
    baseMin: 100,      // from a stronghold: outside its territory (75) with margin
    baseMax: 190,      // home nests only: they stay close to their base
    wellMin: 40,
    nestMin: 60,
    supplyMin: 28,
    edgeMargin: 60,    // from the arena edge
    maxSlope: 10,      // height spread over the clearing
    step: 6, maxRadius: 72, angles: 12,
  },
  // ---- One-soldier nests (N.5c, DESIGN §17.12). Kinds without an entry (the centre lair) keep the old rules.
  // Pack aggro (m to the target's edge) of home and flank packs: short like a camp ring, so one member can be pulled.
  aggro: {
    home: { skitter: 14, spitter: 20, carapace: 12 },
    flank: { skitter: 14, spitter: 20, carapace: 12 },
  },
  // Call for help, gated: a hit (or lured) pack member calls only the idle members within `radius` m of the fight (the
  // hit member's position `delay` s later). A soldier within the nest radius + `enter` m wakes the whole pack and the
  // Broodmother (its aggro); damage to the Broodmother wakes the pack within `coreRadius` (as before the change), at most every `every` s. A called member keeps its target `hold` s (its own aggro is short).
  call: {
    home: { radius: 5, delay: 1.2, enter: 0, coreRadius: 14, every: 6, hold: 2.5 },
    flank: { radius: 5, delay: 1.2, enter: 0, coreRadius: 14, every: 6, hold: 2.5 },
  },
  // Pack toughness per kind (N.5c): hp and damage multipliers on top of the threat scale for pack members (the Broodmother
  // too). Flank Vey hit harder (DESIGN §17.12; measured with tools/solo-clear.mjs).
  scale: { flank: { hp: 1, dmg: 1 } },
  lure: ['home', 'flank'],         // nest kinds whose pack members (not the Broodmother) can be lured (camps-data.js lure)
  // Team alien XP of a nest kill (pack member, regrown pack, Broodmother) x this; raiders without a nest keep x1.
  axpMul: { home: 1.6, flank: 2.4, lair: 1.15 },
  // Item loot: a token share (camps are the item source). Per kill a chance at one item; the core is the Broodmother.
  // Tiers: home mostly 1-2, flank 2-3 (more Tier 3 from `late.threat`). The lair keeps the Tyrant's own drop (TYRANT.loot).
  loot: {
    seedXor: 0x4e57100,
    ttl: 240,
    home: {
      member: { chance: 0.04, tierWeights: [70, 30, 0, 0, 0] },
      core: { chance: 0.5, tierWeights: [45, 55, 0, 0, 0] },
    },
    flank: {
      member: { chance: 0.05, tierWeights: [0, 75, 25, 0, 0] },
      core: { chance: 0.8, tierWeights: [0, 50, 50, 0, 0] },
      late: { threat: 4, member: [0, 60, 40, 0, 0], core: [0, 30, 65, 5, 0] },
    },
  },
  // Pack tables. count = base + floor(perThreat * (threat - 1)), capped by max; an entry applies from minThreat.
  packs: {
    home: [
      { type: 'broodmother', base: 1 },
      { type: 'skitter', base: 3, perThreat: 0.5, max: 6 },
      { type: 'spitter', base: 1, perThreat: 0.34, max: 3, minThreat: 2 },
    ],
    flank: [
      { type: 'broodmother', base: 1 },
      { type: 'skitter', base: 4, perThreat: 0.7, max: 9 },
      { type: 'spitter', base: 2, perThreat: 0.5, max: 5 },
      { type: 'carapace', base: 1, perThreat: 0.34, max: 3, minThreat: 4 },
    ],
    lair: [
      { type: 'tyrant', base: 1 },
      { type: 'broodmother', base: 1 },
      { type: 'skitter', base: 6, perThreat: 0.8, max: 12 },
      { type: 'spitter', base: 3, perThreat: 0.5, max: 6 },
      { type: 'carapace', base: 2, perThreat: 0.5, max: 5, minThreat: 2 },
    ],
  },
};

/** Pack composition [{ type, count }] of a nest kind at a threat level (1 = start of the match). */
export function nestPack(kind, threat = 1) {
  const table = NESTS.packs[kind];
  if (!table) return [];
  const t = Math.max(1, Math.floor(Number.isFinite(threat) ? threat : 1));
  const out = [];
  for (const e of table) {
    if (e.minThreat && t < e.minThreat) continue;
    let count = e.base + Math.floor((e.perThreat || 0) * (t - 1));
    if (e.max != null) count = Math.min(count, e.max);
    if (count > 0) out.push({ type: e.type, count });
  }
  return out;
}

/** Flats (flattened clearings) for a list of nests, for map.flats. */
export function nestFlats(nests) {
  return nests.map((n) => ({
    id: `nest${n.id}`, x: n.x, z: n.z, ...NESTS.flat[n.kind],
    minAboveSea: NESTS.minAboveSea, maxGround: NESTS.maxGround,
  }));
}

/**
 * The 7 nest sites for a map that has bases, wells, angle, radius, flats and seed (nests not yet added).
 * rng: the generateMap stream, already advanced past the wells.
 * Order: n0,n1 home of team 0; n2,n3 their mirrors (team 1); n4,n5 flank pair; n6 lair.
 */
export function generateNests(map, rng) {
  const P = NESTS.place;
  const cu = Math.cos(map.angle), su = Math.sin(map.angle);
  const toWorld = (u, v) => ({ x: u * cu - v * su, z: u * su + v * cu });
  const terrain = new Terrain(map.seed, terrainOpts(map));
  const supply = [];
  for (const s of supplySites(map)) {
    const a = toWorld(s.u, s.v);
    supply.push(a, { x: -a.x, z: -a.z });
  }
  const placed = [];
  const far = (p, list, d) => list.every((q) => Math.hypot(p.x - q.x, p.z - q.z) >= d);
  const reserved = reservedSites(map); // lane maps: the lane fields' clearings stay free
  const room = (kind) => NESTS.flat[kind].radius + 3; // lane maps: m of walkable ground to spare around a nest

  const dryOk = (p, kind) => {
    const r = NESTS.flat[kind].radius + 2;
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < 9; k++) {
      const a = k * Math.PI * 2 / 8;
      const rr = k === 8 ? 0 : r;
      const h = terrain.heightAt(p.x + Math.cos(a) * rr, p.z + Math.sin(a) * rr);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    return lo >= SEA_LEVEL + NESTS.minAboveSea && hi - lo <= P.maxSlope;
  };
  // The rules no pass drops: the arena, dry walkable ground, outside the keeps, apart from the other nests.
  const basic = (p, kind) => Math.hypot(p.x, p.z) <= map.radius - P.edgeMargin && dryOk(p, kind) && walkableOn(map, p.x, p.z, room(kind))
    && (kind === 'lair' || Math.min(...map.bases.map((b) => Math.hypot(p.x - b.x, p.z - b.z))) >= P.baseMin) && far(p, placed, P.nestMin);
  // relaxed (lane maps, last resort): only the arena, dry ground, the cliffs, the fields, the bases, the wells (closer), the
  // other nests and (not when relaxed is 'anyLane') a nearer lane centre line count.
  const valid = (pts, kind, relaxed = false) => pts.every((p) => {
    if (Math.hypot(p.x, p.z) > map.radius - P.edgeMargin) return false;
    if (!dryOk(p, kind)) return false;
    if (!walkableOn(map, p.x, p.z, room(kind))) return false;
    if (!far(p, reserved, LANES.place.nests.reserved)) return false;
    if (kind !== 'lair' && relaxed !== 'anyLane' && laneCentreDist(map, p.x, p.z) < (relaxed ? LANES.place.nests.laneHard : LANES.place.nests.laneClear)) return false;
    if (kind !== 'lair') {
      const db = Math.min(...map.bases.map((b) => Math.hypot(p.x - b.x, p.z - b.z)));
      if (db < P.baseMin || (!relaxed && kind === 'home' && db > (map.lanes ? LANES.place.nests.baseMax : P.baseMax))) return false;
    }
    return far(p, map.wells, relaxed ? LANES.place.nests.wellHard : P.wellMin) && (relaxed || far(p, supply, P.supplyMin)) && far(p, placed, P.nestMin);
  });

  // Offsets to try: none first, then rings outwards.
  const offsets = [[0, 0]];
  for (let r = P.step; r <= P.maxRadius; r += P.step) {
    for (let i = 0; i < P.angles; i++) {
      const a = (i / P.angles) * Math.PI * 2;
      offsets.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
  }

  // Resolve one layout point (and its point reflection when `mirror`) to world points; the pair shares one offset.
  const resolve = (u0, v0, kind, mirror) => {
    const ju = (rng() - 0.5) * 2 * NESTS.jitter.u, jv = (rng() - 0.5) * 2 * NESTS.jitter.v;
    // A lane map pulls the layout point onto walkable ground first (offsets are isotropic, so they apply in world space).
    const o = map.lanes ? onLanes(map, toWorld(u0 + ju, v0 + jv), room(kind)) : null;
    const at = (du, dv) => {
      let a;
      if (o) { const d = toWorld(du, dv); a = { x: o.x + d.x, z: o.z + d.z }; } else a = toWorld(u0 + ju + du, v0 + jv + dv);
      return mirror ? [a, { x: -a.x, z: -a.z }] : [a];
    };
    for (const [du, dv] of offsets) {
      const pts = at(du, dv);
      if (mirror && Math.hypot(pts[0].x - pts[1].x, pts[0].z - pts[1].z) < P.nestMin) continue;
      if (valid(pts, kind)) return pts;
    }
    // A lane map with no valid ground near the layout point: the nearest valid point along the lanes.
    // A last pass keeps only the hard rules.
    const cands = o ? laneCandidates(map, o) : [];
    const pair = (c) => (mirror ? [c, { x: -c.x, z: -c.z }] : [c]);
    const apart = (pts) => !mirror || Math.hypot(pts[0].x - pts[1].x, pts[0].z - pts[1].z) >= P.nestMin;
    for (const relaxed of [false, true, 'anyLane']) { // 'anyLane': relaxed, and on a lane's centre line if it must
      for (const c of cands) {
        const pts = pair(c);
        if (apart(pts) && valid(pts, kind, relaxed)) return pts;
      }
    }
    // Rare (about 1 lane map in 1000): no lane point fits. Try the ground around each lane point (the pockets' rims, the
    // wide clearings), still with the hard rules; then the spot that keeps farthest from the Control Fields' clearings, so a
    // nest never sits on a field (the layout point below may lie in a field's clearing).
    if (cands.length) {
      const near = offsets.filter(([du, dv]) => Math.hypot(du, dv) <= LANES.place.nests.spread);
      const spread = cands.flatMap((c) => near.map(([dx, dz]) => ({ x: c.x + dx, z: c.z + dz })));
      for (const c of spread) {
        const pts = pair(c);
        if (apart(pts) && valid(pts, kind, 'anyLane')) return pts;
      }
      let best = null, bestGap = -Infinity;
      for (const c of spread) {
        const pts = pair(c);
        if (!apart(pts) || !pts.every((p) => basic(p, kind))) continue;
        const gap = Math.min(...pts.flatMap((p) => reserved.map((q) => Math.hypot(p.x - q.x, p.z - q.z))));
        if (gap > bestGap) { best = pts; bestGap = gap; }
      }
      if (best) return best;
    }
    return at(0, 0); // nothing valid nearby: keep the layout point (its flat lifts it out of the sea)
  };

  const out = [];
  const push = (p, kind, side) => out.push({ id: `n${out.length}`, x: p.x, z: p.z, kind, side, radius: NESTS.radius[kind] });
  // The point of a mirrored pair on team 0's side (u < 0).
  const team0Half = (pair) => (pair[0].x * cu + pair[0].z * su <= 0 ? pair[0] : pair[1]);

  const layout = map.lanes?.nestSites ?? NESTS; // a lane layout may name its own nest sites
  const homes = [];
  for (const [u, v] of layout.home) {
    const pair = resolve(u, v, 'home', true);
    placed.push(...pair);
    homes.push(team0Half(pair));
  }
  for (const p of homes) push(p, 'home', 0);
  for (const p of homes) push({ x: -p.x, z: -p.z }, 'home', 1);
  for (const [u, v] of layout.flank) {
    const pair = resolve(u, v, 'flank', true);
    placed.push(...pair);
    const p = team0Half(pair);
    push(p, 'flank', 0);
    push({ x: -p.x, z: -p.z }, 'flank', 1);
  }
  const [lu, lv] = layout.lair;
  push(resolve(lu, lv, 'lair', false)[0], 'lair', null);
  return out;
}
