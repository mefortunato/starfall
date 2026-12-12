// Near-field flora (V.2e-b): grass tufts, flowers, pebbles and boulders scattered around the camera so the ground has
// detail close up. Six instanced meshes (tufts, flower stems, flower heads, two boulder shapes, pebble clusters), no
// collision, nothing in shared/ reads them. Placement comes from the map seed (hash2 plus seeded noise): one jittered
// candidate per cell, thinned by grass patches, flower patches and biome; kept out of base pads, well and nest
// clearings, outposts, ponds and steep ground. Q.6: once the Quaternius nature kit has loaded (vegetation.js) the procedural
// meshes give way to its models (grass, clover, fern and plant variants, bushes, flower groups, boulders, pebbles): same
// cells, same chance, the model is a seeded pick. The preset sets how far flora is drawn (floraRadius), how much of it
// survives (floraDensity) and whether the commander's top-down view draws it at all (floraCommanderRadius).

import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import { CHUNK_SIZE } from '../../shared/constants.js';
import { hash2, mulberry32, smoothstep } from '../../shared/terrain.js';
import { FLORA as F } from './flora-data.js';
import { getQuality } from './quality.js';
import { VEGETATION as VEG } from './vegetation-data.js';
import { pickWeighted, isBush } from './vegetation-logic.js';
import { onNatureKit } from './vegetation.js';
import { vegMaterial, surfaceMaterial, tuftGeometry, flowerGeometries, rockGeometry, merge, place, col } from './props.js';

const KIND = Object.freeze({ tuft: 0, flower: 1, boulderA: 2, boulderB: 3, pebbles: 4 });
const MESHES = ['grass', 'stems', 'heads', 'boulderA', 'boulderB', 'pebbles'];

/** The flora geometries (shared by every Flora instance; built lazily, node-safe). */
export function buildFloraGeometries() {
  const C = F.colors, G = F.grass;
  const grass = tuftGeometry({ blades: G.blades, radius: G.radius, width: G.width, seed: 3, root: C.root, mid: C.mid, tip: C.tip });
  const { stems, heads } = flowerGeometries(5, 3);
  const boulder = (seed, r) => rockGeometry(r, seed, { detail: 1, squash: 0.7, moss: 0.45 });
  const pebbles = merge([
    place(rockGeometry(0.2, 41, { detail: 0, squash: 0.6, moss: 0.1 }), { x: 0, z: 0 }),
    place(rockGeometry(0.13, 42, { detail: 0, squash: 0.6, moss: 0.1 }), { x: 0.34, z: 0.1 }),
    place(rockGeometry(0.1, 43, { detail: 0, squash: 0.6, moss: 0.1 }), { x: -0.22, z: 0.3 }),
    place(rockGeometry(0.08, 44, { detail: 0, squash: 0.6, moss: 0.1 }), { x: 0.1, z: -0.3 }),
  ]);
  return { grass, stems, heads, boulderA: boulder(61, F.rocks.boulderRadius), boulderB: boulder(73, F.rocks.boulderRadius * 0.75), pebbles };
}

export class Flora {
  /** terrain: the shared Terrain (its flats are the clearings). `exclude(x, z)` (set by World) keeps flora out of water. */
  constructor(scene, terrain) {
    this.scene = scene;
    this.terrain = terrain;
    this.exclude = null;
    const rnd = mulberry32(terrain.seed ^ F.seedSalt);
    this.nPatch = createNoise2D(rnd);
    this.nFlower = createNoise2D(rnd);
    this.lists = new Map();   // chunk key -> items
    this.center = null;
    this.preset = null;
    this.topDown = false;
    this.dirty = true;
    this.cityCache = new Map();

    const geos = buildFloraGeometries();
    this.veg = vegMaterial(F.sway);
    this.rockMat = surfaceMaterial({ roughness: 1 });
    this.meshes = {};
    this.group = new THREE.Group();
    this.group.name = 'flora';
    for (const name of MESHES) {
      const rock = name.startsWith('boulder') || name === 'pebbles';
      const m = new THREE.InstancedMesh(geos[name], rock ? this.rockMat : this.veg, F.capacity);
      m.count = 0;
      m.frustumCulled = false;   // instances are spread over the whole radius
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, new THREE.Color(1, 1, 1));
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      m.name = `flora-${name}`;
      this.meshes[name] = m;
      this.group.add(m);
    }
    scene.add(this.group);
    this.kit = null;
    this.setDetail();
    onNatureKit((kit) => this.setKit(kit));
  }

  /** Swaps the procedural flora for the kit's models (no-op if a model is missing). */
  setKit(kit) {
    const lists = { cover: VEG.cover, bush: VEG.bushes, flower: VEG.flowers, boulder: VEG.boulders, pebble: VEG.pebbles };
    const wind = { cover: 'cover', bush: 'cover', flower: 'cover', boulder: null, pebble: null };
    if (this.kit || !Object.values(lists).flat().every((e) => kit.has(e.name))) return;
    const meshes = {};
    const group = new THREE.Group();
    group.name = 'flora-kit';
    for (const [kind, list] of Object.entries(lists)) {
      list.forEach((entry, i) => {
        const lod = kit.variant(entry.name, entry.scale, wind[kind]).lods[0];
        const m = new THREE.InstancedMesh(lod.geometry, lod.materials, VEG.capacity.flora);
        m.count = 0;
        m.frustumCulled = false;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.setColorAt(0, new THREE.Color(1, 1, 1));
        m.instanceColor.setUsage(THREE.DynamicDrawUsage);
        m.name = `flora-${kind}-${i}`;
        meshes[`${kind}.${i}`] = m;
        group.add(m);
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
    for (const [name, m] of Object.entries(this.meshes)) m.castShadow = !!preset.shadows && name.startsWith('boulder');
    this.dirty = true;
  }

  /** True when flora may stand at a point (ignoring patch noise): not in a clearing, in water or past the rim. */
  allowed(x, z) {
    const t = this.terrain;
    if (t.arena && Math.hypot(x, z) > t.arena.radius - F.rimMargin) return false;
    for (const c of t.cities) {
      const r = c.radius + this.clearMargin(c.id);
      if ((x - c.x) ** 2 + (z - c.z) ** 2 < r * r) return false;
    }
    return !(this.exclude && this.exclude(x, z));
  }

  clearMargin(id = '') {
    const k = id.startsWith('base') ? 'base' : id.startsWith('well') ? 'well' : id.startsWith('nest') ? 'nest' : id.startsWith('outpost') ? 'outpost' : 'default';
    return F.clear[k];
  }

  /** Grass tuft chance (0..1) at a point from the patch noise and the biome (steppe is sparser). */
  grassChance(x, z, wastes) {
    const [s0, s1] = F.patch.scale;
    const n = this.nPatch(x * s0, z * s0) * F.patch.mix + this.nPatch(x * s1 + 40, z * s1) * (1 - F.patch.mix);
    const G = F.grass;
    return Math.min(1, Math.max(0, G.base + G.patchGain * n)) * (1 - G.drySteppe * wastes);
  }

  /** Items of one terrain chunk, generated once (deterministic from the seed). */
  chunkItems(cx, cz) {
    const key = `${cx},${cz}`;
    let list = this.lists.get(key);
    if (list) return list;
    list = [];
    const t = this.terrain, seed = (t.seed ^ F.seedSalt) | 0, cell = F.cell;
    const x0 = cx * CHUNK_SIZE, z0 = cz * CHUNK_SIZE, n = Math.ceil(CHUNK_SIZE / cell);
    // Flats near this chunk that matter for the pad fringe.
    const bases = t.cities.filter((c) => c.id.startsWith('base') && Math.hypot(c.x - (x0 + CHUNK_SIZE / 2), c.z - (z0 + CHUNK_SIZE / 2)) < c.radius + CHUNK_SIZE + 20);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const gx = Math.floor(x0 / cell) + i, gz = Math.floor(z0 / cell) + j;
        const x = (gx + hash2(gx, gz, seed + 1)) * cell, z = (gz + hash2(gx, gz, seed + 2)) * cell;
        if (Math.floor(x / CHUNK_SIZE) !== cx || Math.floor(z / CHUNK_SIZE) !== cz) continue;
        if (!this.allowed(x, z)) continue;
        const h = t.heightAt(x, z);
        const gradX = (t.heightAt(x + 1.5, z) - t.heightAt(x - 1.5, z)) / 3, gradZ = (t.heightAt(x, z + 1.5) - t.heightAt(x, z - 1.5)) / 3;
        if (Math.hypot(gradX, gradZ) > F.maxGradient) continue;
        const w = t.weights(x, z);
        const u = hash2(gx, gz, seed + 3);
        let boost = 1;
        for (const b of bases) {
          const d = Math.hypot(x - b.x, z - b.z) - b.radius;
          if (d > F.padEdge.inner && d < F.padEdge.outer) boost = Math.max(boost, F.padEdge.boost * (1 - smoothstep(F.padEdge.inner, F.padEdge.outer, d) * 0.6));
        }
        const base = {
          x, y: h - 0.03, z,
          rot: hash2(gx, gz, seed + 4) * Math.PI * 2,
          tint: hash2(gx, gz, seed + 5),
          rank: hash2(gx, gz, seed + 6),
          dry: w.wastes,
          pick: hash2(gx, gz, seed + 15),     // which kit model of its kind (seeded)
          bush: hash2(gx, gz, seed + 16),     // below VEGETATION.bushShare a tuft cell grows a bush
        };
        const rockP = F.rocks.chance + w.high * F.rocks.highGain;
        if (u < rockP) {
          const big = hash2(gx, gz, seed + 7) < F.rocks.boulderShare;
          const [a, b] = F.rocks.scale;
          list.push({ ...base, kind: big ? (hash2(gx, gz, seed + 8) < 0.5 ? KIND.boulderA : KIND.boulderB) : KIND.pebbles, s: a + (b - a) * hash2(gx, gz, seed + 9), y: h - (big ? 0.12 : 0.02) });
          continue;
        }
        if (u < rockP + F.pebbles.chance) {
          const [a, b] = F.pebbles.scale;
          list.push({ ...base, kind: KIND.pebbles, s: a + (b - a) * hash2(gx, gz, seed + 9) });
          continue;
        }
        const fp = this.nFlower(x * F.flowers.patchScale + 11, z * F.flowers.patchScale - 7) * 0.5 + 0.5;
        if (fp > F.flowers.patchThreshold && hash2(gx, gz, seed + 10) < F.flowers.chance * (0.5 + (fp - F.flowers.patchThreshold) * 4) && w.wastes < 0.6) {
          // One colour per flower patch cell block, so a patch reads as a patch.
          const ci = Math.floor(hash2(Math.floor(x / 11), Math.floor(z / 11), seed + 11) * F.flowers.colors.length);
          list.push({ ...base, kind: KIND.flower, s: 0.85 + hash2(gx, gz, seed + 12) * 0.5, color: ci });
          continue;
        }
        const p = this.grassChance(x, z, w.wastes) * boost;
        if (hash2(gx, gz, seed + 13) < p) {
          const [a, b] = F.grass.height;
          list.push({ ...base, kind: KIND.tuft, s: a + (b - a) * hash2(gx, gz, seed + 14) * (0.6 + 0.4 * p) });
        }
      }
    }
    this.lists.set(key, list);
    return list;
  }

  /**
   * Per frame: pos is the focus (camera, or the commander's ground target). topDown draws the commander radius.
   * `time` drives the sway. Refills the instance lists when the focus moved or the preset changed.
   */
  update(pos, time = 0, topDown = false) {
    this.veg.userData.uTime.value = time;
    this.kit?.setTime(time);
    if (topDown !== this.topDown) { this.topDown = topDown; this.dirty = true; }
    const R = this.radius();
    this.group.visible = R > 0 && !this.kit;
    if (this.kitGroup) this.kitGroup.visible = R > 0;
    if (R <= 0) return;
    if (!this.dirty && this.center && (pos.x - this.center.x) ** 2 + (pos.z - this.center.z) ** 2 < F.rebuildMove * F.rebuildMove) return;
    this.center = { x: pos.x, z: pos.z };
    this.dirty = false;
    this.rebuild();
  }

  radius() { return this.topDown ? this.preset.floraCommanderRadius : this.preset.floraRadius; }

  rebuild() {
    const { x: px, z: pz } = this.center;
    const R = this.radius(), R2 = R * R, density = this.preset.floraDensity, fade0 = R * F.fadeStart;
    const counts = {};
    for (const k of Object.keys(this.meshes)) counts[k] = 0;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pv = new THREE.Vector3(), sv = new THREE.Vector3();
    const c = new THREE.Color(), flower = F.flowers.colors.map(col), dry = F.grass.dryTint;
    const c0x = Math.floor((px - R) / CHUNK_SIZE), c1x = Math.floor((px + R) / CHUNK_SIZE);
    const c0z = Math.floor((pz - R) / CHUNK_SIZE), c1z = Math.floor((pz + R) / CHUNK_SIZE);
    const put = (name, it, scale, color) => {
      const mesh = this.meshes[name], i = counts[name];
      if (i >= mesh.instanceMatrix.count) return;
      counts[name] = i + 1;
      e.set(0, it.rot, 0);
      q.setFromEuler(e);
      m.compose(pv.set(it.x, it.y, it.z), q, sv.set(scale, scale, scale));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, color);
    };
    for (let cz = c0z; cz <= c1z; cz++) {
      for (let cx = c0x; cx <= c1x; cx++) {
        for (const it of this.chunkItems(cx, cz)) {
          if (it.rank >= density) continue;
          const d2 = (it.x - px) ** 2 + (it.z - pz) ** 2;
          if (d2 > R2) continue;
          const d = Math.sqrt(d2);
          const fade = d < fade0 ? 1 : 1 - smoothstep(fade0, R, d);
          const s = it.s * fade;
          const b = 1 + (it.tint - 0.5) * 2 * F.tint;
          if (this.kit) {
            this.putKit(put, it, fade, b, c, flower, dry);
          } else if (it.kind === KIND.tuft) {
            c.setRGB(b * (1 + (dry[0] - 1) * it.dry), b * (1 + (dry[1] - 1) * it.dry), b * (1 + (dry[2] - 1) * it.dry));
            put('grass', it, s, c);
          } else if (it.kind === KIND.flower) {
            put('stems', it, s, c.setRGB(b, b, b));
            put('heads', it, s, c.copy(flower[it.color]).multiplyScalar(0.9 + it.tint * 0.2));
            put('grass', it, s * 0.7, c.setRGB(b, b, b));
          } else {
            const name = it.kind === KIND.boulderA ? 'boulderA' : it.kind === KIND.boulderB ? 'boulderB' : 'pebbles';
            put(name, it, it.s * (fade > 0.5 ? 1 : fade * 2), c.setRGB(b, b, b));
          }
        }
      }
    }
    for (const [name, mesh] of Object.entries(this.meshes)) {
      mesh.count = counts[name];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    // Drop chunk lists far from the focus.
    if (this.lists.size > F.cacheChunks) {
      for (const key of [...this.lists.keys()]) {
        const [kx, kz] = key.split(',').map(Number);
        if (Math.hypot((kx + 0.5) * CHUNK_SIZE - px, (kz + 0.5) * CHUNK_SIZE - pz) > R + CHUNK_SIZE * 3) this.lists.delete(key);
      }
    }
  }

  /** Kit mode: one flora item as kit instances (cover or bush, flower group over a tuft, boulder, pebbles). */
  putKit(put, it, fade, b, c, flower, dry) {
    if (it.kind === KIND.tuft) {
      c.setRGB(b * (1 + (dry[0] - 1) * it.dry), b * (1 + (dry[1] - 1) * it.dry), b * (1 + (dry[2] - 1) * it.dry));
      if (isBush(it.bush, VEG.bushShare)) put(`bush.${pickWeighted(VEG.bushes, it.pick)}`, it, (0.85 + it.pick * 0.5) * fade, c);
      else put(`cover.${pickWeighted(VEG.cover, it.pick)}`, it, it.s * fade, c);
    } else if (it.kind === KIND.flower) {
      put(`flower.${it.color % VEG.flowers.length}`, it, it.s * fade, c.setRGB(b, b, b).lerp(flower[it.color], 0.22));
      put('cover.0', it, it.s * 0.7 * fade, c.setRGB(b, b, b));
    } else {
      const s = it.s * (fade > 0.5 ? 1 : fade * 2);
      if (it.kind === KIND.pebbles) put(`pebble.${pickWeighted(VEG.pebbles, it.pick)}`, it, s, c.setRGB(b, b, b));
      else put(`boulder.${pickWeighted(VEG.boulders, it.pick)}`, it, s, c.setRGB(b, b, b));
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
    this.veg.dispose();
    this.rockMat.dispose();
  }
}
