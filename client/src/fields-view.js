// Control Field towers and pads (P3.5): one procedural model per field type (fields-view-data.js LOOKS), in the grassland
// palette of the prop kit (props.js: merged vertex-coloured geometry, one shared surface material). A tower is cheap: a
// merged `body` mesh (stone, timber, rust, iron; the shared material), a merged `accent` mesh (banners, crystals, lamps: it takes
// the owner's colour and the capture glow through its own per-field material) and, for Flux and Uplink, a small spinning
// part. Geometry is built once per type and shared by every field of that type. Presentation only; the solid tower the
// rules use is a 1.7 m box (shared/game/fields-data.js), the models keep their mass inside about 3 m.

import * as THREE from 'three';
import { SURF, prep, place, paint, merge, jitter, reshade, slab, beam, surfaceMaterial, hash3, col } from './props.js';
import { PALETTE as P, HIVE_HIDE, lookOf } from './fields-view-data.js';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { organic } from './surface-detail.js';

const DESIGN_H = 13;       // the tower height the models are drawn for (fields-data.js tower.height); other heights scale in y
const WHITE = '#ffffff';

// ---------------------------------------------------------------- small builders

/** A (tapered) cylinder standing on y = 0. */
const cyl = (rTop, rBot, h, seg, color, t = {}, surf = SURF.plain) => place(prep(new THREE.CylinderGeometry(rTop, rBot, h, seg).translate(0, h / 2, 0), color, surf), t);
const cone = (r, h, seg, color, t = {}, surf = SURF.plain) => place(prep(new THREE.ConeGeometry(r, h, seg).translate(0, h / 2, 0), color, surf), t);
const ball = (r, color, t = {}, detail = 1) => place(prep(new THREE.IcosahedronGeometry(r, detail), color), t);
const shard = (r, h, color, t = {}) => place(prep(new THREE.OctahedronGeometry(r, 0).scale(1, h / (r * 2), 1), color), t);

/** Brightens upward / darkens the foot: a cheap ambient-occlusion look for stacked blocks. */
function shade(g, seed, lo = 0.82, hi = 1.08, height = 14) {
  return paint(g, (x, y, z, nx, ny, nz, out) => out.multiplyScalar(lo + (hi - lo) * Math.min(1, Math.max(0, y / height)) + (hash3(x, y, z, seed) - 0.5) * 0.08));
}

/** The stone plinth every tower stands on: an octagonal slab with a mossy fringe and a darker collar. */
function plinth(list, tint) {
  const base = cyl(2.9, 3.1, 0.5, 8, P.stoneLight, { ry: Math.PI / 8 }, SURF.masonry);
  shade(base, 3, 0.85, 1.05, 0.5);
  paint(base, (x, y, z, nx, ny, nz, out) => { if (ny > 0.5) out.lerp(col(P.moss), 0.18 + hash3(x * 2, 0, z * 2, 5) * 0.2); });
  list.push(base, cyl(2.3, 2.5, 0.28, 8, tint, { y: 0.5, ry: Math.PI / 8 }, SURF.masonry));
  for (let i = 0; i < 8; i++) { // a few mossy stones along the fringe
    const a = (i / 8) * Math.PI * 2 + 0.2;
    list.push(ball(0.34 + hash3(i, 0, 1, 7) * 0.2, P.moss, { x: Math.cos(a) * 3.0, z: Math.sin(a) * 3.0, y: 0.05, sy: 0.6 }, 0));
  }
}

/** Banner cloth: a thin double-sided slab (accent, white; the owner's colour comes from the material). */
const cloth = (w, h, x, y, z, ry = 0, rz = 0) => place(prep(new THREE.BoxGeometry(w, h, 0.07).translate(0, -h / 2, 0), WHITE), { x, y, z, ry, rz });

// ---------------------------------------------------------------- the five towers
// Each builder fills { body, accent, spinBody, spinAccent } with prepped geometries and returns { pivot, top }: the height of the
// spin pivot (above the plinth) and the height of the tower's top, where the beam starts.

function forward({ body, accent }) {
  plinth(body, P.stone);
  const tier = (w, h, y, c, seed) => { const g = slab(w, h, w, c, SURF.masonry, { y }); shade(g, seed, 0.8, 1.08, 10); return g; };
  body.push(tier(4.0, 2.6, 0.78, P.stone, 11), tier(3.2, 2.6, 3.38, P.timber, 12), tier(2.5, 2.4, 5.98, P.stone, 13));
  body.push(slab(3.5, 0.34, 3.5, P.timber, SURF.wood, { y: 8.38 }));
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {      // corner posts and battlement blocks
    body.push(slab(0.3, 1.1, 0.3, P.timber, SURF.wood, { x: sx * 1.55, z: sz * 1.55, y: 8.72 }));
    body.push(slab(0.8, 0.9, 0.8, P.stoneLight, SURF.masonry, { x: sx * 1.85, z: sz * 1.85, y: 0.78, ry: Math.PI / 4 }));
  }
  body.push(cyl(0.11, 0.16, 5.4, 6, P.iron, { y: 8.72 }, SURF.metal));
  body.push(ball(0.2, P.iron, { y: 14.1 }, 0));
  // Banners hang on the four faces of the middle tier; a big flag flies on the mast.
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2, d = 1.65;
    accent.push(cloth(0.95, 2.1, Math.sin(a) * d, 5.7, Math.cos(a) * d, a));
  }
  accent.push(cloth(2.6, 1.5, 1.4, 13.6, 0, 0));
  accent.push(place(prep(new THREE.ConeGeometry(0.75, 1.0, 3).rotateZ(-Math.PI / 2).translate(0.5, -0.75, 0), WHITE), { x: 2.7, y: 13.6 }));
  return { pivot: 0, top: 14.2 };
}

function flux({ body, accent, spinAccent, spinBody }) {
  plinth(body, P.pale);
  const obelisk = cyl(0.62, 1.45, 8.6, 4, P.stoneLight, { y: 0.78, ry: Math.PI / 4 }, SURF.masonry);
  shade(obelisk, 21, 0.8, 1.12, 9);
  body.push(obelisk, cone(0.78, 1.2, 4, P.pale, { y: 9.38, ry: Math.PI / 4 }, SURF.masonry));
  const rAt = (y) => 1.45 - (0.83 * (y - 0.78)) / 8.6;   // the obelisk's corner radius at height y
  for (const y of [2.2, 5.0]) body.push(cyl(rAt(y + 0.3) + 0.14, rAt(y) + 0.14, 0.3, 4, P.stoneDark, { y, ry: Math.PI / 4 }, SURF.masonry));
  // Glowing veins down the four faces and a ring of studs at the collar.
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    accent.push(place(prep(new THREE.BoxGeometry(0.16, 6.6, 0.1), WHITE), { x: Math.sin(a) * 0.78, z: Math.cos(a) * 0.78, y: 4.4, ry: a, rx: -0.07 }));
    accent.push(ball(0.2, WHITE, { x: Math.sin(a) * 1.5, z: Math.cos(a) * 1.5, y: 1.1 }, 0));
  }
  // The crown: three shards in orbit round a bigger one, and a thin ring (spins slowly).
  spinAccent.push(shard(0.5, 2.2, WHITE, { y: 0 }));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    spinAccent.push(shard(0.34, 1.35, WHITE, { x: Math.cos(a) * 1.35, z: Math.sin(a) * 1.35, y: -0.15 + 0.3 * (i % 2), rz: -Math.cos(a) * 0.25, rx: Math.sin(a) * 0.25 }));
  }
  spinBody.push(place(prep(new THREE.TorusGeometry(1.35, 0.07, 5, 18).rotateX(Math.PI / 2), P.iron, SURF.metal), { y: -0.9 }));
  return { pivot: 11.6, top: 13.2 };
}

function salvage({ body, accent }) {
  plinth(body, P.stone);
  const hut = slab(3.7, 2.7, 3.1, P.rust, SURF.metal, { y: 0.78, x: -0.2 });
  shade(hut, 31, 0.78, 1.1, 3);
  body.push(hut);
  body.push(slab(4.2, 0.28, 3.6, P.iron, SURF.metal, { y: 3.48, x: -0.2, rz: 0.1 }));
  for (const [x, z, s, c] of [[1.9, 1.2, 1.0, P.timber], [1.7, -0.6, 0.8, P.rust], [2.2, 0.2, 0.7, P.stoneDark], [-2.1, -1.6, 0.9, P.timber]]) {
    body.push(slab(s, s, s, c, c === P.timber ? SURF.wood : SURF.metal, { x, z, y: 0.78, ry: x + z }));
  }
  body.push(cyl(0.34, 0.5, 8.2, 8, P.iron, { y: 3.7, x: -0.2 }, SURF.metal));          // the mast
  body.push(beam([-0.2, 11.4, 0], [4.1, 12.5, 0], 0.34, P.rust, SURF.metal));            // the boom
  body.push(beam([-0.2, 11.4, 0], [-2.6, 11.0, 0], 0.3, P.iron, SURF.metal));
  body.push(slab(0.9, 0.7, 0.8, P.stoneDark, SURF.metal, { x: -2.7, y: 10.45 }));          // counterweight
  body.push(beam([-0.2, 11.7, 0], [1.7, 12.5, 0], 0.1, P.iron, SURF.metal));
  body.push(cyl(0.035, 0.035, 3.6, 4, P.iron, { x: 3.9, y: 8.9 }, SURF.metal));            // the cable
  accent.push(ball(0.34, WHITE, { x: 3.9, y: 8.75 }, 0));                                   // the hook's lamp
  accent.push(place(prep(new THREE.TorusGeometry(0.28, 0.06, 5, 10).rotateY(Math.PI / 2), WHITE), { x: 3.9, y: 8.4 }));
  accent.push(ball(0.3, WHITE, { x: -0.2, y: 12.0 }, 0));
  for (const z of [-1.2, 0, 1.2]) accent.push(slab(0.14, 0.6, 0.7, WHITE, SURF.plain, { x: 1.7, y: 1.5, z }));  // warning plates on the hut
  accent.push(cloth(1.2, 1.5, -2.06, 3.0, 0.6, Math.PI / 2));
  return { pivot: 0, top: 13.0 };
}

function hive({ body, accent }) {
  const root = cyl(2.8, 3.1, 0.45, 8, P.chitin, { ry: 0.4 });
  shade(root, 41, 0.8, 1.0, 0.5);
  paint(root, (x, y, z, nx, ny, nz, out) => { if (ny > 0.5) out.lerp(col(P.moss), 0.45 + hash3(x * 2, 0, z * 2, 6) * 0.25); });
  body.push(root);
  for (let i = 0; i < 7; i++) {   // roots creeping over the plinth into the pod
    const a = (i / 7) * Math.PI * 2 + 0.3;
    body.push(cone(0.34, 4.2, 5, i % 2 ? P.chitin : P.timber, { x: Math.cos(a) * 2.3, z: Math.sin(a) * 2.3, y: 0.3, rz: Math.cos(a) * 0.42, rx: -Math.sin(a) * 0.42 }));
  }
  const pod = ball(1, P.chitin, { y: 4.3, sx: 1.9, sy: 3.4, sz: 1.9 }, 4); jitter(pod, 0.05, 43); reshade(pod);
  paint(pod, (x, y, z, nx, ny, nz, out) => { out.lerp(col(P.timber), Math.max(0, Math.sin(y * 3.1 + x)) * 0.35); out.multiplyScalar(0.8 + hash3(x, y, z, 44) * 0.3); });
  const bulb = ball(1, P.chitin, { y: 8.6, sx: 1.35, sy: 1.9, sz: 1.35 }, 3); jitter(bulb, 0.04, 45); reshade(bulb);
  body.push(pod, bulb);
  for (let i = 0; i < 3; i++) {   // three curved horns round the crown
    const a = (i / 3) * Math.PI * 2 + 0.5;
    body.push(cone(0.42, 3.4, 6, P.stoneLight, { x: Math.cos(a) * 0.95, z: Math.sin(a) * 0.95, y: 9.6, rz: -Math.cos(a) * 0.5, rx: Math.sin(a) * 0.5 }));
  }
  // Glowing: a core in the crown and a ring of lamps (spores) round the pod.
  accent.push(ball(0.62, WHITE, { y: 10.2 }, 3));
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2, y = 2.6 + (i % 3) * 1.45, r = 1.85 - Math.abs(y - 4.3) * 0.2;
    accent.push(ball(0.17 + (i % 2) * 0.05, WHITE, { x: Math.cos(a) * r, z: Math.sin(a) * r, y }, 2));
  }
  return { pivot: 0, top: 13.0 };
}

function uplink({ body, accent, spinBody, spinAccent }) {
  plinth(body, P.stone);
  body.push(slab(3.0, 1.2, 3.0, P.stoneLight, SURF.masonry, { y: 0.78 }));              // the relay hut at the foot
  body.push(slab(0.5, 0.8, 1.2, P.iron, SURF.metal, { y: 1.98, x: 1.2 }));
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {                          // lattice legs, braces and the platform
    body.push(beam([sx * 1.25, 1.9, sz * 1.25], [sx * 0.42, 10.3, sz * 0.42], 0.17, P.pale, SURF.metal));
    body.push(slab(0.12, 3.6, 0.12, P.iron, SURF.metal, { x: sx * 0.42, z: sz * 0.42, y: 10.4 }));   // a whip antenna
  }
  for (const [y, k] of [[3.6, 0.94], [6.1, 0.7], [8.4, 0.5]]) {
    const w = 1.25 * (1 - (y - 1.9) / 8.4 * 0.66) * 0.86;
    body.push(beam([-w, y, -w], [w, y, -w], 0.1, P.iron, SURF.metal), beam([-w, y, w], [w, y, w], 0.1, P.iron, SURF.metal),
      beam([-w, y, -w], [-w, y, w], 0.1, P.iron, SURF.metal), beam([w, y, -w], [w, y, w], 0.1, P.iron, SURF.metal));
    if (k) body.push(beam([-w, y, -w], [w * 0.8, y + 2.0, w * 0.8], 0.07, P.iron, SURF.metal));
  }
  body.push(slab(1.6, 0.26, 1.6, P.pale, SURF.metal, { y: 10.3 }));
  // The dish (spins: scans the sky), bowl opening up and tilted, with its feed on a thin arm.
  const tilt = (g) => place(g, { rx: -0.55 });
  const dish = tilt(prep(new THREE.SphereGeometry(2.0, 18, 6, 0, Math.PI * 2, 0, 0.95).translate(0, -1.7, 0), P.pale, SURF.metal));
  shade(dish, 61, 0.9, 1.15, 2);
  spinBody.push(dish, tilt(prep(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 4).translate(0, 1.2, 0), P.iron, SURF.metal)));
  spinAccent.push(tilt(prep(new THREE.IcosahedronGeometry(0.26, 0).translate(0, 2.4, 0), WHITE)));
  spinAccent.push(tilt(prep(new THREE.TorusGeometry(1.62, 0.05, 4, 24).rotateX(Math.PI / 2).translate(0, -0.55, 0), WHITE)));
  for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) accent.push(ball(0.15, WHITE, { x: sx * 0.42, z: sz * 0.42, y: 14.0 }, 0));
  accent.push(cloth(0.9, 1.4, 0, 3.4, 1.28, 0));
  return { pivot: 11.4, top: 14.2 };
}

const BUILDERS = { forward, flux, salvage, hive, uplink };

/** The merged geometry of one tower type: { body, accent, spinBody, spinAccent (each a BufferGeometry or null), pivot, top }. */
export function buildTowerGeometry(type) {
  const lists = { body: [], accent: [], spinBody: [], spinAccent: [] };
  const key = BUILDERS[type] ? type : 'flux';
  const { pivot, top } = BUILDERS[key](lists);
  const out = { pivot, top, key };
  for (const [name, list] of Object.entries(lists)) {
    if (!list.length) { out[name] = null; continue; }
    out[name] = merge(list);
    out[name].computeBoundingBox();
    out[name].computeBoundingSphere();
  }
  return out;
}

// ---------------------------------------------------------------- pads

/** A pad (unit radius, scaled by the pad's radius): a low paved octagon with an inset and corner studs; a ring-and-studs overlay for the owner's tint. */
function buildPadGeometry() {
  const slabG = cyl(1, 1.07, 0.3, 8, P.stoneLight, { ry: Math.PI / 8 }, SURF.masonry);
  const inset = cyl(0.72, 0.76, 0.06, 8, P.stoneDark, { y: 0.29, ry: Math.PI / 8 }, SURF.masonry);
  shade(slabG, 71, 0.85, 1.05, 0.3);
  const studs = [];
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; studs.push(cyl(0.07, 0.09, 0.14, 5, P.iron, { x: Math.cos(a) * 0.9, z: Math.sin(a) * 0.9, y: 0.29 }, SURF.metal)); }
  const ring = prep(new THREE.RingGeometry(0.8, 1, 32).rotateX(-Math.PI / 2), WHITE);
  const marks = [];
  for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2; marks.push(place(prep(new THREE.BoxGeometry(0.1, 0.02, 0.34), WHITE), { x: Math.cos(a) * 0.55, z: Math.sin(a) * 0.55, ry: -a, y: 0.02 })); }
  return { slab: merge([slabG, inset, ...studs]), ring: merge([ring, ...marks]) };
}

// ---------------------------------------------------------------- the kit

/**
 * The shared pieces for all fields of a scene: geometry per type (built on first use), the stone material and the
 * pad geometry. `tower(type, accentMat, height)` returns a Group with the meshes; `spin` (or null) is the part to turn
 * and `top` the height of the beam's foot. dispose() frees everything the kit made (not the per-field accent materials).
 */
export function createFieldsKit() {
  const geos = new Map();
  const stone = Object.assign(surfaceMaterial({ roughness: 1 }), { side: THREE.DoubleSide });
  let hide = null;   // the hive tower is grown, not built
  const halo = new THREE.SphereGeometry(2.6, 14, 10);
  let pads = null;
  const typeGeo = (type) => {
    const key = BUILDERS[type] ? type : 'flux';
    if (!geos.has(key)) geos.set(key, buildTowerGeometry(key));
    return geos.get(key);
  };
  return {
    stone, halo,
    padGeometry() { return (pads = pads || buildPadGeometry()); },
    geometry: typeGeo,
    tower(type, accentMat, height = DESIGN_H) {
      const g = typeGeo(type), look = lookOf(type);
      const group = new THREE.Group();
      group.name = `tower:${type}`;
      group.scale.y = height / DESIGN_H;
      const mesh = (geo, mat, shadow) => { const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = true; return m; };
      group.add(mesh(g.body, type === 'hive' ? (hide ||= organic(new MeshStandardNodeMaterial({ side: THREE.DoubleSide }), HIVE_HIDE)) : stone, true));
      if (g.accent) group.add(mesh(g.accent, accentMat, false));
      let spin = null;
      if (g.spinBody || g.spinAccent) {
        spin = new THREE.Group();
        spin.position.y = g.pivot;
        if (g.spinBody) spin.add(mesh(g.spinBody, stone, true));
        if (g.spinAccent) spin.add(mesh(g.spinAccent, accentMat, false));
        group.add(spin);
      }
      return { group, spin, top: g.top * (height / DESIGN_H), look };
    },
    dispose() {
      for (const g of geos.values()) for (const k of ['body', 'accent', 'spinBody', 'spinAccent']) g[k]?.dispose();
      geos.clear();
      pads?.slab.dispose(); pads?.ring.dispose(); pads = null;
      halo.dispose();
      stone.dispose(); hide?.dispose();
    },
  };
}
