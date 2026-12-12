// The flux well (V.2e-b): an authored resource node. A broken ring of mossy stones around a glowing teal pool, a cluster
// of faceted flux crystals rising out of it, grass tufts and loose rocks around the rim, a soft light pool on the ground
// and a faint light column you can see across the map. Three draw calls per well (stone, crystals, additive light), the
// geometry and materials are built once and shared by every well. Presentation only; the extractor that replaces it is
// drawn by structures.js (this module is re-exported there as buildWell).

import * as THREE from 'three';
import { PROPS } from './props-data.js';
import { SURF, prep, place, paint, jitter, merge, reshade, rockGeometry, slab, tuftGeometry, surfaceMaterial, col, hash3 } from './props.js';
import { hash2 } from '../../shared/terrain.js';

const W = PROPS.well;
let kit = null;

function crystalShard(r, h, seed) {
  const tipH = r * 2.4;
  const prism = new THREE.CylinderGeometry(r * 0.62, r, h, 6, 1, true).translate(0, h / 2, 0);
  const tip = new THREE.ConeGeometry(r * 0.62, tipH, 6).translate(0, h + tipH / 2, 0);
  const g = merge([prep(prism, '#ffffff'), prep(tip, '#ffffff')]);
  jitter(g, r * 0.07, seed);
  reshade(g);
  const base = col('#0f6652'), mid = col(W.crystal), top = col(W.crystalCore), top2 = new THREE.Color();
  const total = h + tipH;
  paint(g, (x, y, z, nx, ny, nz, out) => {
    const t = Math.min(1, Math.max(0, y / total));
    out.copy(base).lerp(mid, Math.min(1, t * 1.7));
    out.lerp(top2.copy(top), Math.max(0, t - 0.7) * 1.4);
    out.multiplyScalar(0.8 + 0.4 * Math.max(0, nx * 0.4 + ny * 0.7 + nz * 0.3) + hash3(x, y, z, seed) * 0.08);
  });
  return g;
}

/** Fades an additive mesh out toward its silhouette (column and halo) so it has no hard edge; flat discs are left alone. */
function softLight(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSN;\nvarying vec3 vSV;\nvarying float vFlat;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlat = abs(normal.y);\nvSN = normalize(normalMatrix * normal);\nvSV = (modelViewMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSN;\nvarying vec3 vSV;\nvarying float vFlat;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float fd = abs(dot(normalize(vSN), normalize(-vSV)));
        diffuseColor.a *= mix(pow(fd, 1.4), 1.0, step(0.9, vFlat));`);
  };
  return mat;
}

function buildKit() {
  const stone = [], crystal = [], light = [];
  const rim = 3.3;
  const moss = col(W.moss), pal = [col(W.rock), col('#9a968c'), col('#7f7c76'), col(W.rockDark)];
  // Rim blocks: a ring with a few gaps, each a chunky jittered block with moss on top.
  const n = 13;
  for (let i = 0; i < n; i++) {
    if (hash2(i, 3, 91) < 0.22) continue;
    const a = (i / n) * Math.PI * 2 + (hash2(i, 5, 91) - 0.5) * 0.12;
    const w = 1.1 + hash2(i, 7, 91) * 0.7, h = 0.45 + hash2(i, 9, 91) * 0.6, d = 0.8 + hash2(i, 11, 91) * 0.4;
    const g = slab(w, h, d, pal[i % pal.length], SURF.plain);
    jitter(g, 0.07, 100 + i); reshade(g);
    paint(g, (x, y, z, nx, ny, nz, out) => {
      out.multiplyScalar(0.9 + hash3(x, y, z, i) * 0.2);
      if (ny > 0.5) out.lerp(moss, 0.4 + hash3(x * 2, 0, z * 2, i) * 0.3);
      else out.lerp(moss, Math.max(0, 0.3 - y) * 0.9);
    });
    place(g, { x: Math.cos(a) * rim, z: Math.sin(a) * rim, ry: -a + Math.PI / 2 + (hash2(i, 13, 91) - 0.5) * 0.25, rz: (hash2(i, 15, 91) - 0.5) * 0.12, y: -0.15 });
    stone.push(g);
  }
  // Loose rocks around and a few fallen into the basin.
  for (let i = 0; i < W.rocks; i++) {
    const a = hash2(i, 21, 92) * Math.PI * 2, r = 4.2 + hash2(i, 22, 92) * 2.6;
    stone.push(place(rockGeometry(0.35 + hash2(i, 23, 92) * 0.55, 200 + i, { detail: 1, squash: 0.7, moss: 0.5 }), { x: Math.cos(a) * r, z: Math.sin(a) * r, y: -0.1 }));
  }
  // Grass tufts hugging the stones (static, double-sided material).
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + hash2(i, 31, 93) * 0.3, r = 3.9 + hash2(i, 32, 93) * 1.8;
    const t = prep(tuftGeometry({ blades: 12, radius: 0.24, height: 0.8, width: 0.045, seed: 300 + i, root: "#3a6a2c", mid: "#6a9a40", tip: "#b8d276" }));
    stone.push(place(t, { x: Math.cos(a) * r, z: Math.sin(a) * r, ry: hash2(i, 33, 93) * 6.28, sx: 1 + hash2(i, 34, 93) * 0.5, sy: 0.9 + hash2(i, 35, 93) * 0.7, sz: 1 + hash2(i, 34, 93) * 0.5 }));
  }

  // Crystals: a tall cluster in the middle, a ring of smaller shards leaning out, all rooted in the pool.
  for (let i = 0; i < W.shards; i++) {
    const tall = i < 3;
    const a = i * 2.4 + 0.4, r = tall ? 0.25 + hash2(i, 41, 94) * 0.5 : 0.9 + hash2(i, 42, 94) * 1.2;
    const rad = tall ? 0.28 + hash2(i, 43, 94) * 0.12 : 0.14 + hash2(i, 44, 94) * 0.12;
    const hgt = tall ? 2.0 + hash2(i, 45, 94) * 1.1 : 0.7 + hash2(i, 46, 94) * 0.9;
    const lean = tall ? 0.08 + hash2(i, 47, 94) * 0.1 : 0.28 + hash2(i, 48, 94) * 0.28;
    const g = crystalShard(rad, hgt, 400 + i);
    place(g, { x: Math.cos(a) * r, z: Math.sin(a) * r, y: 0.2, rz: -Math.cos(a) * lean, rx: Math.sin(a) * lean, ry: a });
    crystal.push(g);
  }
  // The pool: a dark teal disc, slightly sunken inside the rim, glowing through the crystals' emissive.
  const pool = prep(new THREE.CircleGeometry(rim - 0.35, 28).rotateX(-Math.PI / 2), W.pool);
  place(pool, { y: 0.16 });
  crystal.push(pool);

  // Additive light: the column, a halo around the crystals and a pool of light on the ground (vertex colour = strength).
  const tone = (g, v, fn) => {
    const c = new Float32Array(g.attributes.position.count * 3);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = fn ? fn(p.getX(i), p.getY(i), p.getZ(i)) : v; c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = k; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.deleteAttribute('uv');
    return g.index ? g.toNonIndexed() : g;
  };
  light.push(tone(new THREE.CylinderGeometry(1.1, 2.4, W.beamHeight, 12, 6, true).translate(0, W.beamHeight / 2, 0), 0, (x, y) => 1.1 * (1 - y / W.beamHeight) ** 1.5 + 0.12));
  light.push(tone(new THREE.SphereGeometry(2.2, 14, 10).translate(0, 1.8, 0), 0, (x, y, z) => 0.55 * Math.max(0, 1 - Math.hypot(x, y - 1.8, z) / 2.2) ** 1.5));
  light.push(tone(new THREE.CircleGeometry(6.2, 36).rotateX(-Math.PI / 2).translate(0, 0.07, 0), 0, (x, y, z) => 0.9 * Math.max(0, 1 - Math.hypot(x, z) / 6.2) ** 1.8));

  const stoneG = merge(stone), crystalG = merge(crystal), lightG = merge(light);
  for (const g of [stoneG, crystalG, lightG]) g.computeBoundingSphere();
  return {
    stone: stoneG, crystal: crystalG, light: lightG,
    stoneMat: Object.assign(surfaceMaterial({ roughness: 1 }), { side: THREE.DoubleSide }),
    crystalMat: new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, emissive: W.crystal, emissiveIntensity: 0.85, roughness: 0.28, metalness: 0.1 }),
    lightMat: softLight(new THREE.MeshBasicMaterial({ color: W.crystal, vertexColors: true, transparent: true, opacity: W.beamOpacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })),
  };
}

let count = 0;

/** A flux well: { group, update(dt, t), dispose(), colliders }. Geometry and materials are shared between wells. */
export function buildWell() {
  kit = kit || buildKit();
  const group = new THREE.Group();
  group.name = 'well';
  const inner = new THREE.Group();
  inner.rotation.y = (count++ * 2.39996) % (Math.PI * 2);   // golden-angle turn: neighbouring wells do not look alike
  const stone = new THREE.Mesh(kit.stone, kit.stoneMat);
  stone.castShadow = stone.receiveShadow = true;
  const crystal = new THREE.Mesh(kit.crystal, kit.crystalMat);
  crystal.castShadow = true;
  const light = new THREE.Mesh(kit.light, kit.lightMat);
  light.renderOrder = 2;
  inner.add(stone, crystal, light);
  group.add(inner);
  const phase = count * 1.3;
  return {
    group,
    colliders: [],
    update(dt, t) {
      // Slow breathing of the light column and halo (the shared material pulses once per frame per well: cheap).
      kit.lightMat.opacity = W.beamOpacity * (0.88 + 0.12 * Math.sin(t * 1.4 + phase));
      kit.crystalMat.emissiveIntensity = 0.85 + 0.15 * Math.sin(t * 2.1 + phase);
    },
    dispose() { /* geometry and materials are shared and live for the page */ },
  };
}
