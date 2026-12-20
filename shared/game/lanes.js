// Lanes (docs/DESIGN.md §8.7): the seeded lane network of a match map, and the shape queries the terrain, physics, nav and
// every placer read. Pure: no match state. Numbers: lanes-data.js.
//
// generateLanes() draws the network from a stream of its own (seed ^ LANES.seedSalt) as plain data (map.lanes: it is never
// sent, both sides draw it from the seed). laneShape() turns that data into a cached shape: edge(x, z) is the signed distance
// (m) from the walkable ground's edge (negative inside a keep, lane, pocket or the hub; positive in the highland), relief()
// the cliff height the terrain adds there, walkable() / snap() what placers use. The edge wanders by a noise that is the same
// at a point and its point reflection, so the two halves of the map stay exact mirrors.

import { createNoise2D } from 'simplex-noise';
import { mulberry32, smoothstep } from '../terrain.js';
import { LANES as L } from './lanes-data.js';

const lerp = (a, b, t) => a + (b - a) * t;
const pick = ([a, b], r) => a + (b - a) * r;

/**
 * The lane network of a map with { seed, angle, bases } (bases at ±baseDistance on the u axis). Returns
 * { hub { x, z, r }, bowls [{ team, x, z, r }], paths [{ id, team, lane, name, pts [{ x, z, w }] }], pockets [{ x, z, r, path }],
 *   gates [{ team, lane, x, z, dx, dz, w }], fieldSites [{ kind: 'flank' | 'home', lane, x, z }] (team 0's half), wells [{ x, z }]
 *   (team 0's half), name }.
 * paths: a polyline each; w = half the walkable width at that point (segments interpolate it). gates: the mouth of each access
 * lane at the edge of the keep, (dx, dz) pointing out.
 */
export function generateLanes(map) {
  const rnd = mulberry32((map.seed ^ L.seedSalt) >>> 0);
  const cu = Math.cos(map.angle), su = Math.sin(map.angle);
  const toWorld = (u, v) => ({ x: u * cu - v * su, z: u * su + v * cu });
  const toUV = (x, z) => ({ u: x * cu + z * su, v: -x * su + z * cu });
  const b0 = map.bases.find((b) => b.team === 0) ?? map.bases[0];
  const base = toUV(b0.x, b0.z);   // (−baseDistance, 0)

  const half = [];                  // team 0's two lanes, in (u, v)
  for (let lane = 0; lane < 2; lane++) {
    const sv = lane === 0 ? 1 : -1;
    const ang = pick(L.gate.angle, rnd()) * sv;
    const dir = { u: Math.cos(ang), v: Math.sin(ang) };
    const at = (r) => ({ u: base.u + dir.u * r, v: base.v + dir.v * r });
    const field = { u: pick(L.field.u, rnd()), v: pick(L.field.v, rnd()) * sv };
    const bend = { u: pick(L.bend.u, rnd()), v: pick(L.bend.v, rnd()) * sv };
    const wMid = [pick(L.laneHalfWidth, rnd()), pick(L.laneHalfWidth, rnd())];
    const g0 = at(L.gate.from), g1 = at(L.gate.to);
    // gate (narrow) → a lane-width point between the gate and the field → the field clearing → the bend → the hub's centre.
    const mid = { u: lerp(g1.u, field.u, 0.5), v: lerp(g1.v, field.v, 0.5) };
    const pts = [
      { ...g0, w: L.gate.halfWidth },
      { ...g1, w: L.gate.halfWidth },
      { ...mid, w: wMid[0] },
      { ...field, w: L.field.halfWidth },
      { u: lerp(field.u, bend.u, 0.5), v: lerp(field.v, bend.v, 0.5), w: wMid[1] },
      { ...bend, w: L.bend.halfWidth },
      { u: 0, v: 0, w: L.entryHalfWidth },
    ];
    const pocketN = Math.round(pick(L.pockets.perLane, rnd()));
    const pockets = [];
    // Spread along the lane: pocket k is drawn in the k-th of `max` equal stretches of L.pockets.t, sides alternating from a drawn start.
    const max = L.pockets.perLane[1], [t0, t1] = L.pockets.t, side0 = rnd() < 0.5 ? -1 : 1;
    for (let k = 0; k < max; k++) {
      const t = t0 + (t1 - t0) * (k + rnd()) / max, r = pick(L.pockets.radius, rnd());
      if (k < pocketN) pockets.push({ t, side: k % 2 ? -side0 : side0, r });
    }
    half.push({ lane, dir, gate: at(L.bowl.radius), pts, field, pockets });
  }

  const paths = [], pockets = [], gates = [], fieldSites = [];
  const reflect = (p) => ({ x: -p.x, z: -p.z });
  for (const h of half) {
    const pts = h.pts.map((p) => ({ ...toWorld(p.u, p.v), w: p.w }));
    const g = toWorld(h.gate.u, h.gate.v), gd = toWorld(h.dir.u, h.dir.v);
    paths.push({ id: `L${h.lane}`, team: 0, lane: h.lane, name: L.names.lanes[0][h.lane], pts });
    paths.push({ id: `L${h.lane + 2}`, team: 1, lane: h.lane, name: L.names.lanes[1][h.lane], pts: pts.map((p) => ({ ...reflect(p), w: p.w })) });
    gates.push({ team: 0, lane: h.lane, x: g.x, z: g.z, dx: gd.x, dz: gd.z, w: L.gate.halfWidth });
    gates.push({ team: 1, lane: h.lane, x: -g.x, z: -g.z, dx: -gd.x, dz: -gd.z, w: L.gate.halfWidth });
    const f = toWorld(h.field.u, h.field.v);
    fieldSites.push({ kind: h.lane === 0 ? 'flank' : 'home', lane: h.lane, x: f.x, z: f.z });
    for (const pk of h.pockets) {
      // On the lane past its gate: from the gate's end (point 1) to the hub's centre (the last point).
      const q = pointAlong(pts.slice(1), pk.t);
      const off = q.w + pk.r - L.pockets.overlap;
      const c = { x: q.x + q.nx * off * pk.side, z: q.z + q.nz * off * pk.side, r: pk.r };
      pockets.push({ ...c, path: `L${h.lane}` }, { ...reflect(c), r: pk.r, path: `L${h.lane + 2}` });
    }
  }
  const bowls = map.bases.map((b) => ({ team: b.team, x: b.x, z: b.z, r: L.bowl.radius }));
  const lanes = { hub: { x: 0, z: 0, r: L.hub.radius }, bowls, paths, pockets, gates, fieldSites, name: L.names.hub };

  // Wells for team 0's half (team 1 gets the reflection), from the shape: each anchor resolved and pulled onto walkable ground.
  const shape = laneShape(lanes, map.seed);
  // The Control Field clearings (lane fields of both halves and both spots of the centre field): lane wells keep clear of them.
  const fields = [...fieldSites.flatMap((f) => [f, reflect(f)]), toWorld(0, L.centreField.v), toWorld(0, -L.centreField.v)];
  const clear = (p) => fields.every((f) => Math.hypot(p.x - f.x, p.z - f.z) >= L.wellFieldMin);
  lanes.wells = L.wells.map((w) => {
    const j = L.wellJitter, jx = (rnd() - 0.5) * 2 * j, jz = (rnd() - 0.5) * 2 * j;
    const put = (p) => shape.snap(p.x + jx, p.z + jz, 10);
    if (w.bowl) return put(toWorld(base.u + Math.cos(w.angle) * w.r, base.v + Math.sin(w.angle) * w.r)); // off the line to the enemy (+u)
    if (w.hub) return put(toWorld(w.u, w.v));
    // On a lane: its anchor, else the nearest share along the lane that is clear of the fields.
    const path = paths.find((q) => q.team === 0 && q.lane === w.lane);
    const at = (t) => { const q = pointAlong(path.pts.slice(1), t); return put({ x: q.x + q.nx * q.w * w.side, z: q.z + q.nz * q.w * w.side }); };
    for (let k = 0; k <= 16; k++) {
      const t = w.t + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.06;
      if (t < 0.02 || t > 0.98) continue;
      const p = at(t);
      if (clear(p)) return p;
    }
    return at(w.t);
  });
  return lanes;
}

/** The point a fraction t (0..1, by length) along a polyline of { x, z, w }: { x, z, w, nx, nz } with (nx, nz) the unit normal (left of travel). */
export function pointAlong(pts, t) {
  let total = 0;
  const lens = [];
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z); lens.push(d); total += d; }
  let s = Math.max(0, Math.min(1, t)) * total;
  for (let i = 0; i < lens.length; i++) {
    if (s <= lens[i] || i === lens.length - 1) {
      const a = pts[i], b = pts[i + 1], k = lens[i] > 0 ? Math.min(1, s / lens[i]) : 0;
      const dx = (b.x - a.x) / (lens[i] || 1), dz = (b.z - a.z) / (lens[i] || 1);
      return { x: lerp(a.x, b.x, k), z: lerp(a.z, b.z, k), w: lerp(a.w, b.w, k), nx: -dz, nz: dx };
    }
    s -= lens[i];
  }
  const p = pts[pts.length - 1];
  return { x: p.x, z: p.z, w: p.w, nx: 0, nz: 0 };
}

/** Terrain options of a map (flats: override map.flats, for placers that add their own while they draw). */
export function terrainOpts(map, flats = map.flats) {
  return { flats, arena: { radius: map.radius }, lanes: map.lanes ? laneShape(map.lanes, map.seed) : null };
}

/** Pulls a point onto the walkable ground of a lane map with `margin` m to spare (unchanged on an open map). */
export function onLanes(map, p, margin = 0) {
  return map.lanes ? laneShape(map.lanes, map.seed).snap(p.x, p.z, margin) : p;
}

/** Lane maps: points other placers keep clear of (the clearings of the lane fields, both halves). Empty on an open map. */
export function reservedSites(map) {
  if (!map.lanes) return [];
  // Both spots the centre field may take (fields-map.js draws its side later), then the lane fields of both halves.
  const cu = Math.cos(map.angle), su = Math.sin(map.angle), v = L.centreField.v;
  const centre = [{ x: -v * su, z: v * cu }, { x: v * su, z: -v * cu }];
  return [...centre, ...map.lanes.fieldSites.flatMap((f) => [{ x: f.x, z: f.z }, { x: -f.x, z: -f.z }])];
}

/**
 * Lane maps: the points a placer tries when its own search around a layout point finds nothing valid, nearest to `near`
 * first: every `step` m along each lane of team 0's half and the centres of its pockets (callers mirror them). Empty on an open map.
 */
export function laneCandidates(map, near, step = L.place.candidateStep) {
  if (!map.lanes) return [];
  const out = [];
  for (const path of map.lanes.paths) {
    if (path.team !== 0) continue;
    let len = 0;
    for (let i = 1; i < path.pts.length; i++) len += Math.hypot(path.pts[i].x - path.pts[i - 1].x, path.pts[i].z - path.pts[i - 1].z);
    const n = Math.max(1, Math.ceil(len / step));
    for (let i = 0; i <= n; i++) { const q = pointAlong(path.pts, i / n); out.push({ x: q.x, z: q.z }); }
  }
  for (const p of map.lanes.pockets) if (p.path === 'L0' || p.path === 'L1') out.push({ x: p.x, z: p.z });
  for (const b of map.lanes.bowls) if (b.team === 0) out.push({ x: b.x, z: b.z });
  const d = (p) => Math.hypot(p.x - near.x, p.z - near.z);
  return out.sort((a, b) => d(a) - d(b));
}

/** Is (x, z) walkable with `margin` m to spare? Always true on an open map. */
export function walkableOn(map, x, z, margin = 0) {
  return !map.lanes || laneShape(map.lanes, map.seed).walkable(x, z, margin);
}

/** Lane maps: metres from (x, z) to the nearest lane's centre line (either team's half). Infinity on an open map. */
export function laneCentreDist(map, x, z) {
  if (!map.lanes) return Infinity;
  let best = Infinity;
  for (const path of map.lanes.paths) {
    const pts = path.pts;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / l2));
      best = Math.min(best, Math.hypot(x - a.x - ex * t, z - a.z - ez * t));
    }
  }
  return best;
}

/**
 * Lane maps: does the straight walk from (x0, z0) to (x1, z1) stay on walkable ground (below the cliff foot), sampled every
 * `step` m? Always true on an open map (`terrain.lanes` unset). Units that steer straight near a goal check this first.
 */
export function walkableLine(terrain, x0, z0, x1, z1, step) {
  if (!terrain.lanes) return true;
  const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / step);
  for (let k = 1; k <= n; k++) {
    const f = k / n;
    if (!terrain.walkable(x0 + (x1 - x0) * f, z0 + (z1 - z0) * f, -L.block)) return false;
  }
  return true;
}

// ------------------------------------------------------------------ the shape

const SHAPES = new WeakMap();

/** The cached shape of a lane network (map.lanes) on a seed. */
export function laneShape(lanes, seed) {
  let s = SHAPES.get(lanes);
  if (!s) { s = new LaneShape(lanes, seed); SHAPES.set(lanes, s); }
  return s;
}

class LaneShape {
  constructor(lanes, seed) {
    this.lanes = lanes;
    const rnd = mulberry32(((seed >>> 0) ^ L.seedSalt ^ 0x5a5a) >>> 0);
    this.nEdge = createNoise2D(rnd);
    this.nCliff = createNoise2D(rnd);
    // Primitives: circles { kind: 0, x, z, r } and tapered capsules { kind: 1, ax, az, bx, bz, wa, wb, len, ux, uz }.
    const prims = [];
    prims.push({ kind: 0, x: lanes.hub.x, z: lanes.hub.z, r: lanes.hub.r });
    for (const b of lanes.bowls) prims.push({ kind: 0, x: b.x, z: b.z, r: b.r });
    for (const p of lanes.pockets) prims.push({ kind: 0, x: p.x, z: p.z, r: p.r });
    for (const path of lanes.paths) {
      for (let i = 1; i < path.pts.length; i++) {
        const a = path.pts[i - 1], b = path.pts[i];
        const len = Math.hypot(b.x - a.x, b.z - a.z) || 1e-6;
        prims.push({ kind: 1, ax: a.x, az: a.z, bx: b.x, bz: b.z, wa: a.w, wb: b.w, len, ux: (b.x - a.x) / len, uz: (b.z - a.z) / len });
      }
    }
    this.prims = prims;
    this.key = `lanes:${seed >>> 0}:${prims.length}:${prims.map((p) => (p.kind ? p.ax + p.bz : p.x + p.r).toFixed(1)).join(',')}`;
    // Lookup grid: each cell lists the primitives that can be within `reach` m of the walkable edge anywhere in it.
    const C = L.index.cell;
    this.reach = L.cliff.ramp + L.edge.amp + 2;
    let ext = 0;
    for (const p of prims) {
      ext = Math.max(ext, p.kind ? Math.max(Math.abs(p.ax), Math.abs(p.az), Math.abs(p.bx), Math.abs(p.bz)) + Math.max(p.wa, p.wb) : Math.max(Math.abs(p.x), Math.abs(p.z)) + p.r);
    }
    ext += this.reach + C;
    this.C = C; this.origin = -ext; this.n = Math.ceil((2 * ext) / C);
    this.cells = new Array(this.n * this.n);
    const half = C * Math.SQRT1_2;
    for (let j = 0; j < this.n; j++) {
      for (let i = 0; i < this.n; i++) {
        const cx = this.origin + (i + 0.5) * C, cz = this.origin + (j + 0.5) * C;
        const list = prims.filter((p) => this.raw(p, cx, cz) <= half + this.reach);
        this.cells[j * this.n + i] = list.length ? list : null;
      }
    }
  }

  /** Signed distance from (x, z) to primitive p's walkable edge (no noise): negative inside. */
  raw(p, x, z) {
    if (p.kind === 0) return Math.hypot(x - p.x, z - p.z) - p.r;
    const t = Math.max(0, Math.min(p.len, (x - p.ax) * p.ux + (z - p.az) * p.uz));
    const qx = p.ax + p.ux * t, qz = p.az + p.uz * t;
    return Math.hypot(x - qx, z - qz) - lerp(p.wa, p.wb, t / p.len);
  }

  /** Noise that is the same at (x, z) and (−x, −z), in [−1, 1]. */
  sym(noise, x, z, f) { return (noise(x * f, z * f) + noise(-x * f, -z * f)) * 0.5; }

  /**
   * Signed distance (m) from the edge of the walkable ground: negative inside a keep, lane, pocket or the hub, positive out in
   * the highland. Far from every lane it returns `reach` (enough for the full cliff).
   */
  edge(x, z) {
    const i = Math.floor((x - this.origin) / this.C), j = Math.floor((z - this.origin) / this.C);
    if (i < 0 || j < 0 || i >= this.n || j >= this.n) return this.reach;
    const list = this.cells[j * this.n + i];
    if (!list) return this.reach;
    let d = Infinity;
    for (let k = 0; k < list.length; k++) { const v = this.raw(list[k], x, z); if (v < d) d = v; }
    if (d > this.reach) return this.reach;
    return d + this.sym(this.nEdge, x, z, L.edge.freq) * L.edge.amp;
  }

  /** Height the cliffs add at (x, z): 0 on walkable ground, rising over `ramp` m past the edge to the highland. */
  relief(x, z) {
    const d = this.edge(x, z);
    if (d <= 0) return 0;
    const H = L.cliff.height + this.sym(this.nCliff, x, z, L.cliff.freq) * L.cliff.vary;
    return H * smoothstep(0, L.cliff.ramp, d);
  }

  /** On walkable ground with `margin` m to spare from the cliff foot? */
  walkable(x, z, margin = 0) { return this.edge(x, z) <= -margin; }

  /**
   * The nearest point to (x, z) that is walkable with `margin` m to spare (itself if it is): pulled towards the axis of the
   * nearest keep, lane, pocket or hub. Falls back to that axis point when the noise leaves no room.
   */
  snap(x, z, margin = 0) {
    if (this.walkable(x, z, margin)) return { x, z };
    let best = null, bd = Infinity;
    const slack = L.edge.amp + 0.5;
    for (const p of this.prims) {
      let qx, qz, w;
      if (p.kind === 0) { qx = p.x; qz = p.z; w = p.r; } else {
        const t = Math.max(0, Math.min(p.len, (x - p.ax) * p.ux + (z - p.az) * p.uz));
        qx = p.ax + p.ux * t; qz = p.az + p.uz * t; w = lerp(p.wa, p.wb, t / p.len);
      }
      const d = Math.hypot(x - qx, z - qz), room = Math.max(0, w - margin - slack);
      const k = d > room ? room / d : 1;
      const cx = qx + (x - qx) * k, cz = qz + (z - qz) * k;
      const cost = Math.hypot(x - cx, z - cz) + (room <= 0 ? 1000 : 0);
      if (cost < bd && this.walkable(cx, cz, margin)) { bd = cost; best = { x: cx, z: cz }; }
    }
    if (best) return best;
    // Nothing with that margin: the axis point of the widest nearby primitive.
    let q = null, qd = Infinity;
    for (const p of this.prims) {
      const d = this.raw(p, x, z);
      if (d < qd) { qd = d; q = p; }
    }
    if (q.kind === 0) return { x: q.x, z: q.z };
    const t = Math.max(0, Math.min(q.len, (x - q.ax) * q.ux + (z - q.az) * q.uz));
    return { x: q.ax + q.ux * t, z: q.az + q.uz * t };
  }
}
