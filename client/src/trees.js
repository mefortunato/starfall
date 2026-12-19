// Trees (V.2c): three procedural silhouettes (broadleaf, conifer, dead snag) drawn as instanced meshes,
// scattered from the map seed into groves with open meadows between. Visual only: no collision, nothing in
// shared/ reads them. Trees stay out of base, well, nest and outpost clearings (the map's flats), off steep
// ground and out of ponds. Each species has a full mesh near the camera and a tiny one farther out; the
// preset sets how far trees are drawn (treeRadius), where the LOD switches (treeLodDist), how many survive
// thinning (treeDensity) and whether they cast shadows (treeShadows). That is 6 draw calls in total.
// Q.6: once the Quaternius nature kit has loaded (vegetation.js) the procedural meshes give way to its tree models: a few
// variants per species, picked from a seeded hash, each with a full and a far LOD; the placement below is unchanged. If
// the kit fails to load, the procedural trees stay.

import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { uniform, positionLocal, positionGeometry, positionWorld, sin, cos, vec3 } from 'three/tsl';
import { createNoise2D } from 'simplex-noise';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CHUNK_SIZE } from '../../shared/constants.js';
import { hash2, mulberry32, smoothstep } from '../../shared/terrain.js';
import { TREES as T } from './trees-data.js';
import { getQuality } from './quality.js';
import { VEGETATION as VEG } from './vegetation-data.js';
import { pickWeighted, lodFor } from './vegetation-logic.js';
import { onNatureKit } from './vegetation.js';

const KINDS = ['broadleaf', 'conifer', 'snag'];
const CAPACITY = 2600;     // instances per mesh (a hard cap on a dense preset)
const REBUILD_MOVE = 14;   // m the camera moves before the instance lists are rebuilt

const col = (hex) => new THREE.Color(hex);

/** A geometry with a vertical vertex-colour gradient from `bottom` to `top` (heights in the geometry's own units). */
function tinted(geo, bottom, top, y0, y1, jitter = 0, seed = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const p = g.attributes.position, colors = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    if (jitter) { // deterministic lumpiness, identical for coincident vertices
      const k = hash2(Math.round(p.getX(i) * 997), Math.round(p.getZ(i) * 991 + p.getY(i) * 53), seed);
      const k2 = hash2(Math.round(p.getX(i) * 983), Math.round(p.getY(i) * 977 + p.getZ(i) * 61), seed + 7);
      p.setXYZ(i, p.getX(i) * (1 + (k - 0.5) * jitter), p.getY(i) * (1 + (k2 - 0.5) * jitter), p.getZ(i) * (1 + (k2 - 0.5) * jitter));
    }
    const t = Math.min(1, Math.max(0, (p.getY(i) - y0) / (y1 - y0)));
    c.copy(bottom).lerp(top, t);
    colors.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

const moved = (geo, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => geo.scale(sx, sy, sz).translate(x, y, z);

/** Builds the full and the far mesh geometry of each species (units: metres at scale 1). */
export function buildTreeGeometries() {
  const S = T.species;
  const out = {};

  // Broadleaf: a short trunk and a lumpy round crown made of three blobs.
  {
    const s = S.broadleaf, tr = col(s.trunk), cr = col(s.crown), ct = col(s.crownTop);
    const trunk = tinted(new THREE.CylinderGeometry(0.18, 0.3, 3.4, 6).translate(0, 1.7, 0), tr.clone().multiplyScalar(0.7), tr, 0, 3.4);
    const crowns = [
      tinted(moved(new THREE.IcosahedronGeometry(2.2, 1), 0, 4.6, 0, 1, 0.85, 1), cr, ct, 2.6, 6.6, 0.35, 11),
      tinted(moved(new THREE.IcosahedronGeometry(1.5, 0), 1.3, 3.8, 0.5, 1, 0.9, 1), cr, ct, 2.6, 6.6, 0.3, 12),
      tinted(moved(new THREE.IcosahedronGeometry(1.4, 0), -1.1, 4.1, -0.7, 1, 0.9, 1), cr, ct, 2.6, 6.6, 0.3, 13),
    ];
    out.broadleaf = {
      full: mergeGeometries([trunk, ...crowns]),
      far: mergeGeometries([
        tinted(new THREE.CylinderGeometry(0.2, 0.3, 3, 4).translate(0, 1.5, 0), tr, tr, 0, 3),
        tinted(moved(new THREE.IcosahedronGeometry(2.3, 0), 0, 4.5, 0, 1, 0.9, 1), cr, ct, 2.2, 6.8, 0.2, 14),
      ]),
    };
  }

  // Conifer: a thin trunk under three stacked cones.
  {
    const s = S.conifer, tr = col(s.trunk), cr = col(s.crown), ct = col(s.crownTop);
    const trunk = tinted(new THREE.CylinderGeometry(0.14, 0.26, 2, 5).translate(0, 1, 0), tr.clone().multiplyScalar(0.7), tr, 0, 2);
    const cone = (r, h, y, seed) => tinted(new THREE.ConeGeometry(r, h, 8).translate(0, y + h / 2, 0), cr, ct, 1, 9, 0.12, seed);
    out.conifer = {
      full: mergeGeometries([trunk, cone(2.1, 3.2, 1.4, 21), cone(1.6, 3, 3.6, 22), cone(1.05, 2.8, 5.8, 23)]),
      far: mergeGeometries([
        tinted(new THREE.CylinderGeometry(0.15, 0.25, 1.6, 4).translate(0, 0.8, 0), tr, tr, 0, 1.6),
        tinted(new THREE.ConeGeometry(1.9, 7.6, 6).translate(0, 1.2 + 3.8, 0), cr, ct, 1, 9),
      ]),
    };
  }

  // Snag: a bare, weathered trunk with a few broken limbs.
  {
    const s = S.snag, tr = col(s.trunk), tt = col(s.crownTop);
    const limb = (len, rx, ry, y, seed) => {
      const g = new THREE.CylinderGeometry(0.04, 0.12, len, 4).translate(0, len / 2, 0);
      g.rotateZ(rx).rotateY(ry).translate(0, y, 0);
      return tinted(g, tr, tt, 0, 6, 0, seed);
    };
    const trunk = tinted(new THREE.CylinderGeometry(0.08, 0.3, 5.6, 5).translate(0, 2.8, 0), tr.clone().multiplyScalar(0.8), tt, 0, 5.6, 0.1, 31);
    out.snag = {
      full: mergeGeometries([trunk, limb(2.2, 0.9, 0.3, 3.4, 32), limb(1.7, -0.8, 2.4, 4.3, 33), limb(1.3, 0.7, 4.4, 2.5, 34)]),
      far: tinted(new THREE.CylinderGeometry(0.06, 0.28, 5.4, 4).translate(0, 2.7, 0), tr, tt, 0, 5.4),
    };
  }
  return out;
}

/** Foliage sway: vertices move in proportion to height squared, phased by the tree's position. */
function windMaterial() {
  const mat = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
  const uTime = uniform(0);
  mat.userData.uTime = uTime;
  const ph = uTime.mul(T.sway.speed).add(positionWorld.x.mul(0.13)).add(positionWorld.z.mul(0.17));
  // Height comes from the raw geometry: under NodeMaterial, positionLocal is already instance-transformed here, so
  // its y is the terrain height and the sway would scale with where the instance sits (and jump as the camera moves).
  const k = positionGeometry.y.mul(positionGeometry.y).mul(T.sway.amount * 0.12);
  mat.positionNode = positionLocal.add(vec3(sin(ph).mul(k), 0.0, cos(ph.mul(0.83)).mul(k).mul(0.7)));
  return mat;
}

export class Trees {
  /**
   * terrain: the shared Terrain (its flats are the clearings). Add `exclude(x, z)` later (ponds): trees skip
   * any point it returns true for.
   */
  constructor(scene, terrain) {
    this.scene = scene;
    this.terrain = terrain;
    this.exclude = null;
    const rnd = mulberry32(terrain.seed ^ T.seedSalt);
    this.nGrove = createNoise2D(rnd);
    this.nKind = createNoise2D(rnd);
    this.lists = new Map();      // chunk key -> trees
    this.center = null;          // camera position at the last rebuild
    this.preset = null;
    this.dirty = true;

    const geos = buildTreeGeometries();
    this.mat = windMaterial();
    this.meshes = {};
    this.group = new THREE.Group();
    this.group.name = 'trees';
    for (const kind of KINDS) for (const lod of ['full', 'far']) {
      const m = new THREE.InstancedMesh(geos[kind][lod], this.mat, CAPACITY);
      m.count = 0;
      m.frustumCulled = false;   // instances are spread over the whole view; the lists are already range-limited
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, new THREE.Color(1, 1, 1));
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      this.meshes[`${kind}.${lod}`] = m;
      this.group.add(m);
    }
    scene.add(this.group);
    this.kit = null;
    this.setDetail();
    onNatureKit((kit) => this.setKit(kit));
  }

  /** Swaps the procedural trees for the kit's models (no-op if a model is missing). Safe to call before or after setDetail. */
  setKit(kit) {
    const names = Object.values(VEG.species).flat().map((e) => e.name);
    if (this.kit || !names.every((n) => kit.has(n))) return;
    const meshes = {};
    const group = new THREE.Group();
    group.name = 'trees-kit';
    for (const kind of KINDS) {
      VEG.species[kind].forEach((entry, vi) => {
        const variant = kit.variant(entry.name, entry.scale, 'tree');
        variant.lods.forEach((lod, li) => {
          const m = new THREE.InstancedMesh(lod.geometry, lod.materials, VEG.capacity.tree);
          m.count = 0;
          m.frustumCulled = false;
          m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          m.setColorAt(0, new THREE.Color(1, 1, 1));
          m.instanceColor.setUsage(THREE.DynamicDrawUsage);
          m.name = `tree-${kind}-${vi}-${li}`;
          meshes[`${kind}.${vi}.${li}`] = m;
          group.add(m);
        });
      });
    }
    this.kit = kit;
    this.procMeshes = this.meshes;
    this.meshes = meshes;
    this.group.visible = false;
    this.kitGroup = group;
    this.scene.add(group);
    this.setDetail(this.preset);
  }

  /** Re-reads the preset (range, density, shadows). Call after a preset change. */
  setDetail(preset = getQuality()) {
    this.preset = preset;
    const on = preset.treeRadius > 0;
    this.group.visible = on && !this.kit;
    if (this.kitGroup) this.kitGroup.visible = on;
    for (const [name, m] of Object.entries(this.meshes)) m.castShadow = !!preset.treeShadows && (name.endsWith('.full') || name.endsWith('.0'));
    this.dirty = true;
  }

  /** True where `x, z` may carry a trunk (ignoring the grove noise): outside clearings, ponds and the rim. */
  allowed(x, z) {
    const t = this.terrain;
    if (t.arena && Math.hypot(x, z) > t.arena.radius - T.edgeMargin) return false;
    for (const c of t.cities) {
      const r = c.radius + c.blend + T.clearingMargin;
      if ((x - c.x) ** 2 + (z - c.z) ** 2 < r * r) return false;
    }
    return !(this.exclude && this.exclude(x, z));
  }

  /** Grove strength 0..1 at a point: dense in blobs, zero on open meadow. */
  grove(x, z) {
    const G = T.groves;
    const n = this.nGrove(x * G.scale[0], z * G.scale[0]) * G.mix + this.nGrove(x * G.scale[1] + 50, z * G.scale[1]) * (1 - G.mix);
    return smoothstep(G.threshold - 0.5, G.threshold - 0.5 + G.soft, n);
  }

  /** The trees of one terrain chunk, generated once (deterministic from the seed). */
  chunkTrees(cx, cz) {
    const key = `${cx},${cz}`;
    let list = this.lists.get(key);
    if (list) return list;
    list = [];
    const t = this.terrain, seed = t.seed ^ T.seedSalt, cell = T.cell;
    const x0 = cx * CHUNK_SIZE, z0 = cz * CHUNK_SIZE, n = Math.ceil(CHUNK_SIZE / cell);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const gx = Math.floor(x0 / cell) + i, gz = Math.floor(z0 / cell) + j;
        const x = (gx + hash2(gx, gz, seed + 1)) * cell, z = (gz + hash2(gx, gz, seed + 2)) * cell;
        if (Math.floor(x / CHUNK_SIZE) !== cx || Math.floor(z / CHUNK_SIZE) !== cz) continue;
        const g = this.grove(x, z);
        if (g <= 0.02 || hash2(gx, gz, seed) > g * T.groves.peak) continue;
        if (!this.allowed(x, z)) continue;
        const h = t.heightAt(x, z);
        if (h > T.maxHeight) continue;
        const gradX = (t.heightAt(x + 2, z) - t.heightAt(x - 2, z)) / 4, gradZ = (t.heightAt(x, z + 2) - t.heightAt(x, z - 2)) / 4;
        if (Math.hypot(gradX, gradZ) > T.maxGradient) continue;
        const w = t.weights(x, z);
        const r = hash2(gx, gz, seed + 3);
        const conifer = T.coniferBias * (0.25 + 0.75 * Math.min(1, w.high * 1.6)) + (this.nKind(x * 0.01, z * 0.01) * 0.5 + 0.5 - 0.5) * 0.3;
        const kind = r < T.snagChance ? 2 : hash2(gx, gz, seed + 4) < conifer ? 1 : 0;
        const [s0, s1] = T.species[KINDS[kind]].scale;
        list.push({
          x, y: h - 0.15, z, kind,
          s: s0 + (s1 - s0) * hash2(gx, gz, seed + 5) * (0.6 + 0.4 * g),
          rot: hash2(gx, gz, seed + 6) * Math.PI * 2,
          lean: (hash2(gx, gz, seed + 7) - 0.5) * 0.08,
          tint: hash2(gx, gz, seed + 8), hue: hash2(gx, gz, seed + 9),
          rank: hash2(gx, gz, seed + 10),  // for density thinning: a tree is kept when rank < treeDensity
          pick: hash2(gx, gz, seed + 11),  // which kit model variant of its species this tree is
        });
      }
    }
    this.lists.set(key, list);
    return list;
  }

  /** Per-frame: refills the instance lists when the camera has moved or the preset changed. */
  update(pos, time = 0) {
    this.mat.userData.uTime.value = time;
    this.kit?.setTime(time);
    const p = this.preset;
    if (!p || p.treeRadius <= 0) return;
    if (!this.dirty && this.center && (pos.x - this.center.x) ** 2 + (pos.z - this.center.z) ** 2 < REBUILD_MOVE * REBUILD_MOVE) return;
    this.center = { x: pos.x, z: pos.z };
    this.dirty = false;
    this.rebuild();
  }

  rebuild() {
    const { x: px, z: pz } = this.center;
    const R = this.preset.treeRadius, R2 = R * R, lod2 = this.preset.treeLodDist ** 2, density = this.preset.treeDensity;
    const counts = {};
    for (const k of Object.keys(this.meshes)) counts[k] = 0;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pv = new THREE.Vector3(), sv = new THREE.Vector3();
    const c = new THREE.Color();
    const c0x = Math.floor((px - R) / CHUNK_SIZE), c1x = Math.floor((px + R) / CHUNK_SIZE);
    const c0z = Math.floor((pz - R) / CHUNK_SIZE), c1z = Math.floor((pz + R) / CHUNK_SIZE);
    for (let cz = c0z; cz <= c1z; cz++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        for (const tr of this.chunkTrees(cx, cz)) {
          if (tr.rank >= density) continue;
          const d2 = (tr.x - px) ** 2 + (tr.z - pz) ** 2;
          if (d2 > R2) continue;
          const kind = KINDS[tr.kind];
          const name = this.kit
            ? `${kind}.${pickWeighted(VEG.species[kind], tr.pick)}.${lodFor(d2, this.preset.treeLodDist * VEG.lodScale, 3, VEG.lodStep)}`
            : `${kind}.${d2 < lod2 ? 'full' : 'far'}`;
          const mesh = this.meshes[name], i = counts[name];
          if (i >= mesh.instanceMatrix.count) continue;
          counts[name] = i + 1;
          e.set(tr.lean, tr.rot, tr.lean * 0.7);
          q.setFromEuler(e);
          m.compose(pv.set(tr.x, tr.y, tr.z), q, sv.setScalar(tr.s));
          mesh.setMatrixAt(i, m);
          const b = 1 + (tr.tint - 0.5) * 2 * T.tint, hs = (tr.hue - 0.5) * 2 * T.hueShift;
          mesh.setColorAt(i, c.setRGB(b * (1 + hs), b, b * (1 - hs)));
        }
      }
    }
    for (const [name, mesh] of Object.entries(this.meshes)) {
      mesh.count = counts[name];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Instances currently drawn, per mesh (diagnostics and tests). */
  stats() {
    const out = { total: 0 };
    for (const [name, mesh] of Object.entries(this.meshes)) { out[name] = mesh.count; out.total += mesh.count; }
    return out;
  }

  dispose() {
    this.scene.remove(this.group);
    for (const mesh of Object.values(this.procMeshes ?? this.meshes)) { mesh.geometry.dispose(); mesh.dispose(); }
    if (this.kitGroup) { this.scene.remove(this.kitGroup); for (const mesh of Object.values(this.meshes)) mesh.dispose(); }
    this.mat.dispose();
  }
}
