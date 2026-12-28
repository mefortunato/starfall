// Pure half of the village kit (Q.11): which Medieval Village MegaKit module is drawn where for an outpost's pieces, and
// whether `?procvillage` is on. No three.js and no DOM, so tests import it. Deterministic (hash2 of the piece, never
// Math.random), so every client draws the same village. Placements are in world space; `y` is above the outpost's ground.
// A placement is { name, x, y, z, ry, sx, sy, sz, tone, shade }: ry is a rotation about +y, tone in [0, 1) picks the palette
// entry, shade a brightness multiplier.

import { hash2 } from '../../shared/terrain.js';
import { OUTPOSTS as O } from '../../shared/game/outposts-data.js';
import { VILLAGE, VILLAGE_LOOK as L } from './village-kit-data.js';
import { RUIN } from './outpost-ruin-data.js';

/** True when `?procvillage` is in a query string. */
export function procVillageRequested(search) { return /(^|[?&])procvillage(=|&|$)/.test(search || ''); }

/** Piece-local (lx, lz) to world. The pieces' yaw is a rotation about +y (same convention as the colliders). */
export const toWorld = (p, lx, lz) => [p.x + lx * Math.cos(p.yaw) + lz * Math.sin(p.yaw), p.z - lx * Math.sin(p.yaw) + lz * Math.cos(p.yaw)];

// Seeded from the piece's own numbers (never its world position), so the two halves of a mirrored pair draw the same modules.
const stream = (a, b, salt) => {
  let n = 0;
  const seed = (Math.imul(Math.round(a * 1000), 73856093) ^ Math.imul(Math.round(b * 1000), 19349663) ^ salt) | 0;
  return () => hash2(n++, seed, 0x51ab);
};
const shadeOf = (u) => VILLAGE.shade.lo + u * (VILLAGE.shade.hi - VILLAGE.shade.lo);
const pickOf = (list, u) => list[Math.min(list.length - 1, Math.floor(u * list.length))];

/** The kit model of a module roll `{ k: 'p' | 'w' | 'd', v }` in a building style. */
export function moduleName(style, mod) {
  const set = VILLAGE.walls[style] || VILLAGE.walls.plaster;
  return pickOf(mod.k === 'd' ? set.door : mod.k === 'w' ? set.window : set.plain, mod.v);
}

/** Every kit model name the layout can ask for (a test checks they are all in the glb). */
export function usedModels() {
  const names = new Set([...VILLAGE.ring.rubble, VILLAGE.floor.wood, VILLAGE.floor.brick, VILLAGE.border, L.cornerPost, VILLAGE.wagon,
    ...L.fenceVariants, ...Object.values(VILLAGE.roofs)]);
  for (const set of Object.values(VILLAGE.walls)) for (const list of Object.values(set)) for (const n of list) names.add(n);
  return [...names];
}

const wallPlacement = (p, name, lx, shade, tone, sx = 1, sy = 1, sz = 1) => {
  const [x, z] = toWorld(p, lx, -L.moduleMidZ * L.outward * sz);
  return { name, x, y: 0, z, ry: p.yaw + (L.outward > 0 ? 0 : Math.PI), sx, sy, sz, tone, shade };
};

/** Placements for one piece (the rubble of a ring wall or stub, a building wall run, a door's jamb, a fence run or the wagon). */
export function piecePlacements(p) {
  const out = [];
  const rnd = stream(p.tone ?? p.h, p.hx + (p.mods ? p.mods.length * 0.37 : 0), 0x6b1);
  const M = L.moduleWidth;
  switch (p.k) {
    case 'wall': case 'stub': {
      const len = p.hx * 2, tone = rnd();   // the wall itself is drawn by outposts-view.js; the kit adds fallen bricks
      const rubble = p.k === 'stub' ? L.rubble.perStub : L.rubble.perWall * (rnd() < 0.5 ? 1 : 0);
      for (let i = 0; i < rubble; i++) {
        const [x, z] = toWorld(p, (rnd() - 0.5) * len, (rnd() < 0.5 ? -1 : 1) * (p.hz + 0.3 + rnd() * 0.5));
        out.push({ name: pickOf(VILLAGE.ring.rubble, rnd()), x, y: 0, z, ry: rnd() * 6.28, sx: L.rubble.scale, sy: L.rubble.scale, sz: L.rubble.scale, tone, shade: shadeOf(rnd()) });
      }
      break;
    }
    case 'bwall': {
      p.mods.forEach((mod, i) => {
        const lx = -p.hx + (i + 0.5) * M;
        out.push(wallPlacement(p, moduleName(p.style, mod), lx, shadeOf(rnd()), p.tone));
        if (rnd() < L.borderChance) {
          const [x, z] = toWorld(p, lx, p.hz * L.outward);
          out.push({ name: VILLAGE.border, x, y: 0, z, ry: p.yaw + (L.outward > 0 ? 0 : Math.PI), sx: 1, sy: 1, sz: 1, tone: rnd(), shade: shadeOf(rnd()) });
        }
      });
      break;
    }
    case 'jamb':
      if (p.door) out.push(wallPlacement(p, moduleName(p.style, p.door.mod), p.door.dx, shadeOf(rnd()), p.tone));
      break;
    case 'fence':
      for (let i = 0; i < p.n; i++) {
        const [x, z] = toWorld(p, -p.hx + (i + 0.5) * M, 0);
        out.push({ name: pickOf(L.fenceVariants, rnd()), x, y: 0, z, ry: p.yaw + (rnd() < 0.5 ? 0 : Math.PI), sx: 1, sy: 0.9 + rnd() * 0.2, sz: 1, tone: rnd(), shade: shadeOf(rnd()) });
      }
      break;
    case 'wagon': {
      const [x, z] = toWorld(p, 0, L.wagonShift);
      out.push({ name: VILLAGE.wagon, x, y: 0, z, ry: p.yaw + (rnd() < 0.5 ? 0 : 0), sx: 1, sy: 1, sz: 1, tone: rnd(), shade: shadeOf(rnd()) });
      break;
    }
    default: break;
  }
  return out;
}

/**
 * What a roof has lost, in its own frame at world scale (ridge along z, metres from the middle): `holes` [{ x, z, r }] in the tiles and, on
 * a broken roof, `cut` { side, z }: tiles past z on that side (+1 or -1) of the ridge are gone, with a ragged edge.
 */
export function roofWear(bld) {
  const rnd = stream(bld.tone, bld.W * 17 + bld.D * 3, 0x3e5), G = RUIN.roof;
  const short = Math.min(bld.W, bld.D), long = Math.max(bld.W, bld.D), holes = [];
  if (bld.roof === 'broken') {
    const side = rnd() < 0.5 ? -1 : 1, left = G.brokenLeft[0] + rnd() * (G.brokenLeft[1] - G.brokenLeft[0]);
    return { holes, cut: { side, z: side * long * (left - 0.5) } };
  }
  if (rnd() < G.holeChance) {
    const n = G.holes[0] + Math.floor(rnd() * (G.holes[1] - G.holes[0] + 1));
    for (let i = 0; i < n; i++) holes.push({ x: (rnd() < 0.5 ? -1 : 1) * short * (0.12 + rnd() * 0.25), z: (rnd() - 0.5) * long * 0.75, r: G.radius[0] + rnd() * (G.radius[1] - G.radius[0]) });
  }
  return { holes, cut: null };
}

/** The bare rafters of an outpost's roofs: { x, z, ry, w, len, y, rise, tone, keep(z, side) } (roof frame, y above the ground). */
export function roofFrames(o, dims) {
  const out = [];
  for (const { bld } of o.pieces) {
    if (!bld) continue;
    const short = Math.min(bld.W, bld.D), long = Math.max(bld.W, bld.D), d = dims(VILLAGE.roofs[`${short}x${long}`] || VILLAGE.roofs['4x4']);
    if (!d) continue;
    if (bld.roof === 'full') continue;   // its holes show the boards under the tiles
    const { cut } = roofWear(bld);
    const keep = bld.roof === 'none' ? (z, s) => Math.floor(z * 3 + s * 5 + bld.tone * 50) % 3 !== 0 : (z) => (z - cut.z) * cut.side > RUIN.roof.boards - 0.2;
    out.push({ x: bld.x, z: bld.z, ry: bld.yaw + (bld.W > bld.D ? Math.PI / 2 : 0), w: short, len: long - 0.3, y: L.roofY, rise: short * L.rafterPitch, tone: bld.tone, keep });
  }
  return out;
}

/**
 * Floor tiles, corner posts, roof and rafters of one building (`bld` is on the first piece of a building).
 * `dims(name)` -> { x, y, z } of a kit model at scale 1 (the roof is stretched to the footprint plus the overhang).
 * Returns { placements, dish } with dish = { x, y, z, ry, size } or null.
 */
export function buildingPlacements(bld, dims) {
  const placements = [];
  const rnd = stream(bld.tone, bld.W * 31 + bld.D, 0x7c2);
  const at = (a, b) => { const c = Math.cos(bld.yaw), s = Math.sin(bld.yaw); return [bld.x + a * c + b * s, bld.z - a * s + b * c]; };
  const M = L.moduleWidth, F = VILLAGE.floor;
  const floor = bld.floor === 'wood' ? F.wood : F.brick;
  for (let i = 0; i < bld.W / M; i++) for (let j = 0; j < bld.D / M; j++) {
    const [x, z] = at((i + 0.5) * M - bld.W / 2, (j + 0.5) * M - bld.D / 2);
    placements.push({ name: floor, x, y: F.lift, z, ry: bld.yaw + Math.floor(rnd() * 4) * Math.PI / 2, sx: 1, sy: 1, sz: 1, tone: bld.tone, shade: shadeOf(rnd()) });
  }
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const [x, z] = at(sx * bld.W / 2, sz * bld.D / 2);
    placements.push({ name: L.cornerPost, x, y: 0, z, ry: bld.yaw, sx: 1, sy: 1, sz: 1, tone: bld.tone, shade: shadeOf(rnd()) });
  }
  const short = Math.min(bld.W, bld.D), long = Math.max(bld.W, bld.D), alongX = bld.W > bld.D;
  const ridgeYaw = bld.yaw + (alongX ? Math.PI / 2 : 0);
  let dish = null;
  if (bld.roof !== 'none') {
    const model = VILLAGE.roofs[`${short}x${long}`] || VILLAGE.roofs['4x4'];
    const d = dims(model);
    if (d) {
      const ov = VILLAGE.modelOverhang * 2;
      const sx = (short + ov) / d.x;
      const sz = (long + ov) / d.z, sy = Math.min(L.roofTilt[1], Math.max(L.roofTilt[0], (sx + sz) / 2));
      const wear = roofWear(bld);
      const c = Math.cos(ridgeYaw), s = Math.sin(ridgeYaw);
      placements.push({ name: model, x: bld.x, y: L.roofY, z: bld.z, ry: ridgeYaw, sx, sy, sz, tone: bld.tone, shade: 1, wear });
      if (rnd() < L.dishChance) {
        const dd = L.dish;
        // On the ridge, at the end the roof still covers.
        const along = wear.cut ? -wear.cut.side * long * 0.35 : (rnd() - 0.5) * long * 0.4;
        dish = { x: bld.x + along * s, y: L.roofY + d.y * sy * 0.85, z: bld.z + along * c, ry: rnd() * 6.28, model: dd.model, size: dd.size };
      }
    }
  }
  return { placements, dish };
}

/** Every placement of one outpost (its ring, buildings, fences, wagon). */
export function outpostPlacements(o, dims) {
  const placements = [], dishes = [];
  for (const p of o.pieces) {
    placements.push(...piecePlacements(p));
    if (p.bld) {
      const b = buildingPlacements(p.bld, dims);
      placements.push(...b.placements);
      if (b.dish) dishes.push(b.dish);
    }
  }
  return { placements, dishes };
}

/** Piece kinds the village kit draws whole (the rest are procedural). */
export const VILLAGE_KINDS = Object.freeze(['bwall', 'jamb', 'fence', 'wagon']);
