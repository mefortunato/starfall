// Build rules shared by the simulation and the commander's placement ghost. Both call the
// same canPlace(), so a green ghost is a placement the server will accept.

import { SEA_LEVEL } from '../constants.js';
import { STRUCTURES, footprintCircles, structureName } from './data.js';
import { DEPOT, ECONOMY_TEXT } from './economy-data.js';

/** Completed structure types of a team, as a Set. structures: iterable of structure records. */
export function teamTech(structures, team) {
  const tech = new Set();
  for (const s of structures) if (s.team === team && s.progress >= 1) tech.add(s.type);
  return tech;
}

/** True if (x, z) is inside the team's territory. */
export function inTerritory(structures, team, x, z) {
  for (const s of structures) {
    if (s.team !== team || (s.site && s.progress < 1)) continue; // N6d: an unfinished construction site claims no ground yet
    const r = STRUCTURES[s.type].territory;
    if (r && (s.x - x) ** 2 + (s.z - z) ** 2 <= r * r) return true;
  }
  return false;
}

/** The free well within snap distance of (x, z), or null. */
export function wellAt(wells, structures, x, z, snap = 6) {
  let best = null, bd = snap * snap;
  for (const w of wells) {
    const d = (w.x - x) ** 2 + (w.z - z) ** 2;
    if (d < bd) { bd = d; best = w; }
  }
  if (!best) return null;
  for (const s of structures) if (s.type === 'extractor' && s.well === best.id) return null;
  return best;
}

/**
 * Can `team` build `type` at (x, z) turned by rot? Returns { ok, reason, x, z } (an
 * extractor snaps onto its well, so x/z may change).
 * ctx: { structures (iterable), wells, terrain, radius (arena), flux, tech (Set), pads?, seams? }. ctx.seams (N6d): the ore seams a depot must stand near. ctx.pads (field-pads.js padRules, P3.3) lets
 * Control Field pads take buildings: a pad ignores the territory rule and the team limit, and the rest of a field's zone takes none.
 */
export function canPlace(ctx, team, type, x, z, rot) {
  const def = STRUCTURES[type];
  if (!def || def.buildable === false) return { ok: false, reason: 'Cannot build that' };
  const missing = (def.req || []).filter((r) => !ctx.tech.has(r));
  if (missing.length) return { ok: false, reason: `Requires ${missing.map((m) => structureName(m, team)).join(', ')}` };
  if (ctx.flux < def.cost) return { ok: false, reason: 'Not enough flux' };
  const structures = [...ctx.structures];
  const pad = ctx.pads?.rule(team, type, x, z) ?? null; // P3.3: null = no field here
  if (pad && !pad.ok) return { ok: false, reason: pad.reason };
  if (pad) { x = pad.x; z = pad.z; }
  if (def.max && (!pad || def.unique) && structures.filter((s) => s.team === team && s.type === type && (def.unique || !ctx.pads?.on(s))).length >= def.max) {
    return { ok: false, reason: `Limit of ${def.max}` };
  }
  let well = null;
  if (def.onWell) {
    well = wellAt(ctx.wells, structures, x, z);
    if (!well) return { ok: false, reason: 'Must be placed on a free flux well' };
    x = well.x; z = well.z; rot = 0;
  }
  if (Math.hypot(x, z) > ctx.radius - 75) return { ok: false, reason: 'Too close to the edge of the map' };
  // N6d: a depot (STRUCTURES.depot.depot) must stand near an ore seam (ctx.seams: the map's seams, economy-data.js DEPOT.seamRange) and
  // then needs no territory: it is the forward drop-off.
  const nearSeam = def.depot && (ctx.seams ?? []).some((q) => (q.x - x) ** 2 + (q.z - z) ** 2 <= DEPOT.seamRange ** 2);
  if (def.depot && !nearSeam) return { ok: false, reason: ECONOMY_TEXT.nearSeam };
  if (!def.onWell && !pad && !nearSeam && !inTerritory(structures, team, x, z)) return { ok: false, reason: 'Outside your territory' };

  const circles = footprintCircles(type, x, z, rot);
  // Ground: dry, and level enough under the footprint.
  let lo = Infinity, hi = -Infinity;
  for (const c of circles) {
    for (let k = 0; k < 5; k++) {
      const a = k * Math.PI * 2 / 5;
      const r = k === 4 ? 0 : c.r;
      const h = ctx.terrain.heightAt(c.x + Math.cos(a) * r, c.z + Math.sin(a) * r);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
  }
  if (lo < SEA_LEVEL + 0.2) return { ok: false, reason: 'Cannot build in the acid sea' };
  // Lane maps: the whole footprint stands on the lane floor, not up the cliffs (the steepness test misses a cliff's foot).
  if (ctx.terrain.walkable && circles.some((c) => !ctx.terrain.walkable(c.x, c.z, c.r * 0.5))) return { ok: false, reason: 'Too close to the cliffs' };
  if (hi - lo > (def.wall ? 2.5 : 3.5)) return { ok: false, reason: 'Ground too steep' };

  for (const s of structures) {
    for (const a of footprintCircles(s.type, s.x, s.z, s.rot)) {
      for (const b of circles) {
        const gap = STRUCTURES[s.type].wall && def.wall ? 0 : 1;
        if ((a.x - b.x) ** 2 + (a.z - b.z) ** 2 < (a.r + b.r + gap) ** 2) return { ok: false, reason: 'Blocked by a structure' };
      }
    }
  }
  if (!def.onWell) {
    for (const w of ctx.wells) {
      for (const b of circles) if ((w.x - b.x) ** 2 + (w.z - b.z) ** 2 < (b.r + 5) ** 2) return { ok: false, reason: 'Keep flux wells clear' };
    }
  }
  return { ok: true, x, z, rot, well: well?.id ?? null };
}

/** Ground height to stand a structure on: the lowest point under its footprint, so it never floats. */
export function structureGround(terrain, type, x, z, rot) {
  let lo = Infinity;
  for (const c of footprintCircles(type, x, z, rot)) {
    for (let k = 0; k < 5; k++) {
      const a = k * Math.PI * 2 / 5;
      const r = k === 4 ? 0 : c.r * 0.8;
      lo = Math.min(lo, terrain.heightAt(c.x + Math.cos(a) * r, c.z + Math.sin(a) * r));
    }
  }
  return lo;
}

/** True if a friendly shield pylon covers the structure. */
export function shielded(structures, s) {
  if (s.type === 'pylon') return false;
  for (const p of structures) {
    if (p.type !== 'pylon' || p.team !== s.team || p.progress < 1) continue;
    const r = STRUCTURES.pylon.shield;
    if ((p.x - s.x) ** 2 + (p.z - s.z) ** 2 <= r * r) return true;
  }
  return false;
}
