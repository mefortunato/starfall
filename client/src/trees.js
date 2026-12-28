// Trees: scanned broadleaves, conifers and dead snags, visual only (no collision; nothing in shared/ reads them). Where they
// stand is forest-plan.js. With the forest kit loaded (forest-kit.js) trees near the eye are real branches in two levels of
// detail, listed again every few metres, and every tree of the map beyond them is one card in a single draw call. The preset
// sets how far trees are drawn (treeRadius), where the levels change (treeLodDist), how many survive thinning (treeDensity)
// and whether they cast shadows (treeShadows). Without the kit (Node, a failed load, ?procveg) three simple built-in shapes are drawn.

import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { uniform, positionLocal, positionGeometry, positionWorld, sin, cos, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CHUNK_SIZE } from '../../shared/constants.js';
import { hash2 } from '../../shared/terrain.js';
import { TREES as T } from './trees-data.js';
import { getQuality } from './quality.js';
import { pickWeighted } from './vegetation-logic.js';
import { FOREST as F } from './forest-data.js';
import { ForestPlan, KINDS } from './forest-plan.js';
import { ForestKit, onForestKit } from './forest-kit.js';

const CAPACITY = 2600;     // instances per built-in mesh
const REBUILD_MOVE = 14;   // m the camera moves before the built-in lists are refilled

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
  /** terrain: the shared Terrain. Set `exclude(x, z)` before the first update: no trunk stands where it returns true. */
  constructor(scene, terrain) {
    this.scene = scene;
    this.plan = new ForestPlan(terrain);
    this.preset = null;
    this.kit = null;
    this.builtIn = null;
    this.near = null;            // kit: { mats, meshes: Map(name.level -> mesh) }
    this.far = null;             // kit: the one mesh of far trees
    this.center = null;          // where the lists were last filled
    this.dirty = true;
    this.group = new THREE.Group();
    this.group.name = 'trees';
    scene.add(this.group);
    this.setDetail();
    onForestKit((kit) => { if (!this.gone) this.setKit(kit); });
  }

  get exclude() { return this.plan.exclude; }
  set exclude(fn) { this.plan.exclude = fn; }
  chunkTrees(cx, cz) { return this.plan.chunkTrees(cx, cz); }

  /** Re-reads the preset (range, density, shadows). Call after a preset change. */
  setDetail(preset = getQuality()) {
    this.preset = preset;
    this.group.visible = preset.treeRadius > 0;
    this.dirty = true;
    if (this.kit) this.applyDetail();
    else if (this.builtIn) for (const [name, m] of Object.entries(this.builtIn.meshes)) m.castShadow = !!preset.treeShadows && name.endsWith('.full');
  }

  // ---------------------------------------------------------------- forest kit

  setKit(kit) {
    if (this.kit) return;
    this.kit = kit;
    if (this.builtIn) this.dropBuiltIn();
    this.view = ForestKit.view();
    this.uSwitch = Array.from({ length: 6 }, () => uniform(0));   // from, LOD0 | LOD1, LOD1 | card, out of sight, bush LOD0 | LOD1, bushes end
    this.applyDetail();
  }

  applyDetail() {
    const p = this.preset, u = this.uSwitch, near = p.treeLodDist;
    u[1].value = near; u[2].value = p.treeCardDist; u[3].value = p.treeRadius; u[4].value = Math.min(near, F.bushes.near); u[5].value = p.bushRadius;
    const key = `${p.terrainShader}`;
    if (this.near?.key !== key) {
      this.dropNear();
      const detail = p.terrainShader === 'full', m = (i, j, more) => this.kit.nearMaterial(this.view, u[i], u[j], { detail, ...more });
      const mats = [m(0, 1), m(1, 2), m(1, 3), m(0, 4, { bush: true }), m(4, 5, { bush: true, detail: false })];   // LOD0, LOD1, dead wood, bush LOD0, bush LOD1
      this.near = { key, mats, meshes: new Map() };
    }
    for (const [k, m] of this.near.meshes) m.castShadow = !!p.treeShadows && !k.endsWith('.4');
    const lite = p.terrainShader === 'lite';
    if (this.far && lite !== this.farLite) { this.group.remove(this.far); this.far.geometry.dispose(); this.far.material.dispose(); this.far = null; }   // grown again below
    this.farLite = lite;
    if (this.far) this.sizeFar();
    this.dirty = true;
  }

  /** Every tree of the map, with its plant and colour (generated once). */
  grow() {
    if (this.all) return this.all;
    const [a, b] = this.plan.span(), all = [];
    for (let cz = a; cz <= b; cz++) for (let cx = a; cx <= b; cx++) for (const t of this.plan.chunkTrees(cx, cz)) all.push(this.dress(t));
    return (this.all = all.sort((x, y) => x.rank - y.rank));
  }

  /** The drawing side of a planned tree: plant name, its row in the far sheet, colour, depth in the ground. */
  dress(t) {
    if (t.plant) return t;
    t.plant = F.mix[KINDS[t.kind]][pickWeighted(F.mix[KINDS[t.kind]], t.pick)].name;
    t.sheet = F.sheet.indexOf(t.plant);
    t.y -= (F.sink[t.plant] ?? F.sink.default) * t.s;
    const b = 1 + (t.tint - 0.5) * 2 * T.tint, h = (t.hue - 0.5) * 2 * T.hueShift, dead = t.kind === 2;
    [t.r, t.g, t.b] = dead ? F.look.snag.map((v) => v * b * 1.4) : [b * (1 + h), b, b * (1 - h)];
    return t;
  }

  growFar() {
    const trees = this.grow().filter((t) => t.kind !== 2);
    if (!trees.length) return;
    this.farRanks = trees.map((t) => t.rank);
    this.far = this.kit.farMesh(trees, this.view, this.uSwitch[2], this.uSwitch[3], this.farLite);
    this.far.receiveShadow = true;
    this.group.add(this.far);
    this.sizeFar();
  }

  sizeFar() {
    const d = this.preset.treeDensity, n = this.farRanks.findIndex((r) => r >= d);
    this.far.geometry.instanceCount = n < 0 ? this.farRanks.length : n;
    this.far.castShadow = !!this.preset.treeShadows;
  }

  nearMesh(plant, level) {
    const key = `${plant}.${level}`, N = this.near;
    let m = N.meshes.get(key);
    if (!m) {
      m = this.kit.mesh(plant, [0, 1, 1, 0, 1][level], N.mats[level], level === 4 ? F.near.bushes : F.near.capacity, level === 2);
      m.name = `tree-${key}`;
      m.castShadow = !!this.preset.treeShadows && level !== 4;   // far shrubs are too small to throw one
      m.receiveShadow = true;
      N.meshes.set(key, m);
      this.group.add(m);
    }
    return m;
  }

  /** Refills the near lists around the eye: each tree joins every level whose range (plus some slack) it is in. */
  fillNear(eye) {
    const p = this.preset, near = p.treeLodDist, slack = F.near.slack, l1 = p.treeCardDist;
    const out0 = near + slack, in1 = near - slack, out1 = l1 + slack;
    for (const m of this.near.meshes.values()) ForestKit.clear(m);
    const add = (t, level) => ForestKit.put(this.nearMesh(t.plant, level), t, t.r, t.g, t.b, t.crowd);
    const R = Math.max(out1, Math.min(p.treeRadius, 260)), at = (v) => Math.floor(v / CHUNK_SIZE);
    for (let cz = at(eye.z - R); cz <= at(eye.z + R); cz++) for (let cx = at(eye.x - R); cx <= at(eye.x + R); cx++) for (const t of this.plan.chunkTrees(cx, cz)) {
      if (t.rank >= p.treeDensity) continue;
      const d = Math.hypot(t.x - eye.x, t.z - eye.z, t.y - eye.y);
      this.dress(t);
      if (t.kind === 2) { if (d < R) add(t, 2); continue; }     // dead wood has no far card: its bare branches are light
      if (d < out0) add(t, 0);
      if (d > in1 && d < out1) add(t, 1);
    }
    const B = p.bushRadius, b0 = this.uSwitch[4].value + slack, b1 = this.uSwitch[4].value - slack;
    for (let cz = at(eye.z - B); cz <= at(eye.z + B); cz++) for (let cx = at(eye.x - B); cx <= at(eye.x + B); cx++) for (const t of this.plan.chunkBushes(cx, cz)) {
      const d = Math.hypot(t.x - eye.x, t.z - eye.z, t.y - eye.y);
      if (d > B + slack || t.rank >= p.treeDensity) continue;
      if (!t.plant) { t.plant = F.bushes.list[pickWeighted(F.bushes.list, t.pick)].name; const b = 1 + (t.tint - 0.5) * 2 * T.tint, h = (t.hue - 0.5) * 2 * T.hueShift; [t.r, t.g, t.b] = F.bushes.tint.map((v, i) => v * b * (1 + h * (1 - i))); t.crowd = 0; }
      if (d < b0) add(t, 3);
      if (d > b1) add(t, 4);
    }
    for (const m of this.near.meshes.values()) ForestKit.flush(m);
  }

  // ---------------------------------------------------------------- built-in shapes

  makeBuiltIn() {
    const geos = buildTreeGeometries(), mat = windMaterial(), meshes = {};
    for (const kind of KINDS) for (const lod of ['full', 'far']) {
      const m = new THREE.InstancedMesh(geos[kind][lod], mat, CAPACITY);
      m.count = 0;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.setColorAt(0, new THREE.Color(1, 1, 1));
      m.instanceColor.setUsage(THREE.DynamicDrawUsage);
      m.castShadow = !!this.preset.treeShadows && lod === 'full';
      meshes[`${kind}.${lod}`] = m;
      this.group.add(m);
    }
    this.builtIn = { mat, meshes };
  }

  fillBuiltIn(px, pz) {
    const R = Math.min(this.preset.treeRadius, 420), lod2 = this.preset.treeCardDist ** 2, { meshes } = this.builtIn;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pv = new THREE.Vector3(), sv = new THREE.Vector3(), c = new THREE.Color();
    for (const mesh of Object.values(meshes)) mesh.count = 0;
    const at = (v) => Math.floor(v / CHUNK_SIZE);
    for (let cz = at(pz - R); cz <= at(pz + R); cz++) for (let cx = at(px - R); cx <= at(px + R); cx++) for (const t of this.plan.chunkTrees(cx, cz)) {
      const d2 = (t.x - px) ** 2 + (t.z - pz) ** 2, mesh = meshes[`${KINDS[t.kind]}.${d2 < lod2 ? 'full' : 'far'}`];
      if (t.rank >= this.preset.treeDensity || d2 > R * R || mesh.count >= CAPACITY) continue;
      q.setFromEuler(e.set(t.lean, t.rot, t.lean2));
      mesh.setMatrixAt(mesh.count, m.compose(pv.set(t.x, t.y, t.z), q, sv.setScalar(t.s * T.builtInScale)));
      const b = 1 + (t.tint - 0.5) * 2 * T.tint, h = (t.hue - 0.5) * 2 * T.hueShift;
      mesh.setColorAt(mesh.count++, c.setRGB(b * (1 + h), b, b * (1 - h)));
    }
    for (const mesh of Object.values(meshes)) mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
  }

  dropBuiltIn() {
    for (const m of Object.values(this.builtIn.meshes)) { this.group.remove(m); m.geometry.dispose(); m.dispose(); }
    this.builtIn.mat.dispose();
    this.builtIn = null;
  }

  // ---------------------------------------------------------------- frame

  /** Per frame: `pos` is the view's focus, `eye` the camera (the same for a soldier). */
  update(pos, time = 0, eye = pos) {
    const p = this.preset;
    if (!p || p.treeRadius <= 0) return;
    this.kit?.setView(time, eye);
    if (this.kit) {
      if (!this.far) this.growFar();
      ForestKit.stepView(this.view, time);
      const c = this.center;
      if (!this.dirty && c && Math.hypot(eye.x - c.x, eye.y - c.y, eye.z - c.z) < F.near.step) return;
      this.center = { x: eye.x, y: eye.y, z: eye.z };
      this.dirty = false;
      ForestKit.moveView(this.view, eye, time);
      this.fillNear(eye);
      return;
    }
    if (!this.builtIn) this.makeBuiltIn();
    this.builtIn.mat.userData.uTime.value = time;
    if (!this.dirty && this.center && (pos.x - this.center.x) ** 2 + (pos.z - this.center.z) ** 2 < REBUILD_MOVE * REBUILD_MOVE) return;
    this.center = { x: pos.x, y: 0, z: pos.z };
    this.dirty = false;
    this.fillBuiltIn(pos.x, pos.z);
  }

  /** Instances currently drawn, per mesh (diagnostics and tests). */
  stats() {
    const out = { total: 0 }, add = (k, n) => { out[k] = n; out.total += n; };
    if (this.builtIn) for (const [k, m] of Object.entries(this.builtIn.meshes)) add(k, m.count);
    if (this.near) for (const [k, m] of this.near.meshes) add(k, m.geometry.instanceCount);
    if (this.far) add('far', this.far.geometry.instanceCount);
    return out;
  }

  dropNear() {
    if (!this.near) return;
    for (const m of this.near.meshes.values()) { this.group.remove(m); m.geometry.dispose(); }
    for (const m of this.near.mats) m.dispose();
    this.near = null;
  }

  dispose() {
    this.gone = true;
    this.scene.remove(this.group);
    if (this.builtIn) this.dropBuiltIn();
    this.dropNear();
    if (this.far) { this.far.geometry.dispose(); this.far.material.dispose(); }
  }
}
