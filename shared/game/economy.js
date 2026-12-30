// Pure rules of the resource economy (N.6, DESIGN §17.7; numbers in economy-data.js): where the ore seams are, what a gather
// takes, how a seam regrows. No match state here: systems/gathering.js applies these, tests and tools can call them alone.
// Placement is deterministic from the match seed through its own mulberry32 stream (never Math.random), and every site is
// mirrored through the centre, so both teams get the same seams and wells, nests, camps and outposts never move.

import { SEA_LEVEL } from '../constants.js';
import { mulberry32 } from '../terrain.js';
import { ECONOMY as E } from './economy-data.js';
import { walkableOn, onLanes } from './lanes.js';
import { LANES } from './lanes-data.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * The seams of a map: [{ id, x, z, kind, side, pair }], team 0's half first ('m0'...), then their reflections. `terrain` is the
 * match terrain; `map` has bases, wells, nests, angle, radius and (when the camps system ran first) camps and outposts.
 * Sites that find no valid ground are dropped together with their mirror, so the pairs stay equal.
 */
export function generateSeams(map, terrain) {
  const rnd = mulberry32((map.seed ^ E.seedSalt) >>> 0);
  const P = E.place;
  const cu = Math.cos(map.angle), su = Math.sin(map.angle);
  const toWorld = (u, v) => ({ x: u * cu - v * su, z: u * su + v * cu });
  const placed = [];
  const nests = map.nests ?? [], outposts = map.outposts ?? [], camps = map.camps ?? [];

  const dry = (p) => {
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < 9; k++) {
      const a = k * Math.PI * 2 / 8, r = k === 8 ? 0 : E.place.footprint;
      const h = terrain.heightAt(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    return lo >= SEA_LEVEL + P.minAboveSea && hi - lo <= P.maxSlope;
  };
  // A half-site is usable when it clears bases, wells, nests, (outposts), other seams and the arena edge; both halves must.
  const okAt = (p, free, { nestMin, campMin }) => Math.hypot(p.x, p.z) <= map.radius - P.edgeMargin
    && map.bases.every((b) => flat(p, b) >= P.baseMin)
    && map.wells.every((w) => flat(p, w) >= P.wellMin)
    && nests.every((n) => flat(p, n) >= nestMin)
    && (free || outposts.every((o) => flat(p, o) >= P.outpostMin))
    && (free || camps.every((o) => flat(p, o) >= campMin))
    && placed.every((q) => flat(p, q) >= P.seamMin)
    && walkableOn(map, p.x, p.z, P.footprint + 3)
    && dry(p);
  const valid = (p, free, rule) => okAt(p, free, rule) && okAt({ x: -p.x, z: -p.z }, free, rule);
  // Lane maps keep seams farther from nests and camps where there is room, then fall back to the open-map rules.
  const S = LANES.place.seams, open = { nestMin: P.nestMin, campMin: 0 };
  const rules = map.lanes ? [{ nestMin: S.nestMin, campMin: S.campMin }, { nestMin: P.nestMin, campMin: S.campHard }, open] : [open];

  const offsets = [[0, 0]];
  for (let r = P.step; r <= P.maxRadius; r += P.step) {
    for (let i = 0; i < P.angles; i++) offsets.push([Math.cos(i / P.angles * Math.PI * 2) * r, Math.sin(i / P.angles * Math.PI * 2) * r]);
  }

  const half = []; // { x, z, kind }
  const settle = (cx, cz, kind, free) => {
    if (map.lanes) ({ x: cx, z: cz } = onLanes(map, { x: cx, z: cz }, P.footprint + 3)); // a lane map starts from walkable ground
    for (const rule of rules) for (const [dx, dz] of offsets) {
      const p = { x: cx + dx, z: cz + dz };
      if (!valid(p, free, rule)) continue;
      placed.push(p, { x: -p.x, z: -p.z });
      half.push({ x: p.x, z: p.z, kind });
      return true;
    }
    return false;
  };

  for (const kind of ['safe', 'flank']) {
    for (const [u0, v0] of E.kinds[kind].at) {
      // Every roll is drawn whether or not the site is usable, so one dropped pair never shifts the others.
      const ju = (rnd() - 0.5) * 2 * E.jitter, jv = (rnd() - 0.5) * 2 * E.jitter;
      const c = toWorld(u0 + ju, v0 + jv);
      settle(c.x, c.z, kind, false);
    }
  }
  // Beside camps or outposts: team 0's half of each source, nearest to the team-0 stronghold first, `count` in total.
  const C = E.kinds.camp;
  const home = map.bases[0];
  const anchors = [];
  for (const src of C.sources) {
    const list = (src === 'camps' ? map.camps : src === 'outposts' ? map.outposts : null) ?? [];
    anchors.push(...list.filter((o) => (o.side ?? 0) === 0).sort((a, b) => flat(a, home) - flat(b, home)));
  }
  let made = 0;
  for (const a of anchors) {
    if (made >= C.count) break;
    const ang = rnd() * Math.PI * 2, d = C.offset[0] + rnd() * (C.offset[1] - C.offset[0]);
    if (settle(a.x + Math.cos(ang) * d, a.z + Math.sin(ang) * d, 'camp', true)) made++;
  }

  const out = half.map((h, i) => ({ id: `m${i}`, x: h.x, z: h.z, kind: h.kind, side: 0, pair: i }));
  half.forEach((h, i) => out.push({ id: `m${half.length + i}`, x: -h.x, z: -h.z, kind: h.kind, side: 1, pair: i }));
  return out;
}

/** A seam's full stock. */
export const stockOf = (kind) => E.kinds[kind].stock;

/** What one gather takes at a seam holding `stock` for a soldier carrying `carried`: the ore (flux-worth), 0 if none can be. */
export function gatherAmount(kind, stock, carried, capacity = E.carry.capacity) {
  const room = Math.max(0, capacity - carried);
  return Math.max(0, Math.min(E.kinds[kind].chunk, stock, room));
}

/** A seam's stock after `dt` seconds of regrowth (never above its full stock). */
export function regrown(kind, stock, dt) {
  const k = E.kinds[kind];
  return Math.min(k.stock, stock + k.regrow * dt);
}

/** The speed multiplier a carry of `ore` gives (the slow applies only while full). */
export const carrySpeed = (ore, capacity = E.carry.capacity) => (ore >= capacity ? E.carry.fullSpeed : 1);
export const isFull = (ore, capacity = E.carry.capacity) => ore >= capacity;

/** The seam within `range` m of (x, z) (nearest), or null. seams = [{ x, z, ... }]. */
export function seamNear(seams, x, z, range = E.gather.range) {
  let best = null, bd = range;
  for (const s of seams) {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d <= bd) { bd = d; best = s; }
  }
  return best;
}
