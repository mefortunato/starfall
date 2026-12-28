// Where the trees of a map stand: pure and deterministic from the seed, so every client grows the same wood. Two rules: open
// groves on ground people walk (trees-data.js) and, on lane maps, closed woodland with glades on the highland between the
// lanes, which nobody can enter. Visual only: nothing in shared/ reads it.
import { createNoise2D } from 'simplex-noise';
import { CHUNK_SIZE } from '../../shared/constants.js';
import { hash2, mulberry32, smoothstep } from '../../shared/terrain.js';
import { TREES as T } from './trees-data.js';
import { FOREST as F } from './forest-data.js';
import { valueNoise } from './vegetation-logic.js';

export const KINDS = Object.freeze(['broadleaf', 'conifer', 'snag']);

export class ForestPlan {
  constructor(terrain) {
    this.terrain = terrain;
    this.exclude = null;         // (x, z) => true where no trunk may stand (ponds, a cleared ring)
    const rnd = mulberry32(terrain.seed ^ T.seedSalt);
    this.nGrove = createNoise2D(rnd);
    this.nKind = createNoise2D(rnd);
    this.lists = new Map();      // chunk key -> trees
  }

  /** True where `x, z` may carry a trunk (ignoring the noise): outside clearings, ponds and the far edge. */
  allowed(x, z) {
    const t = this.terrain;
    if (t.arena && Math.hypot(x, z) > t.arena.radius + (t.lanes ? T.edgeBeyond : -T.edgeMargin)) return false;
    for (const c of t.cities) {
      const r = c.radius + c.blend + T.clearingMargin;
      if ((x - c.x) ** 2 + (z - c.z) ** 2 < r * r) return false;
    }
    return !(this.exclude && this.exclude(x, z));
  }

  /** Grove strength 0..1 on walkable ground: dense in blobs, zero on open meadow. */
  grove(x, z) {
    const G = T.groves;
    const n = this.nGrove(x * G.scale[0], z * G.scale[0]) * G.mix + this.nGrove(x * G.scale[1] + 50, z * G.scale[1]) * (1 - G.mix);
    return smoothstep(G.threshold - 0.5, G.threshold - 0.5 + G.soft, n);
  }

  /** Woodland strength 0..1 on the highland: closed canopy with glades. */
  wood(x, z) {
    const [f, at, soft] = F.highland.clearing;
    const n = this.nGrove(x * f + 90, z * f) * 0.7 + this.nGrove(x * f * 3.1, z * f * 3.1 + 40) * 0.3;
    return smoothstep(at, at + soft, n);
  }

  /** The trees of one terrain chunk, generated once. */
  chunkTrees(cx, cz) {
    const key = `${cx},${cz}`;
    let list = this.lists.get(key);
    if (list) return list;
    list = [];
    const t = this.terrain, H = F.highland, seed = t.seed ^ T.seedSalt, cell = T.cell;
    const x0 = cx * CHUNK_SIZE, z0 = cz * CHUNK_SIZE, n = Math.ceil(CHUNK_SIZE / cell) + 1;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const gx = Math.floor(x0 / cell) + i, gz = Math.floor(z0 / cell) + j;
        const x = (gx + hash2(gx, gz, seed + 1)) * cell, z = (gz + hash2(gx, gz, seed + 2)) * cell;
        if (Math.floor(x / CHUNK_SIZE) !== cx || Math.floor(z / CHUNK_SIZE) !== cz) continue;
        const depth = t.wallDepth(x, z), high = depth > 0;
        if (high && depth < H.from) continue;                     // the cliff itself
        if (!high && depth > -T.laneEdge) continue;               // its foot
        const g = high ? this.wood(x, z) : this.grove(x, z);
        if (g <= 0.02 || hash2(gx, gz, seed) > g * (high ? H.density : T.groves.peak)) continue;
        if (!this.allowed(x, z)) continue;
        const h = t.heightAt(x, z);
        if (high ? hash2(gx, gz, seed + 12) < smoothstep(H.treeline[0], H.treeline[1], h) : h > T.maxHeight) continue;
        const gradX = (t.heightAt(x + 2, z) - t.heightAt(x - 2, z)) / 4, gradZ = (t.heightAt(x, z + 2) - t.heightAt(x, z - 2)) / 4;
        const steep = Math.hypot(gradX, gradZ);
        if (steep > (high ? H.maxGradient : T.maxGradient)) continue;
        const w = t.weights(x, z);
        const stand = this.nKind(x * 0.012, z * 0.012);           // stands of one kind of tree
        const conifer = high
          ? smoothstep(-0.25, 0.35, stand) * 0.75 + smoothstep(F.coniferHeight[0], F.coniferHeight[1], h) * 0.6 - 0.12
          : T.coniferBias * (0.25 + 0.75 * Math.min(1, w.high * 1.6)) + stand * 0.15;
        const kind = hash2(gx, gz, seed + 3) < T.snagChance * (high ? 0.4 : 1) ? 2 : hash2(gx, gz, seed + 4) < conifer ? 1 : 0;
        const [s0, s1] = high ? H.scale : T.species[KINDS[kind]].scale;
        list.push({
          x, y: h - 0.05 - steep * 0.25, z, kind,
          s: s0 + (s1 - s0) * hash2(gx, gz, seed + 5) * (0.6 + 0.4 * g),
          rot: hash2(gx, gz, seed + 6) * Math.PI * 2,
          lean: (hash2(gx, gz, seed + 7) - 0.5) * 0.09, lean2: (hash2(gx, gz, seed + 13) - 0.5) * 0.09,
          tint: hash2(gx, gz, seed + 8), hue: hash2(gx, gz, seed + 9),
          rank: hash2(gx, gz, seed + 10),  // for density thinning: a tree is kept when rank < treeDensity
          pick: hash2(gx, gz, seed + 11),  // which plant of its kind this tree is
          crowd: high ? g : g * 0.35,      // how closed the canopy around it is
        });
      }
    }
    this.lists.set(key, list);
    return list;
  }

  /** Shrubs of one chunk: most at the edges of woods, a few in the open. */
  chunkBushes(cx, cz) {
    const key = `b${cx},${cz}`;
    let list = this.lists.get(key);
    if (list) return list;
    list = [];
    const t = this.terrain, B = F.bushes, seed = t.seed ^ T.seedSalt ^ B.seed, x0 = cx * CHUNK_SIZE, z0 = cz * CHUNK_SIZE, n = Math.ceil(CHUNK_SIZE / B.cell) + 1;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const gx = Math.floor(x0 / B.cell) + i, gz = Math.floor(z0 / B.cell) + j;
      const x = (gx + hash2(gx, gz, seed + 1)) * B.cell, z = (gz + hash2(gx, gz, seed + 2)) * B.cell;
      if (Math.floor(x / CHUNK_SIZE) !== cx || Math.floor(z / CHUNK_SIZE) !== cz) continue;
      const depth = t.wallDepth(x, z), high = depth > 0;
      if (high && depth < F.highland.from - 1) continue;
      const g = high ? this.wood(x, z) : this.grove(x, z), edge = 1 - Math.abs(g * 2 - 1);
      // In the open they gather in thickets and at the foot of the cliffs, and leave real clearings between.
      const thick = Math.min(1, Math.max(0, (valueNoise(x * B.thicket.scale, z * B.thicket.scale, seed) - B.thicket.from) / 0.15)) * B.thicket.chance;
      const foot = !high && depth > -7 ? B.foot : 0;
      if (hash2(gx, gz, seed) > Math.max(B.open + (B.edge - B.open) * Math.max(smoothstep(B.rim[0], B.rim[1], edge), g * 0.35), high ? 0 : thick, foot)) continue;
      if (t.arena && Math.hypot(x, z) > t.arena.radius) continue;
      if (t.cities.some((c) => (x - c.x) ** 2 + (z - c.z) ** 2 < (c.radius + B.clearing) ** 2) || (this.exclude && this.exclude(x, z))) continue;
      const h = t.heightAt(x, z), steep = Math.hypot(t.heightAt(x + 1.5, z) - h, t.heightAt(x, z + 1.5) - h) / 1.5;
      if (steep > B.maxGradient || h > F.highland.treeline[1]) continue;
      const [s0, s1] = B.scale;
      list.push({ x, y: h - 0.06 - steep * 0.3, z, s: s0 + (s1 - s0) * hash2(gx, gz, seed + 3), rot: hash2(gx, gz, seed + 4) * 6.2832, lean: 0, lean2: 0, tint: hash2(gx, gz, seed + 5), hue: hash2(gx, gz, seed + 6), rank: hash2(gx, gz, seed + 7), pick: hash2(gx, gz, seed + 8) });
    }
    this.lists.set(key, list);
    return list;
  }

  /** Chunk range that can hold trees: [from, to] on both axes. */
  span() {
    const R = this.terrain.arena ? this.terrain.arena.radius + T.edgeBeyond : 512, n = Math.ceil(R / CHUNK_SIZE);
    return [-n, n - 1];
  }
}
