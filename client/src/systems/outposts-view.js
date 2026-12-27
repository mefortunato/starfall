// Client half of the outposts system (shared/game/systems/outposts.js): draws the abandoned outposts and gives the
// client's own colliders their walls, so movement prediction, shots and the camera see what the match sees.
// The layout comes from map.outposts (the same seed gives the same pieces), so there is no wire traffic.
//
// The look (art-direction "Abandoned outposts: target"): pale stone ring walls with broken crests, pilasters and end piers; a stone watch
// platform carrying the pair's landmark (outpost-ruin.js: bell tower, windpump or broken dome); a paved plaza; village houses (Q.11 kit)
// with holed, mossy roofs and bare rafters; ivy and grass over all of it. Weathered and neutral, no faction colour. One merged mesh per
// outpost, one instanced mesh per kind of moving part (bell, rotor, sphere), the kits' meshes, and one instanced mesh each for tufts and ivy; the surface
// shader (props.js surfaceMaterial) draws the masonry courses, rust streaks and wood grain from world position.
// Colliders are the match's boxes and stay exactly as the shared system defines them.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { OUTPOSTS, OUTPOSTS_LOOK as LOOK } from '../../../shared/game/outposts-data.js';
import { outpostColliders, outpostGround } from '../../../shared/game/outposts.js';
import { hash2 } from '../../../shared/terrain.js';
import { PROPS } from '../props-data.js';
import { SURF, prep, place, paint, jitter, reshade, merge, slab, beam, rockGeometry, tuftGeometry, surfaceMaterial, vegMaterial, col, hash3 } from '../props.js';
import { getQuality, onQualityChange } from '../quality.js';
import { PROPKIT } from '../propkit-data.js';
import { outpostCrateModel, crateTurn, fitScale, heightScale, outpostExtras, pickEntry } from '../propkit-logic.js';
import { getPropKit, onPropKit } from '../propkit.js';
import { getVillageKit, onVillageKit } from '../village-kit.js';
import { outpostPlacements, roofFrames, VILLAGE_KINDS } from '../village-kit-logic.js';
import { RUIN } from '../outpost-ruin-data.js';
import { PAL, pick, stream, weather, rusty, woody, stoneBox, arch, landmark, plaza, rafters, ivyGeometry } from '../outpost-ruin.js';

const R = PROPS.ruin;
const tmp = new THREE.Color();

/** Local (outpost-piece frame) to world: the pieces' yaw is a rotation about +y. */
const toWorld = (p, lx, lz) => [p.x + lx * Math.cos(p.yaw) + lz * Math.sin(p.yaw), p.z - lx * Math.sin(p.yaw) + lz * Math.cos(p.yaw)];

// ---------------------------------------------------------------- piece builders (local frame; geometry y is world height)

/** Ivy up both faces of a wall L long whose faces are `off` from its middle; ok(lx) keeps it off windows. */
function climb(p, L, off, ground, h, rnd, out, ok = () => true, sides = [-1, 1]) {
  const n = L * RUIN.ivy.perMetre;
  for (const side of sides) for (let k = 0; k < n; k++) {
    const u = rnd(), lx = (rnd() - 0.5) * (L - 0.8), s = 0.8 + rnd() * 0.5, tall = Math.min(1.25, h / RUIN.ivy.height * (0.7 + rnd() * 0.4));
    if (u < Math.min(1, n - k) && ok(lx)) out.ivy.push({ lx, lz: side * off, y: ground - 0.05, ry: side > 0 ? 0 : Math.PI, s, tall });
  }
}

function buildWall(p, ground, out) {
  const rnd = stream(p.x * 31 + p.z * 17 + 1);
  const y = p.y || 0, bottom = ground + y - (y ? 0 : OUTPOSTS.below), top = ground + y + p.h;
  const L = p.hx * 2, T = p.hz * 2;
  const n = Math.max(1, Math.round(L / LOOK.segmentLength)), w = L / n;
  const stub = p.k === 'stub';
  const base = pick(PAL.stone, rnd());
  for (let c = 0; c < n; c++) {
    const cx = -p.hx + w * (c + 0.5);
    let drop = rnd() * LOOK.crestBreak * Math.min(1, p.h / 2) * (stub ? 0.5 : 1);
    if (!stub && rnd() < 0.16) drop += R.course;                          // a missing course: a notch in the crest
    const ch = top - drop;
    const d = T * (0.9 + rnd() * 0.14), shade = tmp.copy(base).multiplyScalar(0.92 + rnd() * 0.16).clone();
    out.geos.push(stoneBox(w * 1.015, ch - bottom, d, shade, ground, c + p.x * 7, { x: cx, y: bottom, z: (rnd() - 0.5) * 0.06 }));
    if (!stub && !y && rnd() < 0.35) {
      // A capstone left on the crest, knocked a little askew.
      out.geos.push(stoneBox(w * 0.85, 0.14, d * 1.1, pick(PAL.stone, rnd()), ground, c + 91, { x: cx + (rnd() - 0.5) * 0.3, y: ch - 0.01, z: 0, ry: (rnd() - 0.5) * 0.4, rz: (rnd() - 0.5) * 0.12 }, SURF.plain));
    }
    if (!y && rnd() < 0.3) out.tufts.push({ lx: cx, lz: (rnd() - 0.5) * T * 0.7, y: ch, s: 0.5 + rnd() * 0.4 });   // weeds on the crest
  }
  if (y) return;
  if (!stub) {
    // A string course (stones missing), pilasters, and a pier closing each end of the run.
    const band = ground + p.h * 0.62;
    for (let c = 0; c < n; c++) if (rnd() < 0.78) out.geos.push(stoneBox(w * 1.01, 0.16, T * 1.14, pick(PAL.stone, rnd()), ground, c + 130, { x: -p.hx + w * (c + 0.5), y: band }, SURF.plain));
    const bays = Math.max(1, Math.round(L / 3));
    for (let k = 1; k < bays; k++) out.geos.push(stoneBox(0.5, p.h * (0.6 + rnd() * 0.02), T * 1.26, base, ground, k + 150, { x: -p.hx + k * L / bays, y: bottom }));
    for (const e of [-1, 1]) {
      const h = p.h + (rnd() < 0.6 ? 0.3 : -0.25), px = e * (p.hx - 0.42);
      out.geos.push(stoneBox(0.86, ground + h - bottom, T * 1.18, base, ground, 160 + e, { x: px, y: bottom }));
      if (h > p.h) out.geos.push(stoneBox(1.02, 0.2, T * 1.34, pick(PAL.stone, rnd()), ground, 170 + e, { x: px, y: ground + h - 0.02, ry: (rnd() - 0.5) * 0.08 }, SURF.plain));
    }
  }
  climb(p, L, T / 2, ground, p.h, rnd, out);
  // Foot dressing: grass along both faces and fallen blocks and stones.
  const tufts = Math.round(L * R.tuftsPerMetre * (stub ? 0.7 : 1));
  for (let i = 0; i < tufts; i++) {
    const side = rnd() < 0.5 ? -1 : 1;
    out.tufts.push({ lx: (rnd() - 0.5) * L, lz: side * (p.hz + 0.05 + rnd() * 0.45), y: ground, s: 0.7 + rnd() * 0.7 });
  }
  const rubble = Math.round(R.rubblePerWall * (L / 6) * (0.5 + rnd()));
  for (let i = 0; i < rubble; i++) {
    const side = rnd() < 0.5 ? -1 : 1, lx = (rnd() - 0.5) * L, lz = side * (p.hz + 0.25 + rnd() * 0.8);
    if (rnd() < 0.55) {
      const s = 0.3 + rnd() * 0.45;
      out.geos.push(stoneBox(s * (1 + rnd() * 0.5), s * 0.6, s, pick(PAL.stone, rnd()), ground, 700 + i + p.x, { x: lx, z: lz, y: ground - 0.04, ry: rnd() * 6.28, rx: (rnd() - 0.5) * 0.5, rz: (rnd() - 0.5) * 0.5 }, SURF.plain));
    } else {
      out.geos.push(place(rockGeometry(0.16 + rnd() * 0.22, Math.floor(rnd() * 1e5), { detail: 0, squash: 0.7, moss: 0.3 }), { x: lx, z: lz, y: ground - 0.02 }));
    }
  }
}

function buildTower(p, ground, out) {
  const rnd = stream(p.x * 13 + p.z * 29 + 2);
  const bottom = ground - OUTPOSTS.below, top = ground + p.h, W = p.hx * 2;
  const base = pick(PAL.stone, rnd());
  // The masonry mass, with a darker plinth and a corbel band under the deck.
  out.geos.push(stoneBox(W, top - 0.3 - bottom, W, base, ground, 5, { y: bottom }));
  out.geos.push(stoneBox(W * 1.08, 0.5 + OUTPOSTS.below * 0.5, W * 1.08, PAL.stoneDark, ground, 6, { y: bottom }, SURF.plain));
  out.geos.push(stoneBox(W * 1.07, 0.16, W * 1.07, pick(PAL.stone, rnd()), ground, 7, { y: top - 0.46 }, SURF.plain));
  // Quoined corners, corbels under the deck, and a walled-up arch on the two outer faces.
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) out.geos.push(stoneBox(0.7, p.h - 0.7, 0.7, pick(PAL.stone, rnd()), ground, 40 + sx + sz * 3, { x: sx * (p.hx - 0.24), z: sz * (p.hx - 0.24), y: ground }));
  for (const ry of [0, Math.PI / 2]) {
    const at = (x, z) => (ry ? { x: z, z: -x } : { x, z });
    for (let k = 0; k < 6; k++) out.geos.push(stoneBox(0.3, 0.3, 0.3, base, ground, 60 + k, { ...at(-p.hx + 0.55 + k * (W - 1.1) / 5, p.hx + 0.02), y: top - 0.76, ry }, SURF.plain));
    out.geos.push(stoneBox(1.5, 1.35, 0.1, PAL.stoneDark, ground, 70, { ...at(0, p.hx), y: ground + 0.4, ry }));
    arch(out.geos, ground, 80 + p.k.length, { r: 0.76, ...at(0, p.hx + 0.04), y: ground + 1.72, ry, depth: 0.22, band: 0.3 });
    out.geos.push(stoneBox(1.1, 0.5, 0.1, PAL.stoneDark, ground, 71, { ...at(0, p.hx), y: ground + 1.72, ry }));
  }
  // Worn deck, and the landmark on top of it.
  out.geos.push(stoneBox(W * 0.99, 0.12, W * 0.99, pick(PAL.stone, rnd()), ground, 8, { y: top - 0.12 }, SURF.plain));
  const seed = 300 + Math.floor(rnd() * 50);
  out.moving = landmark(out.landmark, p.hx, top, ground, seed, out.geos);
  climb(p, W, p.hx + 0.1, ground, p.h, rnd, out, (lx) => Math.abs(lx) > 0.9, [1]);
  for (let i = 0; i < 9; i++) out.tufts.push({ lx: (rnd() - 0.5) * W * 1.7, lz: (rnd() < 0.5 ? -1 : 1) * (p.hx + 0.2 + rnd() * 0.4), y: ground, s: 0.8 + rnd() * 0.6 });
}

function buildRamp(p, ground, out) {
  const rnd = stream(p.x * 7 + p.z * 5 + 3);
  const bottom = ground - OUTPOSTS.below, height = ground + p.h / 2 - bottom, L = p.hx * 2, slope = p.h / (2 * p.hx);
  const segs = Math.max(2, Math.round(L / 1.2));
  let g = new THREE.BoxGeometry(L, height, p.hz * 2, segs, 1, 1);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    let ly = pos.getY(i) + height / 2;
    if (ly > height - 1e-6) ly = height + slope * lx;
    pos.setXYZ(i, lx, ly + bottom, pos.getZ(i));
  }
  g = prep(g, pick(PAL.stone, rnd()), SURF.masonry);
  reshade(g);
  weather(g, pick(PAL.stone, rnd()), ground, 41);
  out.geos.push(g);
  // Worn treads: low slabs across the slope.
  for (let x = -p.hx + 0.5; x < p.hx - 0.3; x += 0.8) {
    const y = ground + p.h / 2 + slope * x;
    out.geos.push(stoneBox(0.36, 0.07, p.hz * 1.9, pick(PAL.stone, rnd()), ground, 50 + x, { x, y: y - 0.01, z: 0, rz: Math.atan(slope), ry: (rnd() - 0.5) * 0.04 }, SURF.plain));
  }
  for (let i = 0; i < 4; i++) out.tufts.push({ lx: (rnd() - 0.5) * L, lz: (rnd() < 0.5 ? -1 : 1) * (p.hz + 0.15 + rnd() * 0.4), y: ground, s: 0.7 + rnd() * 0.5 });
}

function buildBarricade(p, ground, out) {
  const rnd = stream(p.x * 11 + p.z * 3 + 4);
  const L = p.hx * 2, h = p.h, rust = pick(PAL.rust, rnd()), rust2 = pick(PAL.rust, rnd());
  const bottom = ground - 0.05;
  // Skids and posts.
  for (const z of [-0.22, 0.22]) out.geos.push(rusty(slab(L, 0.12, 0.14, PAL.iron, SURF.metal, { y: bottom, z }), PAL.iron, 61));
  const posts = Math.max(2, Math.round(L / 1.1) + 1);
  for (let i = 0; i < posts; i++) {
    const x = -p.hx + (i / (posts - 1)) * L, lean = (rnd() - 0.5) * 0.12;
    out.geos.push(rusty(slab(0.12, h + 0.12, 0.12, PAL.iron, SURF.metal, { x, y: bottom, z: i % 2 ? 0.22 : -0.22, rz: lean }), PAL.iron, 62 + i));
  }
  // Corrugated plates (some dented off their frame) with ribs.
  const bays = posts - 1;
  for (let i = 0; i < bays; i++) {
    const w = L / bays, x = -p.hx + (i + 0.5) * w, front = i % 2 === 0, z = front ? 0.27 : -0.27;
    const hh = h * (0.7 + rnd() * 0.25), lean = (rnd() - 0.5) * 0.18;
    out.geos.push(rusty(slab(w * 0.96, hh, 0.06, i % 3 === 0 ? rust2 : rust, SURF.metal, { x, y: bottom + 0.1, z, rx: front ? -lean : lean }), rust, 70 + i));
    for (let r = 0; r < 4; r++) out.geos.push(rusty(slab(0.035, hh * 0.98, 0.035, PAL.iron, SURF.metal, { x: x - w * 0.36 + r * w * 0.24, y: bottom + 0.1, z: z + (front ? 0.04 : -0.04) }), PAL.iron, 80 + r));
  }
  // An X brace across the widest bay and a few sandbags banked against the foot.
  const bx = -p.hx + L / (bays * 2);
  out.geos.push(rusty(beam([bx - 0.5, bottom + 0.15, -0.3], [bx + 0.5, bottom + h, -0.3], 0.07, PAL.iron, SURF.metal), PAL.iron, 90));
  out.geos.push(rusty(beam([bx + 0.5, bottom + 0.15, -0.3], [bx - 0.5, bottom + h, -0.3], 0.07, PAL.iron, SURF.metal), PAL.iron, 91));
  const sand = col('#8b7b5a');
  for (let i = 0; i < 3; i++) {
    const g = prep(new THREE.IcosahedronGeometry(0.28, 1), sand);
    jitter(g, 0.04, 100 + i); reshade(g);
    paint(g, (x, y, z, nx, ny, nz, out2) => out2.multiplyScalar(0.85 + hash3(x, y, z, i) * 0.3));
    out.geos.push(place(g, { x: -p.hx + rnd() * L * 0.9 + p.hx * 0.05, z: (rnd() < 0.5 ? -1 : 1) * 0.65, y: ground + 0.12, sy: 0.55, sx: 1.25, ry: rnd() * 3 }));
  }
  for (let i = 0; i < 3; i++) out.tufts.push({ lx: (rnd() - 0.5) * L, lz: (rnd() < 0.5 ? -1 : 1) * (0.45 + rnd() * 0.4), y: ground, s: 0.6 + rnd() * 0.5 });
}

function buildCrate(p, ground, out) {
  const rnd = stream(p.x * 19 + p.z * 23 + 5);
  const y = p.y ? ground + p.y : ground, w = p.hx * 2, h = p.h, d = p.hz * 2;
  const kit = out.kit;
  if (kit) {
    // Q.10: an Essentials Kit crate scaled to fit the piece's box (the collider is the box, unchanged). The same random
    // numbers come from the piece's own seeded stream, so every client draws the same crate.
    const turn = crateTurn(p), model = outpostCrateModel(p, rnd());
    const dims = kit.dims(model), c = PROPKIT.outpostCrate;
    const long = turn ? { x: d, z: w } : { x: w, z: d };
    const s = fitScale(dims, { x: long.x, y: h, z: long.z }, c.fit);
    out.props.push({ name: model, lx: 0, lz: 0, y, ry: turn + (rnd() < 0.5 ? 0 : Math.PI) + (rnd() - 0.5) * 0.06, s });
    if (!p.y && rnd() < 0.5) out.tufts.push({ lx: (rnd() - 0.5) * w, lz: (rnd() < 0.5 ? -1 : 1) * (d / 2 + 0.2), y: ground, s: 0.6 + rnd() * 0.4 });
    return;
  }
  const wood = pick(PAL.wood, rnd()), dark = PAL.wood[3];
  out.geos.push(woody(slab(w * 0.97, h * 0.96, d * 0.97, wood, SURF.wood, { y: y + 0.02 }), wood, 110));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.geos.push(woody(slab(0.08, h, 0.08, dark, SURF.wood, { x: sx * (w / 2 - 0.02), z: sz * (d / 2 - 0.02), y }), dark, 111));
  // Slats on the four faces: three boards each, one sometimes missing.
  for (const face of [0, 1, 2, 3]) {
    const along = face % 2 === 0 ? w : d, off = face % 2 === 0 ? d / 2 : w / 2, sign = face < 2 ? 1 : -1;
    for (let i = 0; i < 3; i++) {
      if (rnd() < 0.08) continue;
      const g = slab(along * 0.94, h * 0.2, 0.025, rnd() < 0.5 ? wood : dark, SURF.wood, { y: y + h * (0.1 + i * 0.3) });
      woody(g, wood, 120 + i);
      place(g, { z: sign * (off + 0.005), ry: face % 2 === 0 ? 0 : Math.PI / 2 });
      out.geos.push(g);
    }
  }
  out.geos.push(woody(beam([-w * 0.4, y + h * 0.12, d / 2 + 0.03], [w * 0.4, y + h * 0.88, d / 2 + 0.03], 0.05, dark, SURF.wood), dark, 130));   // diagonal brace
  // Lid boards, one askew.
  for (let i = 0; i < 3; i++) {
    const bw = w * 0.3;
    out.geos.push(woody(slab(bw, 0.04, d * 0.98, pick(PAL.wood, rnd()), SURF.wood, { x: (i - 1) * bw * 1.05, y: y + h * 0.97, ry: i === 2 ? (rnd() - 0.5) * 0.3 : 0, rz: i === 1 ? 0.04 : 0 }), wood, 140 + i));
  }
  if (!p.y && rnd() < 0.5) out.tufts.push({ lx: (rnd() - 0.5) * w, lz: (rnd() < 0.5 ? -1 : 1) * (d / 2 + 0.2), y: ground, s: 0.6 + rnd() * 0.4 });
}

/** Procedural fallback of the village pieces (no village kit): masonry runs for the buildings, planks for fences, a box wagon. */
function buildFence(p, ground, out) {
  const rnd = stream(p.x * 3 + p.z * 5 + 8);
  const wood = pick(PAL.wood, rnd()), L = p.hx * 2;
  for (let i = 0; i <= p.n; i++) out.geos.push(woody(slab(0.12, p.h * 1.1, 0.12, PAL.wood[3], SURF.wood, { x: -p.hx + i * L / p.n, y: ground - 0.05, rz: (rnd() - 0.5) * 0.1 }), wood, 150 + i));
  for (const y of [0.3, 0.6]) out.geos.push(woody(slab(L, 0.08, 0.05, wood, SURF.wood, { y: ground + y, z: 0.07 }), wood, 160));
}

function buildWagon(p, ground, out) {
  const wood = PAL.wood[1];
  out.geos.push(woody(slab(p.hx * 2, 0.5, p.hz * 2 * 0.9, wood, SURF.wood, { y: ground + 0.4 }), wood, 170));
  for (const sx of [-1, 1]) for (const sz of [-0.55, 0.55]) out.geos.push(woody(slab(0.1, 0.9, 0.9, PAL.wood[3], SURF.wood, { x: sx * p.hx, z: sz * p.hz, y: ground }), wood, 171));
}

const BUILDERS = { wall: buildWall, stub: buildWall, parapet: buildWall, tower: buildTower, ramp: buildRamp, barricade: buildBarricade, crate: buildCrate,
  bwall: buildWall, jamb: buildWall, fence: buildFence, wagon: buildWagon };

/** True when a point is within `pad` metres of any piece's footprint. */
function blocked(pieces, x, z, pad) {
  for (const p of pieces) {
    const dx = x - p.x, dz = z - p.z, c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    if (Math.abs(lx) < p.hx + pad && Math.abs(lz) < p.hz + pad) return true;
    if (p.bld) {   // the building's floor: nothing is scattered inside
      const b = p.bld, bx = x - b.x, bz = z - b.z, bc = Math.cos(b.yaw), bs = Math.sin(b.yaw);
      if (Math.abs(bx * bc - bz * bs) < b.W / 2 + pad && Math.abs(bx * bs + bz * bc) < b.D / 2 + pad) return true;
    }
  }
  return false;
}

/** Clearing dressing in world space: cracked paving, loose rocks, a toppled column and a couple of drums. */
function buildClearing(o, ground, world) {
  const rnd = stream(o.x * 5 + o.z * 3 + 6);
  const free = (r, pad) => {
    for (let k = 0; k < 14; k++) {
      const a = rnd() * 6.283, rr = r * (0.2 + rnd() * 0.8), x = o.x + Math.cos(a) * rr, z = o.z + Math.sin(a) * rr;
      if (!blocked(o.pieces, x, z, pad)) return [x, z];
    }
    return null;
  };
  for (let i = 0; i < R.paverCount; i++) {
    const at = free(12, 0.6);
    if (!at) continue;
    const s = 1.1 + rnd() * 1.1;
    world.geos.push(stoneBox(s, 0.07 + rnd() * 0.05, s * (0.8 + rnd() * 0.4), pick(PAL.stone, rnd()), ground, 900 + i, { x: at[0], z: at[1], y: ground - 0.01, ry: rnd() * 6.28, rx: (rnd() - 0.5) * 0.06, rz: (rnd() - 0.5) * 0.06 }, SURF.plain));
  }
  for (let i = 0; i < R.scatter; i++) {
    const at = free(18, 0.9);
    if (!at) continue;
    world.geos.push(place(rockGeometry(0.2 + rnd() * rnd() * 0.9, Math.floor(rnd() * 1e5), { detail: rnd() < 0.5 ? 1 : 0, squash: 0.7, moss: 0.45 }), { x: at[0], z: at[1], y: ground - 0.03 }));
    if (rnd() < 0.6) world.tufts.push({ x: at[0] + (rnd() - 0.5) * 0.8, z: at[1] + (rnd() - 0.5) * 0.8, y: ground, s: 0.7 + rnd() * 0.5 });
  }
  const col1 = free(10, 1.2);
  if (col1) {   // a toppled column drum
    const g = prep(new THREE.CylinderGeometry(0.42, 0.46, 2.2, 10).rotateZ(Math.PI / 2), pick(PAL.stone, rnd()), SURF.plain);
    jitter(g, 0.02, 7); reshade(g);
    weather(g, pick(PAL.stone, rnd()), ground - 0.3, 8);
    world.geos.push(place(g, { x: col1[0], z: col1[1], y: ground + 0.42, ry: rnd() * 3.14 }));
  }
  for (let i = 0; i < 2; i++) {   // rusted drums
    const at = free(13, 0.9);
    if (!at) continue;
    const tipped = rnd() < 0.4, rust = pick(PAL.rust, rnd());
    if (world.kit) {
      // Q.10: a kit barrel standing where the drum was (the tipped drum stays upright: the kit models are not rolled).
      const e = pickEntry(PROPKIT.outpostDrums, rnd()), ry = rnd() * 6.28;
      if (world.kit.has(e.name)) { world.props.push({ name: e.name, x: at[0], y: ground - 0.02, z: at[1], ry, s: heightScale(world.kit.dims(e.name), e.size) }); continue; }
    }
    const g = prep(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 10), rust, SURF.metal);
    jitter(g, 0.015, 9 + i); reshade(g);
    rusty(g, rust, 10 + i);
    world.geos.push(place(g, tipped ? { x: at[0], z: at[1], y: ground + 0.3, rz: Math.PI / 2, ry: rnd() * 6.28 } : { x: at[0], z: at[1], y: ground + 0.45 }));
    for (const dy of [-0.2, 0.2]) world.geos.push(rusty(place(prep(new THREE.CylinderGeometry(0.315, 0.315, 0.05, 10), PAL.iron, SURF.metal), tipped ? { x: at[0], z: at[1], y: ground + 0.3, rz: Math.PI / 2, ry: 0 } : { x: at[0], z: at[1], y: ground + 0.45 + dy }), PAL.iron, 12));
  }
}

/** Every geometry of one outpost in world space, plus the grass tufts to plant (world x, y, z, scale). */
function outpostGeometry(o, ground, kit = null, vkit = null) {
  const geos = [], tufts = [], props = [], ivy = [];
  let moving = null;
  for (const p of o.pieces) {
    if (p.k === 'bwall') {   // ivy on the houses' outer walls, off the windows
      const side = { ivy: [] }, rnd = stream(p.x * 3 + p.z * 11 + 9);
      climb(p, p.hx * 2, p.hz - 0.08, ground, p.h, rnd, side, (lx) => p.mods[Math.max(0, Math.min(p.mods.length - 1, Math.floor((lx + p.hx) / OUTPOSTS.buildings.module)))].k === 'p', [1]);
      for (const t of side.ivy) { const [x, z] = toWorld(p, t.lx, t.lz); ivy.push({ ...t, x, z, ry: p.yaw + t.ry }); }
    }
    if (vkit && VILLAGE_KINDS.includes(p.k)) continue;   // drawn from the village kit
    const local = { geos: [], tufts: [], props: [], ivy: [], kit, landmark: RUIN.landmarks[o.pair % RUIN.landmarks.length], moving: null };
    BUILDERS[p.k](p, ground, local);
    for (const it of local.props) {
      const [x, z] = toWorld(p, it.lx, it.lz);
      props.push({ name: it.name, x, y: it.y, z, ry: p.yaw + it.ry, s: it.s });
    }
    for (const t of local.ivy) { const [x, z] = toWorld(p, t.lx, t.lz); ivy.push({ ...t, x, z, ry: p.yaw + t.ry }); }
    if (local.moving) { const [x, z] = toWorld(p, local.moving.x, local.moving.z); moving = { ...local.moving, x, z, ry: p.yaw + local.moving.ry }; }
    for (const g of local.geos) {
      g.rotateY(p.yaw);
      g.translate(p.x, 0, p.z);
      geos.push(g);
    }
    for (const t of local.tufts) {
      const [x, z] = toWorld(p, t.lx, t.lz);
      tufts.push({ x, z, y: t.y, s: t.s });
    }
  }
  const world = { geos, tufts, props, kit };
  let villageList = null;
  if (vkit) {
    // Q.11: the settlement from the Medieval Village MegaKit (walls, doors, windows, roofs, floors, fences), merged per material.
    const v = outpostPlacements(o, (n) => vkit.dims(n));
    villageList = v.placements;
    if (kit) for (const d of v.dishes) if (kit.has(d.model)) props.push({ name: d.model, x: d.x, y: ground + d.y, z: d.z, ry: d.ry, s: heightScale(kit.dims(d.model), d.size) });
  }
  if (vkit) for (const f of roofFrames(o, (n) => vkit.dims(n))) {
    rafters(geos, (g) => { g.rotateY(f.ry); return g.translate(f.x, ground, f.z); }, f.w, f.len, f.y, f.rise, Math.round(f.tone * 1e4), f.keep);
  }
  plaza(geos, o, ground, Math.round(o.x * 7 + o.z), (x, z) => !blocked(o.pieces, x, z, RUIN.plaza.clear));
  buildClearing(o, ground, world);
  if (kit) {
    // Extra dressing (lockers, shelves, a tarped crate, ...) from its own seeded stream, off every footprint.
    for (const e of outpostExtras(o, (x, z, pad) => blocked(o.pieces, x, z, pad))) {
      if (!kit.has(e.name)) continue;
      props.push({ name: e.name, x: e.x, y: ground - 0.02, z: e.z, ry: e.ry, rz: e.lean, s: heightScale(kit.dims(e.name), e.size) });
    }
  }
  return { geos, tufts, props, ivy, moving, village: villageList };
}

const dummy = new THREE.Object3D();
/** Sets a moving part's instances for time t (s): a rotor spins, a bell sways, a sphere turns. */
function pose({ mesh, kind, at }, t) {
  const M = RUIN.motion;
  at.forEach((a, i) => {
    dummy.position.set(a.x, a.y, a.z);
    dummy.rotation.set(kind === 'sway' ? Math.sin(t * M.swayRate) * M.sway : 0, a.ry + (kind === 'turn' ? t * M.rotor * 0.4 : 0), kind === 'spin' ? t * M.rotor : 0, 'YXZ');
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
}

export default function outposts(game) {
  const list = game.map?.outposts || [];
  const group = new THREE.Group();
  group.name = 'outposts';
  game.scene.add(group);
  const material = surfaceMaterial({ roughness: LOOK.roughness });
  const tuftMat = vegMaterial({ amount: 0.12, speed: 1.1 });
  const ivyMat = vegMaterial({ amount: RUIN.ivy.sway, speed: 1.4 });
  const movingMat = surfaceMaterial({ space: 'geometry', roughness: LOOK.roughness });
  let meshes = [];
  const solids = [];
  let kitMeshes = [];   // Essentials Kit props (Q.10) and the village kit (Q.11): per outpost, merged per material
  let tuftMesh = null, ivyMesh = null;
  let movers = [];      // bells, rotors, spheres: { mesh (instanced), kind, at }
  let sources = [];     // per-outpost geometry, kept to build one merged mesh for the commander's view on Low
  let merged = null;
  const grounds = list.map((o) => outpostGround(game.terrain, o));
  list.forEach((o, i) => { for (const src of outpostColliders(o, grounds[i])) solids.push(game.colliders.add(src)); });

  /** Builds (or rebuilds, when the props kit arrives late) every mesh of every outpost. */
  function build(kit, vkit) {
    const allTufts = [], allIvy = [], moves = [];
    sources = [];
    list.forEach((o, i) => {
      const { geos, tufts, ivy, moving, props: kitProps, village } = outpostGeometry(o, grounds[i], kit, vkit);
      allTufts.push(...tufts);
      allIvy.push(...ivy);
      // Kit props: merged per material for each outpost (a handful of draw calls, and a far outpost's props are culled whole).
      if (kit && kitProps.length) for (const m of kit.merged(kitProps, { fade: RUIN.props })) { kitMeshes.push(m); group.add(m); }
      if (vkit && village) for (const m of vkit.merged(village, grounds[i])) { kitMeshes.push(m); group.add(m); }
      const geometry = merge(geos);
      sources.push(geometry);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `outpost-${o.id}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
      meshes.push(mesh);
      if (moving) moves.push(moving);
    });
    // The moving parts: one instanced mesh per kind (both halves of a pair carry the same landmark).
    for (const kind of new Set(moves.map((m) => m.kind))) {
      const at = moves.filter((m) => m.kind === kind);
      for (const m of at.slice(1)) for (const g of m.geos) g.dispose();
      const mesh = new THREE.InstancedMesh(merge(at[0].geos), movingMat, at.length);
      mesh.name = `outpost-${kind}`;
      mesh.castShadow = true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const mover = { mesh, kind, at: at.map(({ x, y, z, ry }) => ({ x, y, z, ry })) };
      pose(mover, 0);
      mesh.computeBoundingSphere();
      group.add(mesh);
      movers.push(mover);
    }
    if (allIvy.length) {
      ivyMesh = new THREE.InstancedMesh(ivyGeometry(), ivyMat, allIvy.length);
      const o3 = new THREE.Object3D(), c = new THREE.Color();
      allIvy.forEach((t, i) => {
        o3.position.set(t.x, t.y, t.z); o3.rotation.set(0, t.ry, 0); o3.scale.set(t.s, t.tall, 1); o3.updateMatrix();
        ivyMesh.setMatrixAt(i, o3.matrix);
        ivyMesh.setColorAt(i, c.setScalar(0.8 + hash2(i, 6, 79) * 0.4));
      });
      ivyMesh.computeBoundingSphere();
      ivyMesh.name = 'outpost-ivy';
      ivyMesh.receiveShadow = true;
      group.add(ivyMesh);
    }
    // Grass over the ruin: one instanced mesh for the whole map.
    if (allTufts.length) {
      const geo = tuftGeometry({ blades: 14, radius: 0.24, height: 0.7, width: 0.045, seed: 11, root: "#3a6a2c", mid: "#6a9a40", tip: "#b8d276" });
      tuftMesh = new THREE.InstancedMesh(geo, tuftMat, allTufts.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pv = new THREE.Vector3(), sv = new THREE.Vector3(), c = new THREE.Color();
      allTufts.forEach((t, i) => {
        q.setFromEuler(e.set(0, hash2(i, 5, 77) * 6.28, 0));
        m.compose(pv.set(t.x, t.y - 0.02, t.z), q, sv.setScalar(t.s));
        tuftMesh.setMatrixAt(i, m);
        const b = 0.85 + hash2(i, 6, 77) * 0.3;
        tuftMesh.setColorAt(i, c.setRGB(b * 0.95, b, b * 0.8));
      });
      tuftMesh.computeBoundingSphere();
      tuftMesh.name = 'outpost-tufts';
      group.add(tuftMesh);
    }
  }

  function teardown() {
    for (const m of meshes) { group.remove(m); m.geometry.dispose(); }
    for (const m of kitMeshes) { group.remove(m); m.geometry.dispose(); }   // the kit owns the materials
    if (merged) { group.remove(merged); merged.geometry.dispose(); merged = null; }
    if (tuftMesh) { group.remove(tuftMesh); tuftMesh.geometry.dispose(); tuftMesh.dispose(); tuftMesh = null; }
    if (ivyMesh) { group.remove(ivyMesh); ivyMesh.geometry.dispose(); ivyMesh.dispose(); ivyMesh = null; }
    for (const m of movers) { group.remove(m.mesh); m.mesh.geometry.dispose(); m.mesh.dispose(); }
    meshes = []; kitMeshes = []; sources = []; movers = [];
  }

  // The kits usually arrive before a match starts; when one arrives late the ruins are rebuilt once with it.
  let propsNow = getPropKit(), villageNow = getVillageKit();
  build(propsNow, villageNow);
  const offKit = propsNow ? () => {} : onPropKit((kit) => { propsNow = kit; if (list.length) { teardown(); build(propsNow, villageNow); } });
  const offVillage = villageNow ? () => {} : onVillageKit((kit) => { villageNow = kit; if (list.length) { teardown(); build(propsNow, villageNow); } });

  // Commander's view on a preset without flora there: one merged mesh instead of one per outpost (saves draw calls).
  const commanderMerge = () => game.mode === 'commander' && !getQuality().floraCommanderRadius && meshes.length > 1;
  function setMerged(on) {
    if (on && !merged) {
      merged = new THREE.Mesh(mergeGeometries(sources.map((g) => g.clone()), false), material);
      merged.name = 'outposts-merged';
      merged.matrixAutoUpdate = false;
      group.add(merged);
    }
    if (merged) merged.visible = on;
    for (const m of meshes) m.visible = !on;
    if (ivyMesh) ivyMesh.visible = !on;
    for (const m of movers) m.mesh.visible = !on;
    for (const m of kitMeshes) m.visible = !on;   // the commander's merged view on Low skips the kit props too (draw calls)
  }
  const offQuality = onQualityChange(() => { setMerged(false); });

  return {
    id: 'outposts',
    frame() {
      if (!meshes.length) return;
      const want = commanderMerge();
      if (want !== !!(merged && merged.visible)) setMerged(want);
      const t = performance.now() / 1000;
      tuftMat.userData.uTime.value = ivyMat.userData.uTime.value = t;
      for (const m of movers) if (m.mesh.visible) pose(m, t);
    },
    dispose() {
      offQuality();
      offKit();
      offVillage();
      for (const c of solids) game.colliders.remove(c);
      teardown();
      material.dispose();
      tuftMat.dispose();
      ivyMat.dispose();
      movingMat.dispose();
      game.scene.remove(group);
    },
  };
}
