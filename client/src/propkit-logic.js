// Pure helpers of the props kit (Q.10): which model stands for which prop or pickup, how it is sized, and the seeded
// outpost dressing plan. No three.js, no DOM, so tests import it directly. Everything is deterministic: the same inputs
// always give the same models and spots (hash2 from shared/terrain.js, never Math.random).

import { hash2 } from '../../shared/terrain.js';
import { PROPKIT } from './propkit-data.js';
import { pickWeighted } from './vegetation-logic.js';

/** Model name for a loot crate kind, or null (keep the procedural crate). */
export function lootModel(kind) { return PROPKIT.loot[kind] ?? null; }

/** { model, size, ground } for an ability effect base ('utility.mine', 'grenade', ...), or null. */
export function effectModel(base) { return PROPKIT.effects[base] ?? null; }

/** Model name for a seeded list entry at u in [0, 1). */
export function pickName(list, u) { return list[pickWeighted(list, u)].name; }

/** The entry of a list (with weights) at u. */
export function pickEntry(list, u) { return list[pickWeighted(list, u)]; }

/**
 * Uniform scale that makes a model of size `dims` ({x, y, z} metres) fit inside a box of `box` ({x, y, z} full extents)
 * times `fill`. A zero or missing box axis does not limit.
 */
export function fitScale(dims, box, fill = 1) {
  let s = Infinity;
  for (const k of ['x', 'y', 'z']) if (box[k] > 0 && dims[k] > 0) s = Math.min(s, (box[k] * fill) / dims[k]);
  return Number.isFinite(s) ? s : 1;
}

/** Scale that makes a model's longest side `size` metres. */
export function sizeScale(dims, size) { return size / Math.max(dims.x, dims.y, dims.z, 1e-6); }

/** Scale that makes a model `size` metres tall. */
export function heightScale(dims, size) { return size / Math.max(dims.y, 1e-6); }

/**
 * The model, as a seeded pick, for an outpost crate piece (hx, hz half extents): long pieces take the large models.
 * `u` is the piece's seeded random number.
 */
export function outpostCrateModel(piece, u) {
  const C = PROPKIT.outpostCrate, a = Math.max(piece.hx, piece.hz), b = Math.min(piece.hx, piece.hz);
  return pickName(a > b * C.longRatio ? C.long : C.square, u);
}

/**
 * Yaw (rad) that lays a model's long axis (local x) along the piece's long axis. `yaw` is the piece's own yaw as the
 * outposts view uses it (local x of the piece), so the model turns by a quarter when the piece is longer in z.
 */
export function crateTurn(piece) { return piece.hz > piece.hx * 1.05 ? Math.PI / 2 : 0; }

/**
 * Extra dressing for one outpost: [{ name, x, z, ry, lean, size }] in world space, from the outpost's id and spot only.
 * `blocked(x, z, pad)` says whether a point is on a wall or crate footprint. Deterministic.
 */
export function outpostExtras(o, blocked) {
  const E = PROPKIT.outpostExtras;
  const seed = (Math.imul(Math.round(o.x), 73856093) ^ Math.imul(Math.round(o.z), 19349663) ^ E.seedSalt) | 0;
  let n = 0;
  const rnd = () => hash2(n++, seed, 0x2f1d);
  const count = E.count[0] + Math.floor(rnd() * (E.count[1] - E.count[0] + 1));
  const out = [];
  for (let i = 0; i < count; i++) {
    const e = pickEntry(E.list, rnd());
    for (let k = 0; k < 10; k++) {
      const a = rnd() * Math.PI * 2, r = E.radius * (0.25 + rnd() * 0.75);
      const x = o.x + Math.cos(a) * r, z = o.z + Math.sin(a) * r;
      if (blocked(x, z, E.pad)) continue;
      out.push({ name: e.name, x, z, ry: rnd() * Math.PI * 2, lean: (rnd() - 0.5) * 2 * Math.min(E.tilt, e.lean ?? E.tilt), size: e.size });
      break;
    }
  }
  return out;
}

/** True when `?procprops` is in a query string. */
export function procPropsRequested(search) { return /(^|[?&])procprops(=|&|$)/.test(search || ''); }
