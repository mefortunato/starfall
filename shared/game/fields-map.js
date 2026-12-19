// Control Fields on the map (DESIGN §8.1, roadmap P3.1): pure helpers, no match state. generateMap calls generateFields
// after the nests, outposts and everything else, the fields match system (systems/fields.js) turns the towers into solids,
// and the client draws the same towers, zones and pads from map.fields (or the welcome data).
//
// 3 or 5 fields in mirrored pairs: the centre field (on the centre line, equally far from both bases), a flank pair and,
// on a 5-field map, a home pair near the strongholds. Fields 0-2 are the same on both sizes (centre, flank 0, flank 1);
// 3 and 4 are the home pair. Each field: a zone (20 m) around an indestructible tower, 3 pads on a ring inside the zone,
// a type (DESIGN §8.4, mirrored; the centre's is random) and a flattened clearing. Sites are drawn from a stream of their
// own (seed ^ FIELDS.seedSalt), so wells, nests and outposts never move. They keep clear of bases, wells, nests,
// supply sites and outposts; the camps are drawn afterwards and keep clear of the fields (systems/camps.js). Numbers: fields-data.js.

import { SEA_LEVEL } from '../constants.js';
import { mulberry32, Terrain } from '../terrain.js';
import { SUPPLY_SITES } from './loot-data.js';
import { FIELDS as F } from './fields-data.js';
import { terrainOpts, walkableOn, onLanes } from './lanes.js';
import { LANES } from './lanes-data.js';

/** The id of the flat (map.flats entry) under a field. */
export const fieldFlatId = (f) => `field${f.n}`;

/** Flats (flattened clearings) for a list of fields, for map.flats. */
export function fieldFlats(fields) {
  return fields.map((f) => ({ id: fieldFlatId(f), x: f.x, z: f.z, ...F.flat }));
}

/** How many fields a seeded map has (3 or 5), from the first roll of the field stream. */
export function fieldCountFor(seed) {
  return mulberry32((seed ^ F.seedSalt) >>> 0)() < F.fiveChance ? 5 : 3;
}

/** The field whose zone (grown by `extra` m) holds (x, z), or null. */
export function fieldAt(fields, x, z, extra = 0) {
  let best = null, bd = Infinity;
  for (const f of fields || []) {
    const d = Math.hypot(x - f.x, z - f.z);
    if (d <= f.radius + extra && d < bd) { best = f; bd = d; }
  }
  return best;
}

/**
 * The fields of a map that has bases, wells, nests, outposts, flats, angle, radius and seed (fields not yet added):
 * [{ id, n, kind ('centre' | 'flank' | 'home'), side (0 | 1 | null for the centre), name, type, x, z, radius, mate,
 *    tower { x, z, r, h }, pads [{ id, x, z, r }] }]. opts.count = 3 | 5 forces the size.
 */
export function generateFields(map, { count = null } = {}) {
  const rnd = mulberry32((map.seed ^ F.seedSalt) >>> 0);
  const P = F.place;
  const roll = rnd();
  const size = count === 3 || count === 5 ? count : roll < F.fiveChance ? 5 : 3;
  const centreSign = rnd() < 0.5 ? 1 : -1;
  const types = [...F.types];
  for (let i = types.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [types[i], types[j]] = [types[j], types[i]]; }

  const cu = Math.cos(map.angle), su = Math.sin(map.angle);
  const toWorld = (u, v) => ({ x: u * cu - v * su, z: u * su + v * cu });
  const terrain = new Terrain(map.seed, terrainOpts(map));
  const room = F.zoneRadius + 2; // lane maps: m of walkable ground to spare around the tower
  const supply = [];
  for (const s of SUPPLY_SITES) {
    const a = toWorld(s.u, s.v);
    supply.push(a, { x: -a.x, z: -a.z });
  }
  const placed = [];
  const far = (p, list, d) => list.every((q) => Math.hypot(p.x - q.x, p.z - q.z) >= d);

  const dryOk = (p) => {
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < 9; k++) {
      const a = k * Math.PI * 2 / 8;
      const rr = k === 8 ? 0 : F.zoneRadius;
      const h = terrain.heightAt(p.x + Math.cos(a) * rr, p.z + Math.sin(a) * rr);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    return lo >= SEA_LEVEL + F.flat.minAboveSea && hi - lo <= P.maxSlope;
  };
  const valid = (pts) => pts.every((p) => (
    Math.hypot(p.x, p.z) <= map.radius - P.edgeMargin && dryOk(p)
    && far(p, map.bases, P.baseMin) && far(p, map.wells, P.wellMin) && far(p, map.nests || [], P.nestMin)
    && far(p, supply, P.supplyMin) && far(p, map.outposts || [], P.outpostMin)
    && far(p, placed, P.fieldMin) && walkableOn(map, p.x, p.z, room)
  ));

  // Offsets to try: none first, then rings outwards.
  const offsets = [[0, 0]];
  for (let r = P.step; r <= P.maxRadius; r += P.step) {
    for (let i = 0; i < P.angles; i++) {
      const a = (i / P.angles) * Math.PI * 2;
      offsets.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
  }
  const lineOffsets = [[0, 0]];
  for (let r = P.step; r <= P.axisRadius; r += P.step) lineOffsets.push([0, r], [0, -r]);
  // A layout point (and its point reflection when `mirror`) resolved to world points; the pair shares one offset. The
  // jitter and the pad angle are drawn whether or not a try is usable, so the stream does not depend on the terrain.
  // axis: the centre field only slides along the centre line (u = 0), so it stays equally far from both bases.
  const resolve = (u0, v0, mirror, axis = false) => {
    const ju = axis ? (rnd(), 0) : (rnd() - 0.5) * 2 * F.jitter.u, jv = (rnd() - 0.5) * 2 * F.jitter.v, pad = rnd() * Math.PI * 2;
    const at = (du, dv) => {
      const a = toWorld(u0 + ju + du, v0 + jv + dv);
      return mirror ? [a, { x: -a.x, z: -a.z }] : [a];
    };
    for (const [du, dv] of axis ? lineOffsets : offsets) {
      const pts = at(du, dv);
      if (mirror && Math.hypot(pts[0].x - pts[1].x, pts[0].z - pts[1].z) < P.fieldMin) continue;
      if (valid(pts)) return { pts, pad };
    }
    return { pts: at(0, 0), pad };  // nothing valid nearby: keep the layout point (its flat lifts it out of the sea)
  };
  // The point of a mirrored pair on team 0's side (u < 0).
  const team0Half = (pair) => (pair[0].x * cu + pair[0].z * su <= 0 ? pair[0] : pair[1]);

  // Lane maps (lanes.js): the centre field stands in the Confluence, the flank and home pairs in the clearings of the lanes
  // (one field per lane: a lane's clearing on team 0's half and its reflection on team 1's).
  const toUV = (p) => [p.x * cu + p.z * su, -p.x * su + p.z * cu];
  const laneSite = (kind) => {
    const f = map.lanes.fieldSites.find((q) => q.kind === kind);
    return toUV(onLanes(map, f, room));
  };
  const layout = map.lanes
    ? { centre: [0, LANES.centreField.v], flank: laneSite('flank'), home: laneSite('home') }
    : { centre: [F.centre.u, F.centre.v], flank: F.flank, home: F.home };

  const sites = [];                   // { kind, side, x, z, pad, type, mate }
  const centre = resolve(layout.centre[0], layout.centre[1] * centreSign, false, true);
  placed.push(...centre.pts);
  sites.push({ kind: 'centre', side: null, ...centre.pts[0], pad: centre.pad, type: types[0] });
  for (const [kind, [u, v], ti] of [['flank', layout.flank, 1], ['home', layout.home, 2]]) {
    const r = resolve(u, v, true);
    placed.push(...r.pts);
    const p = team0Half(r.pts);
    sites.push({ kind, side: 0, x: p.x, z: p.z, pad: r.pad, type: types[ti] });
    sites.push({ kind, side: 1, x: -p.x, z: -p.z, pad: r.pad, flip: true, type: types[ti] });
  }

  const out = [];
  for (const s of sites.slice(0, size)) {
    const n = out.length;
    const pads = [];
    for (let k = 0; k < F.pads.count; k++) {
      const a = s.pad + (k / F.pads.count) * Math.PI * 2;
      const sign = s.flip ? -1 : 1; // the other team's pads are the exact point reflection of the first team's
      pads.push({ id: `f${n}p${k}`, x: s.x + sign * Math.cos(a) * F.pads.ring, z: s.z + sign * Math.sin(a) * F.pads.ring, r: F.pads.radius });
    }
    const names = F.names[s.kind];
    out.push({
      id: `f${n}`, n, kind: s.kind, side: s.side, name: s.side === null ? names : names[s.side], type: s.type,
      x: s.x, z: s.z, radius: F.zoneRadius, mate: s.side === null ? null : (s.side === 0 ? n + 1 : n - 1),
      tower: { x: s.x, z: s.z, r: F.tower.radius, h: F.tower.height }, pads,
    });
  }
  return out;
}
