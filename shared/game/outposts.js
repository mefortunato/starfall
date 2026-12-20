// Abandoned outposts: seed-deterministic ruined compounds between the bases and the wells.
// Pure helpers (no match state): generateMap calls generateOutposts after the nests, the outposts match system
// turns the pieces into colliders and nav blockers, and the client draws the same pieces from map.outposts.
// Numbers live in outposts-data.js. Each site and its point reflection through the centre make a mirrored pair.

import { SEA_LEVEL } from '../constants.js';
import { mulberry32, Terrain } from '../terrain.js';
import { SUPPLY_SITES } from './loot-data.js';
import { nestFlats } from './nests.js';
import { terrainOpts, onLanes, walkableOn, reservedSites } from './lanes.js';
import { LANES } from './lanes-data.js';
import { OUTPOSTS as O } from './outposts-data.js';

const between = (rng, [lo, hi]) => lo + rng() * (hi - lo);
const intBetween = (rng, [lo, hi]) => lo + Math.floor(rng() * (hi - lo + 1));
// Local frame -> world: a point (a, b) rotated by phi the way box colliders read their yaw
// (local x axis = (cos, -sin), local z axis = (sin, cos)).
const rot = (a, b, phi) => [a * Math.cos(phi) + b * Math.sin(phi), -a * Math.sin(phi) + b * Math.cos(phi)];

const pickW = (rng, list) => {
  let r = rng() * list.reduce((a, [, w]) => a + w, 0);
  for (const [v, w] of list) { if ((r -= w) < 0) return v; }
  return list[list.length - 1][0];
};
/** Do two axis-aligned rectangles [cx, cz, hw, hd] come closer than `gap`? */
const rectsNear = (a, b, gap) => Math.abs(a[0] - b[0]) < a[2] + b[2] + gap && Math.abs(a[1] - b[1]) < a[3] + b[3] + gap;
/** Is the point within `pad` of a rectangle? */
const inRects = (rects, x, z, pad) => rects.some(([cx, cz, hw, hd]) => Math.abs(x - cx) < hw + pad && Math.abs(z - cz) < hd + pad);

/** The id of the flat (map.flats entry) under an outpost. */
export const outpostFlatId = (o) => `outpost${o.id}`;

/** Flats (flattened clearings) for a list of outposts, for map.flats. */
export function outpostFlats(outposts) {
  return outposts.map((o) => ({ id: outpostFlatId(o), x: o.x, z: o.z, ...O.flat }));
}

/**
 * One building's pieces (local frame, no yaw: the footprint is W along x, D along z, centred on (cx, cz)). Every side is a row of
 * 2 m modules: door modules are gaps between two jambs, the rest are solid runs (one bwall piece per run). The first piece
 * carries `bld` (footprint, style, roof, tone) for the client's floor and roof; all carry `b`, the building's index.
 */
export function buildingPieces(rng, index, cx, cz, W, D, doorSide) {
  const B = O.buildings, M = B.module;
  const style = pickW(rng, B.styles), roof = pickW(rng, B.roofs);
  const pieces = [];
  const door2 = rng() < B.secondDoorChance;
  for (let side = 0; side < 4; side++) {
    const phi = side * Math.PI / 2, len = side % 2 === 0 ? W : D, off = (side % 2 === 0 ? D : W) / 2, n = Math.round(len / M);
    const isDoor = side === doorSide || (door2 && side === (doorSide + 2) % 4);
    const dj = isDoor ? Math.floor(rng() * n) : -1;
    // module kinds: 'p' plain, 'w' window, 'd' door; `v` is a pick roll for the client's model variants
    const kinds = [];
    for (let j = 0; j < n; j++) kinds.push(j === dj ? 'd' : rng() < B.windowChance ? 'w' : 'p');
    const mods = kinds.map((k) => ({ k, v: Math.floor(rng() * 1000) / 1000 }));
    const at = (sc, o) => { const [x, z] = rot(sc, o, phi); return [cx + x, cz + z]; };
    const jamb = (M - B.doorGap) / 2;
    let j = 0;
    while (j < n) {
      if (kinds[j] === 'd') {
        const sc = -len / 2 + (j + 0.5) * M;
        for (const sgn of [-1, 1]) {
          const so = sc + sgn * (B.doorGap / 2 + jamb / 2);
          const [x, z] = at(so, off);
          const piece = { k: 'jamb', x, z, yaw: phi, hx: jamb / 2, hz: B.wallThickness / 2, h: B.wallHeight, b: index };
          if (sgn === -1) piece.door = { mod: mods[j], dx: B.doorGap / 2 + jamb / 2 };
          pieces.push(piece);
        }
        j++;
        continue;
      }
      let e = j;
      while (e < n && kinds[e] !== 'd') e++;
      const sc = -len / 2 + (j + e) * M / 2;
      const [x, z] = at(sc, off);
      pieces.push({ k: 'bwall', x, z, yaw: phi, hx: (e - j) * M / 2, hz: B.wallThickness / 2, h: B.wallHeight, b: index, mods: mods.slice(j, e) });
      j = e;
    }
  }
  const tone = rng();
  pieces[0].bld = { i: index, x: cx, z: cz, yaw: 0, W, D, style, roof, tone, floor: rng() < 0.5 ? 'wood' : 'brick' };
  for (const p of pieces) { p.style = style; p.tone = tone; }
  return pieces;
}

/**
 * One outpost's pieces in its local frame from a layout stream:
 * [{ k, x, z, yaw, hx, hz, h, y? }]. k is a PIECES kind; h is the height above the ground (the ramp's rise
 * is h); y lifts a piece off the ground (parapets, stacked crates). yaw is added to the outpost's own yaw.
 */
export function layoutPieces(rng) {
  const C = O.compound, T = O.tower;
  const half = between(rng, C.half);
  const pieces = [];
  const taken = [];                    // circles [x, z, r] already used
  const gaps = [];                     // opening centres [x, z, outward phi]
  const L = half * 2;

  for (let side = 0; side < 4; side++) {
    const phi = side * Math.PI / 2;
    const add = (s0, s1) => {
      const len = s1 - s0;
      if (len < C.minSegment) return;
      const broken = rng() < C.stubChance;
      const [x, z] = rot((s0 + s1) / 2, half, phi);
      pieces.push({
        k: broken ? 'stub' : 'wall', x, z, yaw: phi, hx: len / 2, hz: C.wallThickness / 2,
        h: between(rng, broken ? C.stubHeight : C.wallHeight),
      });
    };
    if (rng() < C.sideGone) {
      const a = between(rng, C.stubLength), b = between(rng, C.stubLength);
      add(-half, -half + a);
      add(half - b, half);
      const [gx, gz] = rot((a - b) / 2, half, phi);
      gaps.push([gx, gz, phi]);
      continue;
    }
    // Normal side: g openings, solid parts between them (the end parts are long enough to hold a corner tower).
    let g = intBetween(rng, C.gapsPerSide);
    while (g > 1 && (L - 5 * 2 - C.minSegment * (g - 1)) / g < C.gapWidth[0]) g--;
    const mins = [5, ...Array(g - 1).fill(C.minSegment), 5];
    const room = L - mins.reduce((a, b) => a + b, 0);
    const gw = Math.min(between(rng, C.gapWidth), room / g);
    const extra = room - gw * g;                       // spare length shared by the solid parts
    const w = Array.from({ length: g + 1 }, () => 0.3 + rng());
    const wsum = w.reduce((a, b) => a + b, 0);
    let s = -half;
    for (let i = 0; i <= g; i++) {
      const len = mins[i] + extra * (w[i] / wsum);
      add(s, s + len);
      s += len;
      if (i < g) {
        const [gx, gz] = rot(s + gw / 2, half, phi);
        gaps.push([gx, gz, phi]);
        s += gw;
      }
    }
  }

  // The watch platform in one corner with its ramp running along the wall, plus parapets on the outer edges.
  const corner = Math.floor(rng() * 4), cphi = corner * Math.PI / 2;
  const c0 = half - T.cornerInset;
  const [tx, tz] = rot(c0, c0, cphi);
  pieces.push({ k: 'tower', x: tx, z: tz, yaw: cphi, hx: T.half, hz: T.half, h: T.height });
  const rl = T.ramp.length;
  const [rx, rz] = rot(c0 - T.half - rl / 2 + T.ramp.overlap, c0, cphi);
  pieces.push({ k: 'ramp', x: rx, z: rz, yaw: cphi, hx: rl / 2, hz: T.ramp.width / 2, h: T.height });
  const P = T.parapet;
  for (let i = 0; i < P.count; i++) {
    const [px, pz] = i === 0 ? rot(c0 + T.half - P.thickness / 2, c0, cphi) : rot(c0, c0 + T.half - P.thickness / 2, cphi);
    pieces.push({
      k: 'parapet', x: px, z: pz, yaw: cphi, hx: i === 0 ? P.thickness / 2 : T.half, hz: i === 0 ? T.half : P.thickness / 2,
      h: P.height, y: T.height,
    });
  }
  taken.push([tx, tz, T.half + 1.5], [rx, rz, rl / 2 + 0.8]);

  // The settlement: 2-4 small buildings, a fence run or two and maybe a broken wagon, all axis-aligned rectangles kept apart
  // (and off the platform and its ramp) so the compound's openings stay open for bots. rects = [cx, cz, hw, hd].
  const Bd = O.buildings, F = O.fences, Wg = O.wagon;
  const rects = [];
  const ramp = pieces[pieces.length - 1 - T.parapet.count];
  const quarter = (p) => Math.abs(Math.sin(p.yaw)) > 0.5;
  const fixed = [[tx, tz, T.half + Bd.towerGap, T.half + Bd.towerGap]];
  fixed.push(quarter(ramp) ? [ramp.x, ramp.z, ramp.hz + Bd.towerGap, ramp.hx + Bd.towerGap] : [ramp.x, ramp.z, ramp.hx + Bd.towerGap, ramp.hz + Bd.towerGap]);
  const spot = (hw, hd, gap, edge) => {
    for (let t = 0; t < Bd.tries; t++) {
      const room = [half - edge - hw, half - edge - hd];
      if (room[0] < 0 || room[1] < 0) return null;
      const cx = (rng() * 2 - 1) * room[0], cz = (rng() * 2 - 1) * room[1], r = [cx, cz, hw, hd];
      if (fixed.some((f) => rectsNear(r, f, 0)) || rects.some((q) => rectsNear(r, q, gap))) continue;
      return r;
    }
    return null;
  };
  const nBuild = intBetween(rng, Bd.count);
  let built = 0;
  for (let i = 0; i < nBuild + 4 + 6 && built < nBuild; i++) {
    // After the first rolls the spacing is relaxed: an outpost never has fewer than Bd.count[0] buildings if any fits.
    const tight = i >= nBuild + 4 && built < Bd.count[0];
    if (i >= nBuild + 4 && !tight) break;
    const gap = tight ? Bd.wallGap / 2 : Bd.wallGap, edge = tight ? Bd.edgeGap - 0.5 : Bd.edgeGap;
    const a = intBetween(rng, Bd.sides), b = Math.max(a, intBetween(rng, Bd.longSides));
    const alongX = rng() < 0.5;
    let w2 = (alongX ? b : a) * Bd.module, d2 = (alongX ? a : b) * Bd.module;
    let r = tight ? null : spot(w2 / 2, d2 / 2, gap, edge);
    if (!r && built < Bd.count[0]) {   // the first buildings fall back to the smallest footprint
      w2 = d2 = Bd.sides[0] * Bd.module;
      r = spot(w2 / 2, d2 / 2, gap, edge);
    }
    if (!r) continue;
    // The door faces the compound's centre on the side nearest to it (a deterministic pick, with the roll kept for the rest).
    const toward = Math.abs(r[0]) > Math.abs(r[1]) ? (r[0] > 0 ? 3 : 1) : (r[1] > 0 ? 2 : 0);
    const side = rng() < 0.7 ? toward : Math.floor(rng() * 4);
    rects.push(r);
    pieces.push(...buildingPieces(rng, built, r[0], r[1], w2, d2, side));
    built++;
  }
  const nf = intBetween(rng, F.count);
  for (let i = 0; i < nf; i++) {
    const n = intBetween(rng, F.modules), len = n * F.module, alongX = rng() < 0.5;
    const r = spot(alongX ? len / 2 : F.thickness / 2, alongX ? F.thickness / 2 : len / 2, F.gap, F.edgeGap);
    if (!r) continue;
    rects.push(r);
    pieces.push({ k: 'fence', x: r[0], z: r[1], yaw: alongX ? 0 : Math.PI / 2, hx: len / 2, hz: F.thickness / 2, h: F.height, n, tone: rng() });
  }
  if (rng() < Wg.chance) {
    const alongX = rng() < 0.5, r = spot(alongX ? Wg.hz : Wg.hx, alongX ? Wg.hx : Wg.hz, Wg.gap, F.edgeGap);
    if (r) {
      rects.push(r);
      pieces.push({ k: 'wagon', x: r[0], z: r[1], yaw: alongX ? Math.PI / 2 : 0, hx: Wg.hx, hz: Wg.hz, h: Wg.height, tone: rng() });
    }
  }

  // Barricades in front of some openings (outside) and a couple inside.
  const B = O.barricades;
  const nb = intBetween(rng, B.count);
  let k = 0;
  for (let i = 0, tries = 0; i < nb && tries < nb * 8; tries++) {
    let x, z, yaw;
    if (rng() < 0.6 && k < gaps.length) {
      const [gx, gz, phi] = gaps[k++];
      const d = B.gapOffset + (rng() - 0.5);
      x = gx + Math.sin(phi) * d; z = gz + Math.cos(phi) * d; yaw = phi + (rng() - 0.5) * 0.5;
    } else {
      const a = rng() * Math.PI * 2, d = rng() * (half - 3.5);
      x = Math.cos(a) * d; z = Math.sin(a) * d; yaw = rng() * Math.PI;
      if (taken.some(([px, pz, r]) => Math.hypot(x - px, z - pz) < r + B.half[1]) || inRects(rects, x, z, B.half[1] + 0.3)) continue;
    }
    i++;
    pieces.push({ k: 'barricade', x, z, yaw, hx: between(rng, B.half), hz: B.thickness / 2, h: between(rng, B.height) });
    taken.push([x, z, B.half[1] + 0.3]);
  }

  // Crates: a few clusters inside the walls.
  const K = O.crates;
  const nc = intBetween(rng, K.count);
  for (let i = 0, tries = 0; i < nc && tries < nc * 8; tries++) {
    const a = rng() * Math.PI * 2, d = rng() * (half - 2.5);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const size = between(rng, K.size);
    if (taken.some(([px, pz, r]) => Math.hypot(x - px, z - pz) < r + size) || inRects(rects, x, z, size + 0.4)) continue;
    i++;
    const yaw = rng() * Math.PI;
    pieces.push({ k: 'crate', x, z, yaw, hx: size / 2, hz: size / 2, h: size });
    if (rng() < K.stackChance) {
      const s2 = size * K.spread;
      pieces.push({ k: 'crate', x, z, yaw: yaw + 0.3, hx: s2 / 2, hz: s2 / 2, h: s2, y: size });
    }
    taken.push([x, z, size + 0.8]);
  }
  return pieces;
}

/** World-space pieces for a layout placed at (cx, cz) turned by yaw. */
function placePieces(local, cx, cz, yaw) {
  return local.map((p) => {
    const [x, z] = rot(p.x, p.z, yaw);
    const out = { ...p, x: cx + x, z: cz + z, yaw: p.yaw + yaw };
    if (p.bld) { const [bx, bz] = rot(p.bld.x, p.bld.z, yaw); out.bld = { ...p.bld, x: cx + bx, z: cz + bz, yaw: p.bld.yaw + yaw }; }
    return out;
  });
}

/**
 * The outposts for a map that has bases, wells, nests, angle, radius, flats and seed (outposts not yet added).
 * rng: the generateMap stream, already advanced past the nests (so well and nest positions never change).
 * Order: o0.. team 0's half, then their point reflections. Each: { id, x, z, side, radius, pair, pieces }.
 */
export function generateOutposts(map, rng) {
  const P = map.lanes ? { ...O.place, ...LANES.place.outposts } : O.place;
  const cu = Math.cos(map.angle), su = Math.sin(map.angle);
  const toWorld = (u, v) => ({ x: u * cu - v * su, z: u * su + v * cu });
  const terrain = new Terrain(map.seed, terrainOpts(map, [...map.flats, ...nestFlats(map.nests)]));
  const room = O.radius + 4;            // lane maps: m of walkable ground to spare around the compound
  const reserved = reservedSites(map);  // lane maps: the lane fields' clearings stay free
  const supply = [];
  for (const s of SUPPLY_SITES) {
    const a = toWorld(s.u, s.v);
    supply.push(a, { x: -a.x, z: -a.z });
  }
  const placed = [];
  const far = (p, list, d) => list.every((q) => Math.hypot(p.x - q.x, p.z - q.z) >= d);
  const dry = (p) => {
    const r = O.flat.radius + 2;
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < 9; k++) {
      const a = k * Math.PI * 2 / 8;
      const h = terrain.heightAt(p.x + Math.cos(a) * (k === 8 ? 0 : r), p.z + Math.sin(a) * (k === 8 ? 0 : r));
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    return lo >= SEA_LEVEL + P.minAboveSea && hi - lo <= P.maxSlope;
  };
  // Both halves of a pair must fit (the lair is not mirrored, so check the reflection too).
  const validAt = (p) => Math.hypot(p.x, p.z) <= map.radius - P.edgeMargin
    && far(p, map.bases, P.baseMin) && far(p, map.wells, P.wellMin) && far(p, map.nests, P.nestMin)
    && far(p, supply, P.supplyMin) && far(p, placed, P.outpostMin) && walkableOn(map, p.x, p.z, room) && far(p, reserved, P.reserved ?? P.nestMin) && dry(p);
  const valid = (p) => validAt(p) && validAt({ x: -p.x, z: -p.z });

  const offsets = [[0, 0]];
  for (let r = P.step; r <= P.maxRadius; r += P.step) {
    for (let i = 0; i < P.angles; i++) offsets.push([Math.cos(i / P.angles * Math.PI * 2) * r, Math.sin(i / P.angles * Math.PI * 2) * r]);
  }

  const half0 = [];
  O.sites.forEach(([u0, v0], i) => {
    // Every roll is drawn whether or not the site is usable, so one dropped pair never shifts the others.
    const ju = (rng() - 0.5) * 2 * O.jitter.u, jv = (rng() - 0.5) * 2 * O.jitter.v;
    const yaw = rng() * Math.PI * 2;
    const local = layoutPieces(mulberry32(((map.seed ^ O.seedSalt) + i * 0x9e3779b1) >>> 0));
    const o = map.lanes ? onLanes(map, toWorld(u0 + ju, v0 + jv), room) : null; // a lane map starts from walkable ground
    for (const [du, dv] of offsets) {
      let p, a = yaw;
      if (o) { const d = toWorld(du, dv); p = { x: o.x + d.x, z: o.z + d.z }; } else p = toWorld(u0 + ju + du, v0 + jv + dv);
      if (Math.hypot(p.x * 2, p.z * 2) < P.pairMin || !valid(p)) continue;
      if (p.x * cu + p.z * su > 0) { p = { x: -p.x, z: -p.z }; a += Math.PI; } // keep the pair's first half on team 0's side
      placed.push(p, { x: -p.x, z: -p.z });
      half0.push({ x: p.x, z: p.z, pieces: placePieces(local, p.x, p.z, a) });
      return;
    }
    // No valid ground near this site: the pair is dropped.
  });

  const out = [];
  half0.forEach((o, i) => out.push({ id: `o${i}`, x: o.x, z: o.z, side: 0, radius: O.radius, pair: i, pieces: o.pieces }));
  half0.forEach((o, i) => out.push({
    id: `o${half0.length + i}`, x: -o.x, z: -o.z, side: 1, radius: O.radius, pair: i,
    pieces: o.pieces.map((p) => ({ ...p, x: -p.x, z: -p.z, yaw: p.yaw + Math.PI, ...(p.bld ? { bld: { ...p.bld, x: -p.bld.x, z: -p.bld.z, yaw: p.bld.yaw + Math.PI } } : {}) })),
  }));
  return out;
}

/** Ground height of an outpost's flat (exactly flat inside the flat's radius). */
export function outpostGround(terrain, o) {
  return terrain.cityGround(outpostFlatId(o));
}

/**
 * Collider sources (see shared/collision.js) for one outpost at ground height `ground`. owner 'outpost:<id>' is not a
 * structure or entity, so shots simply stop there. nav = the solid blocks bot routes.
 */
export function outpostColliders(o, ground) {
  return o.pieces.map((p) => {
    const nav = O.PIECES[p.k].nav;
    const base = { kind: 'box', x: p.x, z: p.z, yaw: p.yaw, hx: p.hx, hz: p.hz, owner: `outpost:${o.id}`, piece: p.k, nav, ...(p.b !== undefined ? { b: p.b } : {}) };
    if (p.k === 'ramp') return { ...base, y0: ground - O.below, top: ground + p.h / 2, gx: p.h / (2 * p.hx) };
    const y = p.y || 0;
    return { ...base, y0: ground + y - (y ? 0 : O.below), top: ground + y + p.h };
  });
}

/** The outpost whose compound is within `extra` metres of (x, z), or null. */
export function outpostNear(outposts, x, z, extra = 0) {
  let best = null, bd = Infinity;
  for (const o of outposts || []) {
    const d = Math.hypot(x - o.x, z - o.z);
    if (d <= o.radius + extra && d < bd) { best = o; bd = d; }
  }
  return best;
}
