// Alien nests on the map (DESIGN §7.2, contract-aliens): pure data and placement helpers.
//
// 7 sites: 4 'home' (2 near each base, outside its territory, mirrored through the centre), 2 'flank'
// (a mirrored pair) and 1 'lair' at the centre. Sites are laid out in the map's own (u, v) frame like the
// flux wells, then nudged to dry ground if needed. Placement is deterministic from the seed's stream
// (the same mulberry32 generateMap uses, drawn after the wells so well positions never change).

import { SEA_LEVEL } from '../constants.js';
import { Terrain } from '../terrain.js';
import { SUPPLY_SITES } from './loot-data.js';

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
  const terrain = new Terrain(map.seed, { flats: map.flats, arena: { radius: map.radius } });
  const supply = [];
  for (const s of SUPPLY_SITES) {
    const a = toWorld(s.u, s.v);
    supply.push(a, { x: -a.x, z: -a.z });
  }
  const placed = [];
  const far = (p, list, d) => list.every((q) => Math.hypot(p.x - q.x, p.z - q.z) >= d);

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
  const valid = (pts, kind) => pts.every((p) => {
    if (Math.hypot(p.x, p.z) > map.radius - P.edgeMargin) return false;
    if (!dryOk(p, kind)) return false;
    if (kind !== 'lair') {
      const db = Math.min(...map.bases.map((b) => Math.hypot(p.x - b.x, p.z - b.z)));
      if (db < P.baseMin || (kind === 'home' && db > P.baseMax)) return false;
    }
    return far(p, map.wells, P.wellMin) && far(p, supply, P.supplyMin) && far(p, placed, P.nestMin);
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
    const at = (du, dv) => {
      const a = toWorld(u0 + ju + du, v0 + jv + dv);
      return mirror ? [a, { x: -a.x, z: -a.z }] : [a];
    };
    for (const [du, dv] of offsets) {
      const pts = at(du, dv);
      if (mirror && Math.hypot(pts[0].x - pts[1].x, pts[0].z - pts[1].z) < P.nestMin) continue;
      if (valid(pts, kind)) return pts;
    }
    return at(0, 0); // nothing valid nearby: keep the layout point (its flat lifts it out of the sea)
  };

  const out = [];
  const push = (p, kind, side) => out.push({ id: `n${out.length}`, x: p.x, z: p.z, kind, side, radius: NESTS.radius[kind] });
  // The point of a mirrored pair on team 0's side (u < 0).
  const team0Half = (pair) => (pair[0].x * cu + pair[0].z * su <= 0 ? pair[0] : pair[1]);

  const homes = [];
  for (const [u, v] of NESTS.home) {
    const pair = resolve(u, v, 'home', true);
    placed.push(...pair);
    homes.push(team0Half(pair));
  }
  for (const p of homes) push(p, 'home', 0);
  for (const p of homes) push({ x: -p.x, z: -p.z }, 'home', 1);
  for (const [u, v] of NESTS.flank) {
    const pair = resolve(u, v, 'flank', true);
    placed.push(...pair);
    const p = team0Half(pair);
    push(p, 'flank', 0);
    push({ x: -p.x, z: -p.z }, 'flank', 1);
  }
  const [lu, lv] = NESTS.lair;
  push(resolve(lu, lv, 'lair', false)[0], 'lair', null);
  return out;
}
