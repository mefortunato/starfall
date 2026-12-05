// Render budget (V.2a). Pure helpers for level of detail, plus RenderBudget, the per-frame
// controller Game owns: it picks a model tier for every soldier from its distance to the camera
// (character-lod.js applies it), counts what the renderer drew last frame and exposes that as a
// small debug readout (window.starfall.renderStats()).
//
// Everything tunable comes from the active quality preset (charLodDist, charLodMin, ...).

import { Float32BufferAttribute, BufferAttribute, BufferGeometry } from 'three';
import { getQuality } from './quality.js';
import { MeshStandardMaterial, Mesh } from 'three';
import { bakeVertexColored } from './actor-lod.js';

/** Tuning that is the same on every preset. */
export const BUDGET_TUNING = Object.freeze({
  lodHysteresis: 0.08,  // fraction of a threshold a model must cross back before its tier changes again
  smallPartTris: 700,   // soldier meshes below this (eyebrows, lashes) are dropped from tiers 1 and 2
  impostorRes: 60,      // clustering grid of a batched far-away Vey (cells along its longest axis)
  beamFade: Object.freeze([10, 40]), // m: flux-well light columns fade out from 10 m to nothing at 0, full strength at 40 m
  reportWindow: 30,     // frames the rolling renderer stats average over
});

/**
 * Tier for a distance given ascending thresholds: 0 closer than thresholds[0], 1 up to thresholds[1], ...
 * `prev` (the tier the object had) adds hysteresis so models don't flicker on a boundary.
 */
export function lodTier(dist, thresholds, prev = -1, hysteresis = BUDGET_TUNING.lodHysteresis) {
  let tier = 0;
  while (tier < thresholds.length && dist >= thresholds[tier]) tier++;
  if (prev >= 0 && prev !== tier) {
    // Stay on the previous tier while within the hysteresis band of the boundary between them.
    const lo = Math.min(prev, tier), hi = Math.max(prev, tier);
    if (hi - lo === 1) {
      const edge = thresholds[lo];
      if (Math.abs(dist - edge) < edge * hysteresis) return prev;
    }
  }
  return tier;
}

/** Clamp a tier into what a preset allows: at best `min`, at worst `maxTier`. */
export function clampTier(tier, min, maxTier) { return Math.max(min, Math.min(maxTier, tier)); }

/**
 * Vertex-clustering decimation. Positions are snapped to a grid with `resolution` cells along the
 * geometry's longest axis; every cell becomes one vertex at the cell's centroid that keeps the
 * other attributes (uv, skin indices and weights, ...) of the member vertex nearest to it.
 * Triangles that collapse, and duplicates, are dropped. Works on skinned meshes because skin
 * data is copied from a real vertex instead of being averaged. Returns a new BufferGeometry.
 */
export function clusterDecimate(geo, resolution) {
  const pos = geo.attributes.position;
  const n = pos.count;
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const size = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z) || 1;
  const cell = size / Math.max(2, resolution);
  const inv = 1 / cell;
  const ids = new Int32Array(n);
  const map = new Map();
  const sums = [];   // x, y, z, count per cluster
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const cx = Math.floor((x - bb.min.x) * inv), cy = Math.floor((y - bb.min.y) * inv), cz = Math.floor((z - bb.min.z) * inv);
    const key = (cx * 4096 + cy) * 4096 + cz;
    let id = map.get(key);
    if (id === undefined) { id = sums.length / 4; map.set(key, id); sums.push(0, 0, 0, 0); }
    ids[i] = id;
    const k = id * 4;
    sums[k] += x; sums[k + 1] += y; sums[k + 2] += z; sums[k + 3]++;
  }
  const m = sums.length / 4;
  const out = new Float32Array(m * 3);
  for (let c = 0; c < m; c++) {
    const k = c * 4, w = 1 / sums[k + 3];
    out[c * 3] = sums[k] * w; out[c * 3 + 1] = sums[k + 1] * w; out[c * 3 + 2] = sums[k + 2] * w;
  }
  // Representative = member nearest to its centroid.
  const rep = new Int32Array(m).fill(-1);
  const best = new Float32Array(m).fill(Infinity);
  for (let i = 0; i < n; i++) {
    const c = ids[i];
    const dx = pos.getX(i) - out[c * 3], dy = pos.getY(i) - out[c * 3 + 1], dz = pos.getZ(i) - out[c * 3 + 2];
    const d = dx * dx + dy * dy + dz * dz;
    if (d < best[c]) { best[c] = d; rep[c] = i; }
  }

  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(out, 3));
  for (const [name, attr] of Object.entries(geo.attributes)) {
    if (name === 'position') continue;
    const size2 = attr.itemSize, Arr = attr.array.constructor;
    const a = new Arr(m * size2);
    for (let c = 0; c < m; c++) for (let j = 0; j < size2; j++) a[c * size2 + j] = attr.array[rep[c] * size2 + j];
    g.setAttribute(name, new BufferAttribute(a, size2, attr.normalized));
  }

  const idx = geo.index;
  const triCount = (idx ? idx.count : n) / 3;
  const seen = new Set();
  const tris = [];
  for (let t = 0; t < triCount; t++) {
    const a = ids[idx ? idx.getX(t * 3) : t * 3], b = ids[idx ? idx.getX(t * 3 + 1) : t * 3 + 1], c = ids[idx ? idx.getX(t * 3 + 2) : t * 3 + 2];
    if (a === b || b === c || a === c) continue;
    // Same triangle (any rotation) twice: keep the first.
    const lo = Math.min(a, b, c), hi = Math.max(a, b, c), mid = a + b + c - lo - hi;
    const key = (lo * 1048576 + mid) * 1048576 + hi;
    if (seen.has(key)) continue;
    seen.add(key);
    tris.push(a, b, c);
  }
  const index = m > 65535 ? new Uint32Array(tris) : new Uint16Array(tris);
  g.setIndex(new BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return g;
}

/** Rolling counter for per-frame renderer stats (calls, triangles). */
export class RollingStats {
  constructor(window = BUDGET_TUNING.reportWindow) { this.window = window; this.calls = []; this.tris = []; }
  push(calls, tris) {
    this.calls.push(calls); this.tris.push(tris);
    if (this.calls.length > this.window) { this.calls.shift(); this.tris.shift(); }
  }
  get avgCalls() { return this.calls.length ? this.calls.reduce((a, b) => a + b, 0) / this.calls.length : 0; }
  get avgTris() { return this.tris.length ? this.tris.reduce((a, b) => a + b, 0) / this.tris.length : 0; }
  get maxCalls() { return this.calls.length ? Math.max(...this.calls) : 0; }
  get maxTris() { return this.tris.length ? Math.max(...this.tris) : 0; }
}

let structureLodMat = null;
const STRUCTURE_LOD_MAT = () => (structureLodMat ||= new MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.1 }));

// ---------------------------------------------------------------- per-game controller

/**
 * Owned by Game (game.budget). update() runs once per frame just before the scene is rendered:
 * it records what the renderer drew in the previous frame (including shadow and post passes),
 * resets the counters, and applies per-object level of detail.
 */
export class RenderBudget {
  constructor(game) {
    this.game = game;
    this.rolling = new RollingStats();
    this.last = { calls: 0, triangles: 0, geometries: 0, textures: 0, programs: 0 };
    this.frame = 0;
    const info = game.renderer.info;
    info.autoReset = false; // the composer renders several times a frame; we reset once per frame
    info.reset();
  }

  /** The last completed frame: { calls, triangles, geometries, textures, programs, avgCalls, avgTriangles, quality }. */
  stats() {
    return {
      ...this.last,
      avgCalls: Math.round(this.rolling.avgCalls), avgTriangles: Math.round(this.rolling.avgTris),
      maxCalls: this.rolling.maxCalls, maxTriangles: this.rolling.maxTris,
      quality: getQuality().name,
    };
  }

  update(dt, cam) {
    const r = this.game.renderer, info = r.info;
    if (this.frame++ > 0) {
      this.last = {
        calls: info.render.calls, triangles: info.render.triangles,
        geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs?.length ?? 0,
      };
      this.rolling.push(this.last.calls, this.last.triangles);
      info.lastFrame = this.last; // read by the F3 overlay and the capture scripts
    }
    info.reset();

    const q = getQuality(), cp = cam.position, g = this.game;
    for (const b of g.bodies.values()) {
      const ch = b.character;
      if (!ch.group.visible) continue;
      ch.setLod(this.tierFor(ch, ch.group.position.distanceTo(cp), q));
    }
    const mine = g.myBody;
    if (mine?.group.visible) mine.setLod(this.tierFor(mine, mine.group.position.distanceTo(cp), q));
    this.updateStructures(cp, q);
    this.updateWells(cp);
    g.contact?.update(cam);
  }

  /** Far structures draw as one merged vertex-coloured mesh (baked once, on first need) instead of one mesh per material. */
  updateStructures(cp, q) {
    for (const s of this.game.structures.values()) {
      const v = s.view;
      const far = lodTier(v.group.position.distanceTo(cp), [q.structureLodDist], v.lodFar ? 1 : 0) === 1;
      if (far === !!v.lodFar) continue;
      v.lodFar = far;
      if (far && !v.lodMesh) {
        const geo = bakeVertexColored(v.model.group, { skip: (m) => m.material.transparent });
        v.lodMesh = new Mesh(geo, STRUCTURE_LOD_MAT());
        v.lodMesh.receiveShadow = true;
        v.inner.add(v.lodMesh);
      }
      if (v.lodMesh) v.lodMesh.visible = far;
      v.model.group.visible = !far;
    }
  }

  /** Flux-well light columns fade out as the camera gets close (they fill the screen otherwise). */
  updateWells(cp) {
    const [near, far] = BUDGET_TUNING.beamFade;
    for (const { v } of this.game.wells) {
      const beam = v.beam;
      if (!beam) continue;
      const d = v.group.position.distanceTo(cp);
      beam.userData.base ??= beam.material.opacity;
      beam.material.opacity = beam.userData.base * Math.min(1, Math.max(0, (d - near) / (far - near)));
      beam.visible = beam.material.opacity > 0.002;
    }
  }

  tierFor(ch, dist, q) {
    const t = lodTier(dist, q.charLodDist, ch.lodTier ?? -1);
    return clampTier(t, q.charLodMin, q.charLodDist.length);
  }
}
