// The ruined parts of an outpost: weathered stone, wood and rust helpers, the landmark on the watch platform (bell tower, windpump or
// broken dome), arches, the old paved plaza, bare rafters and the ivy. Used by systems/outposts-view.js; tunables: outpost-ruin-data.js.
// Everything is seeded (hash2), never Math.random: every client draws the same ruin.

import * as THREE from 'three';
import { hash2 } from '../../shared/terrain.js';
import { OUTPOSTS_LOOK as LOOK } from '../../shared/game/outposts-data.js';
import { SURF, prep, place, paint, jitter, reshade, slab, beam, col, hash3 } from './props.js';
import { RUIN } from './outpost-ruin-data.js';

const P = RUIN.palette;
export const PAL = {
  stone: P.stone.map(col), stoneDark: col(P.stoneDark), rust: P.rust.map(col), slate: P.slate.map(col), bronze: col(P.bronze),
  iron: col(P.iron), wood: P.wood.map(col), moss: col(P.moss), dirt: col(P.dirt),
};
export const pick = (list, k) => list[Math.min(list.length - 1, Math.floor(k * list.length))];

/** Deterministic stream of [0, 1) from a seed. */
export function stream(seed) {
  let n = 0;
  return () => hash2(n++, seed | 0, 0x2f1d);
}

/** Weathers a stone geometry: per-vertex variation, sun-bleached crest, moss and damp stain at the foot. */
export function weather(g, base, ground, seed) {
  g.computeBoundingBox();
  const y0 = g.boundingBox.min.y, y1 = g.boundingBox.max.y;
  paint(g, (x, y, z, nx, ny, nz, out) => {
    const rel = Math.max(0, y - ground);
    out.copy(base).multiplyScalar((0.9 + hash3(x, y, z, seed) * 0.16) * (1 + (LOOK.topLight - 1) * Math.min(1, (y - y0) / Math.max(0.01, y1 - y0))));
    out.lerp(PAL.stoneDark, Math.max(0, 1 - rel / 1.4) * 0.3);                                   // damp, dark foot
    const moss = Math.max(0, 1 - rel / LOOK.mossHeight) * (0.35 + hash3(x * 2, 0, z * 2, seed) * 0.4);
    out.lerp(PAL.moss, Math.min(0.75, moss));
    if (ny > 0.6) out.lerp(PAL.moss, 0.3 * hash3(x * 3, 1, z * 3, seed + 3));                     // lichen on top faces
  });
  return g;
}

/** Rust colouring: weathered brown with darker pits and a pale dust at the top. */
export function rusty(g, base, seed) {
  paint(g, (x, y, z, nx, ny, nz, out) => {
    out.copy(base).multiplyScalar(0.82 + hash3(x, y, z, seed) * 0.34);
    if (ny > 0.6) out.lerp(PAL.dirt, 0.25);
  });
  return g;
}

export function woody(g, base, seed) {
  paint(g, (x, y, z, nx, ny, nz, out) => { out.copy(base).multiplyScalar(0.85 + hash3(x, y, z, seed) * 0.3); if (ny > 0.6) out.multiplyScalar(1.1); });
  return g;
}

export function stoneBox(w, h, d, color, ground, seed, t = {}, surf = SURF.masonry) {
  const g = slab(w, h, d, color, surf);
  jitter(g, 0.03, seed); reshade(g);
  place(g, t);
  return weather(g, color, ground, seed);
}

/** Lathe-like solid of revolution from [r, y] pairs, prepped. */
const turned = (pts, n, color, surf = SURF.metal) => prep(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n), color, surf);

/** Voussoirs of a round arch of inner radius r springing at (x, y, z), in the plane turned by ry; `keep(f)` drops fallen stones. */
export function arch(geos, ground, seed, { r, x = 0, y, z = 0, ry = 0, depth = 0.4, band = 0.34, n = 9, keep = () => true }) {
  for (let k = 0; k < n; k++) {
    const f = (k + 0.5) / n;
    if (!keep(f)) continue;
    const a = f * Math.PI, rr = r + band / 2, base = PAL.stone[(k + seed) % PAL.stone.length];
    const g = slab(Math.PI * rr / n * 1.02, band, depth, base, SURF.plain);
    g.translate(0, -band / 2, 0); jitter(g, 0.015, seed + k); reshade(g);
    place(g, { rz: a - Math.PI / 2 }); g.translate(Math.cos(a) * rr, Math.sin(a) * rr, 0);
    place(g, { ry, x, y, z });
    geos.push(weather(g, base, ground, seed + k));
  }
}

const RING = (r, tube, color, n = 24) => prep(new THREE.TorusGeometry(r, tube, 5, n), color, SURF.metal);

/**
 * The landmark over a watch platform, in the tower piece's local frame (deck at y = top, half = its half size). Static parts go to
 * `geos`; returns the moving part { geometry, x, y, z, ry, kind } or null. Everything over the deck is thin or above head height.
 */
export function landmark(kind, half, top, ground, seed, geos) {
  const c = half - 0.3, corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const piers = (heights) => corners.forEach(([sx, sz], i) => {
    const h = heights[i], b = PAL.stone[(i + seed) % 5];
    geos.push(stoneBox(0.56, h, 0.56, b, ground, seed + i, { x: sx * c, z: sz * c, y: top }));
    if (h > 2.5) geos.push(stoneBox(0.72, 0.18, 0.72, b, ground, seed + i + 9, { x: sx * c, z: sz * c, y: top + h - 0.05 }, SURF.plain));
  });
  if (kind === 'bell') {
    piers([3.1, 3.1, 3.1, 1.5]);
    const y = top + 3.2;
    // round arches between the piers; the one towards the broken pier has fallen, with its springers left
    const span = c - 0.3;
    for (const [x, z, ry, side] of [[0, -c, 0, 0], [c, 0, Math.PI / 2, 1], [0, c, 0, 2], [-c, 0, Math.PI / 2, 3]]) {
      arch(geos, ground, seed + side * 11, { r: span - 0.05, x, y: y - 0.02, z, ry, depth: 0.5, band: 0.42, n: 11, keep: (f) => side < 2 || (side === 2 ? f < 0.36 : f > 0.7) });
      if (side < 2) for (let k = 0; k < 4; k++) {   // the wall over the arch, stepping down where it broke
        const u = -c + (k + 0.5) * c / 2, h = 2.35 - (side === 0 ? k : 3 - k) * 0, lo = Math.sqrt(Math.max(0, (span + 0.36) ** 2 - u * u)) - 0.15, hi = h - hash2(k, seed, side) * 0.5;
        if (hi > lo) geos.push(stoneBox(c / 2 + 0.02, hi - lo, 0.46, PAL.stone[k % 5], ground, seed + 40 + k + side * 5, ry ? { x, z: -u, y: y + lo, ry } : { x: u, z, y: y + lo }));
      }
    }
    // what is left of the pointed roof: the hip over the standing corner
    const ry = y + 2.2, apex = [0.1, ry + 2.3, -0.1];
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1]]) geos.push(woody(beam([sx * (c + 0.25), ry, sz * (c + 0.25)], apex, 0.17, PAL.wood[1], SURF.wood), PAL.wood[1], seed + 60 + sx));
    for (const [a, b, m] of [[[-1, -1], [1, -1], 5], [[1, -1], [1, 1], 3]]) for (let k = 0; k < m; k++) {
      const f0 = k / 5, f1 = (k + 1.12) / 5, e = c + 0.4, at = (q, f) => new THREE.Vector3(q[0] * e * (1 - f) + apex[0] * f, ry + 0.05 + (apex[1] - ry) * f, q[1] * e * (1 - f) + apex[2] * f);
      const v = [at(a, f0), at(b, f0), at(b, f1), at(a, f1)], mid = PAL.slate[k % 3];
      const n = new THREE.Vector3().subVectors(v[3], v[0]).cross(new THREE.Vector3().subVectors(v[1], v[0])).normalize().multiplyScalar(0.09);
      const lift = n.clone().multiplyScalar(0.6);
      const pts = v.map((p, i) => p.clone().add(i < 2 ? lift : new THREE.Vector3())), under = pts.map((p) => p.clone().sub(n));
      const tri = [];
      const quad = (p, q, r, s) => tri.push(p, r, q, p, s, r);
      quad(pts[0], pts[1], pts[2], pts[3]); quad(under[1], under[0], under[3], under[2]); quad(under[0], under[1], pts[1], pts[0]); quad(under[3], pts[3], pts[2], under[2]); quad(under[0], pts[0], pts[3], under[3]); quad(under[1], under[2], pts[2], pts[1]);
      const g = prep(new THREE.BufferGeometry().setFromPoints(tri), mid, SURF.plain);
      geos.push(paint(g, (x, yy, z, nx, ny, nz, out) => out.multiplyScalar(0.85 + hash3(x, yy, z, seed) * 0.3).lerp(PAL.moss, 0.35 * hash3(x, 2, z, seed))));
    }
    geos.push(woody(beam([-c, y + 1.75, 0], [c, y + 1.85, 0], 0.24, PAL.wood[0], SURF.wood), PAL.wood[0], seed + 70));
    // the bell, hung from its beam
    const bell = turned([[0.02, -0.15], [0.32, -0.2], [0.42, -0.45], [0.5, -0.95], [0.72, -1.32], [0.78, -1.45], [0.66, -1.45], [0.4, -0.9], [0.02, -0.6]], 14, PAL.bronze);
    const clapper = turned([[0.02, -0.7], [0.04, -1.4], [0.14, -1.5], [0.12, -1.65], [0.01, -1.7]], 6, PAL.iron);
    const yoke = prep(new THREE.BoxGeometry(0.24, 0.3, 0.7), PAL.wood[3], SURF.wood);
    return { kind: 'sway', geos: [rusty(bell, PAL.bronze, seed), clapper, yoke], x: 0, y: y + 1.65, z: 0, ry: Math.PI / 2 };
  }
  if (kind === 'windpump') {
    piers([0.9, 0.5, 0.8, 0.6]);
    const y1 = top + 6.8, t = 0.32, leg = (sx, sz, f) => [sx * (c + (t - c) * f), top + 0.3 + (y1 - top - 0.3) * f, sz * (c + (t - c) * f)];
    for (const [sx, sz] of corners) geos.push(rusty(beam(leg(sx, sz, 0), leg(sx, sz, 1), 0.15, PAL.iron), PAL.iron, seed + sx * 3 + sz));
    for (const [k, f] of [0.38, 0.6, 0.8].entries()) corners.forEach(([sx, sz], i) => {
      const [nx, nz] = corners[(i + 1) % 4], f2 = [0.6, 0.8, 0.97][k];
      geos.push(rusty(beam(leg(sx, sz, f), leg(nx, nz, f), 0.08, PAL.rust[k]), PAL.rust[k], seed + 80 + i));
      if ((i + k) % 3) geos.push(rusty(beam(leg(sx, sz, f), leg(nx, nz, f2), 0.055, PAL.rust[1]), PAL.rust[1], seed + 90 + i));
    });
    geos.push(woody(slab(1.5, 0.08, 1.5, PAL.wood[1], SURF.wood, { y: y1 - 1.5, rz: 0.04 }), PAL.wood[1], seed));   // the crow's nest
    // the head: gearbox, shaft and a tattered tail vane behind
    geos.push(rusty(slab(0.6, 0.55, 1.0, PAL.rust[0], SURF.metal, { y: y1 - 0.15 }), PAL.rust[0], seed + 3));
    geos.push(rusty(beam([0, y1 + 0.1, -0.4], [0, y1 + 0.35, -2.5], 0.09, PAL.iron), PAL.iron, seed + 4));
    geos.push(rusty(slab(0.04, 0.95, 1.1, PAL.slate[1], SURF.metal, { y: y1 - 0.1, z: -2.5, rx: 0.1 }), PAL.slate[1], seed + 5));
    geos.push(rusty(slab(0.04, 0.55, 0.6, PAL.rust[2], SURF.metal, { y: y1 + 0.35, z: -3.05, rx: 0.3 }), PAL.rust[2], seed + 6));
    const g = [rusty(RING(1.15, 0.035, PAL.iron), PAL.iron, 1), rusty(RING(1.85, 0.035, PAL.iron), PAL.iron, 2), rusty(prep(new THREE.CylinderGeometry(0.16, 0.2, 0.4, 8).rotateX(Math.PI / 2), PAL.rust[0], SURF.metal), PAL.rust[0], 3)];
    for (let k = 0; k < 14; k++) {
      const a = k / 14 * Math.PI * 2;
      if (k % 2 === 0) g.push(rusty(beam([0, 0, 0], [Math.cos(a) * 1.85, Math.sin(a) * 1.85, 0], 0.05, PAL.iron), PAL.iron, k));
      if ([3, 4, 9, 12].includes(k)) continue;   // blades the wind took
      const m = k % 4 ? PAL.slate[k % 3] : PAL.rust[k % 3], s = k === 10 ? 0.6 : 1;
      const v = new THREE.BoxGeometry(0.5, 1.35 * s, 0.03);
      const vp = v.attributes.position;
      for (let i = 0; i < vp.count; i++) if (vp.getY(i) < 0) vp.setX(i, vp.getX(i) * 0.45);
      const q = place(prep(v, m, SURF.metal), { ry: 0.5 });
      g.push(rusty(place(q.translate(0, 0.72 + 1.35 * s / 2, 0), { rz: a - Math.PI / 2 }), m, k + 20));
    }
    return { kind: 'spin', geos: g, x: 0, y: y1 + 0.12, z: 0.72, ry: 0 };
  }
  // dome: a stone drum on piers, most of its shell gone, an armillary sphere still hanging inside
  piers([2.9, 2.9, 2.9, 2.9]);
  const y = top + 3.0, r = c + 0.1, n = 16;
  for (let k = 0; k < n; k++) {
    const a = (k + 0.5) / n * Math.PI * 2, gone = k === 5 || k === 6;
    if (gone) continue;
    geos.push(stoneBox(2 * r * Math.tan(Math.PI / n) + 0.05, 0.55 - (k === 4 || k === 7 ? 0.2 : 0), 0.5, PAL.stone[k % 5], ground, seed + k, { x: Math.sin(a) * r, z: Math.cos(a) * r, y, ry: a }));
  }
  for (const [sx, sz] of corners) geos.push(stoneBox(0.9, 0.3, 0.9, PAL.stone[1], ground, seed + 33, { x: sx * c * 0.93, z: sz * c * 0.93, y: y - 0.25 }, SURF.plain));
  const bands = 5;
  for (let k = 0; k < n; k++) {
    const reach = [5, 5, 4, 2, 1, 0, 0, 1, 2, 2, 3, 5, 5, 5, 5, 5][k];   // courses still standing, going round
    for (let j = 0; j < reach; j++) {
      const p0 = j / bands * 1.35, p1 = (j + 1) / bands * 1.35, pm = (p0 + p1) / 2, a = (k + 0.5) / n * Math.PI * 2, R = r - 0.05;
      const w = 2 * R * Math.cos(p0) * Math.tan(Math.PI / n) + 0.04, w2 = 2 * R * Math.cos(p1) * Math.tan(Math.PI / n) + 0.04, h = R * (p1 - p0) * 1.03;
      const g0 = new THREE.BoxGeometry(w, h, 0.16), v = g0.attributes.position;
      for (let i = 0; i < v.count; i++) if (v.getY(i) > 0) v.setX(i, v.getX(i) * w2 / w);
      const m = j % 2 ? PAL.slate[(k + j) % 3] : PAL.stone[(k + j) % 5];
      geos.push(weather(reshade(place(prep(g0, m), { rx: -pm, ry: a, x: Math.sin(a) * R * Math.cos(pm), z: Math.cos(a) * R * Math.cos(pm), y: y + 0.5 + R * Math.sin(pm) })), m, ground, seed + k * 7 + j));
    }
    if (k % 4 === 1 && reach < 5) {   // bare ribs where the shell fell
      const a = (k + 0.5) / n * Math.PI * 2, R = r - 0.1, at = (p) => [Math.sin(a) * R * Math.cos(p), y + 0.5 + R * Math.sin(p), Math.cos(a) * R * Math.cos(p)];
      for (let j = 0; j < 5; j++) geos.push(rusty(beam(at(j * 0.3), at(j * 0.3 + 0.31), 0.13, PAL.rust[1]), PAL.rust[1], seed + j));
    }
  }
  const g = [rusty(RING(0.95, 0.05, PAL.bronze), PAL.bronze, 1), rusty(place(RING(0.95, 0.05, PAL.bronze), { rx: Math.PI / 2 }), PAL.bronze, 2), rusty(place(RING(0.78, 0.08, PAL.bronze), { rx: 1.1, ry: 0.5 }), PAL.bronze, 3),
    rusty(prep(new THREE.IcosahedronGeometry(0.26, 1), PAL.bronze, SURF.metal), PAL.bronze, 4), rusty(beam([0, -1.05, 0], [0, 1.5, 0], 0.05, PAL.iron), PAL.iron, 5)];
  return { kind: 'turn', geos: g, x: 0, y: y + 1.3, z: 0, ry: 0 };
}

/** The old plaza: rings of flagstones round the centre with a dark compass star, some missing; `free(x, z)` keeps them off footprints. */
export function plaza(geos, o, ground, seed, free) {
  const rnd = stream(seed), Z = RUIN.plaza;
  const lay = (g, base, k, x, z, ry) => geos.push(weather(place(g, { x: o.x + x, z: o.z + z, y: ground - 0.02, ry, rx: (rnd() - 0.5) * 0.025, rz: (rnd() - 0.5) * 0.025 }), base, ground - 0.7, seed + k));
  const hub = prep(new THREE.CylinderGeometry(0.62, 0.66, 0.08, 10).translate(0, 0.04, 0), PAL.stoneDark);
  if (free(o.x, o.z)) lay(hub, PAL.stoneDark, 0, 0, 0, 0);
  Z.rings.forEach((r, i) => {
    const n = Math.round(r * 5.2);
    for (let k = 0; k < n; k++) {
      const a = (k + (i % 2) * 0.5) / n * Math.PI * 2, x = Math.sin(a) * r, z = Math.cos(a) * r, u = rnd();
      if (u < Z.missing * (0.5 + i * 0.35) || !free(o.x + x, o.z + z)) continue;
      const ray = i === 2 || (i === 1 && k % 3 === 0), base = ray ? PAL.slate[k % 3] : pick(PAL.stone, rnd());
      lay(slab(2 * Math.PI * r / n * 0.93, 0.05 + rnd() * 0.04, 0.95, base), base, i * 40 + k, x, z, a);
    }
  });
}

/** Bare rafters of a building without (all of) its roof. Local frame of the roof: ridge along z, w wide, len long, eaves at y, `rise` high; kept where keep(z, side). */
export function rafters(geos, at, w, len, y, rise, seed, keep) {
  const rnd = stream(seed), G = RUIN.roof, n = Math.max(2, Math.round(len / G.rafterGap)), wood = PAL.wood;
  for (let k = 0; k <= n; k++) for (const s of [-1, 1]) {
    const z = -len / 2 + k * len / n;
    if (!keep(z, s)) continue;
    const f = rnd() < 0.25 ? 0.45 + rnd() * 0.3 : 1, m = pick(wood, rnd());   // some are snapped off
    geos.push(at(woody(beam([s * w / 2, y, z], [s * w / 2 * (1 - f), y + rise * f, z], G.rafter, m, SURF.wood), m, seed + k)));
  }
  geos.push(at(woody(beam([0, y + rise, -len / 2], [0, y + rise - 0.1, len / 2], G.rafter * 1.3, wood[1], SURF.wood), wood[1], seed + 50)));
}

/** One ivy patch, root at the origin, climbing +y on a wall whose face is the plane z = 0 (outward +z). */
export function ivyGeometry() {
  const V = RUIN.ivy, pos = [], nor = [], colr = [], a = col(V.root), b = col(V.tip), c = new THREE.Color();
  for (let i = 0; i < V.leaves; i++) {
    const f = hash2(i, 1, 9) ** 1.25, y = f * V.height, spread = V.width / 2 * (1 - f * 0.55) * (0.7 + 0.3 * Math.sin(f * 7));
    const x = (hash2(i, 2, 9) * 2 - 1) * spread, z = 0.04 + hash2(i, 3, 9) * 0.13, s = V.leaf * (0.75 + hash2(i, 4, 9) * 0.8) * (1.15 - f * 0.4);
    const t = (hash2(i, 5, 9) - 0.5) * 1.6, ct = Math.cos(t), st = Math.sin(t), lift = 0.05 + hash2(i, 6, 9) * 0.1;
    // a kite-shaped leaf pointing down, standing off the wall at its tip
    const pt = (u, v, w) => [x + (u * ct - v * st) * s, y + (u * st + v * ct) * s, z + w];
    const top = pt(0, 0.6, 0), l = pt(-0.75, 0.05, lift * 0.6), r = pt(0.75, 0.05, lift * 0.6), tip = pt(0, -1.15, lift);
    c.copy(a).lerp(b, hash2(i, 7, 9) * 0.75 + f * 0.25);
    for (const p of [top, l, tip, top, tip, r]) { pos.push(...p); nor.push(0, 0.55, 0.83); const k = p === tip ? 1.2 : 0.9; colr.push(c.r * k, c.g * k, c.b * k); }
  }
  const g = new THREE.BufferGeometry();
  for (const [name, arr] of [['position', pos], ['normal', nor], ['color', colr]]) g.setAttribute(name, new THREE.Float32BufferAttribute(arr, 3));
  return g;
}
