// Deterministic procedural terrain. Given the same seed, the client and the server
// compute exactly the same height at every point, so the world itself never has to be
// sent over the network: only the seed.

import { createNoise2D } from 'simplex-noise';
import { SEA_LEVEL } from './constants.js';
import { CITIES } from './cities.js';

/** Small, fast seeded PRNG. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash an integer grid cell to a float in [0, 1). Used for scattering props. */
export function hash2(x, z, seed) {
  let h = (seed | 0) ^ Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export const BIOMES = ['Dry Steppe', 'Green Meadows', 'Rolling Foothills'];

/** Ground colours (sRGB 0..1, art-direction palette). */
export const GRASSLAND_PALETTE = Object.freeze({
  grassDeep: [0.31, 0.48, 0.23],   // #4f7a3a
  grassLight: [0.44, 0.60, 0.29],  // #6f9a4a
  dryGrass: [0.62, 0.62, 0.31],    // #a8a050 muted
  hillOlive: [0.38, 0.5, 0.26],
  dirt: [0.54, 0.42, 0.29],        // #8a6a4a
  rock: [0.55, 0.54, 0.52],        // #8d8a84
  rockHeight: 26,                  // hill crests above this lean to rock
});

/** Height shaping of the grassland world (metres). Data, so a balance pass doesn't touch the logic. */
export const GRASSLAND = Object.freeze({
  baseLevel: 8,      // mean ground height; keeps the lowest ground above the sea
  rollAmp: 10,       // amplitude of the shared rolling base
  moundAmp: 4,       // meadow mounds
  swellAmp: 1.8,     // steppe swells
  hillAmp: 24,       // foothill height
  hillSoftCap: 18,   // arena: hills above this are compressed
});

export class Terrain {
  /**
   * opts.flats: places to flatten (default: the faction capitals), each { id, x, z, radius,
   *   blend, faction? }; the faction tints the ground.
   * opts.arena: { radius } bounds a match map: tall peaks are tamed inside it and the land
   *   rises into a ring of cliffs at its edge.
   * opts.lanes: a lane shape (shared/game/lanes.js laneShape) that raises the highland behind cliffs between the lanes.
   */
  constructor(seed, opts = {}) {
    this.seed = seed >>> 0;
    this.arena = opts.arena || null;
    this.lanes = opts.lanes || null;
    const rnd = mulberry32(this.seed);
    this.nBase = createNoise2D(rnd);
    this.nRidge = createNoise2D(rnd);
    this.nDetail = createNoise2D(rnd);
    this.nBiome = createNoise2D(rnd);
    this.nMesa = createNoise2D(rnd);
    this.nTint = createNoise2D(rnd);

    // Each city sits on flat ground at roughly the height the land already had there,
    // kept above the acid sea and below the high peaks. A flat whose blend ring reaches onto an earlier flat's level
    // ground (a base's wells, a nest or field beside it) sits at that flat's level, so it raises no mound and digs no
    // pit in the level ground.
    this.cities = [];
    for (const c of opts.flats || CITIES) {
      const host = this.cities.find((o) => Math.hypot(c.x - o.x, c.z - o.z) - c.radius - (c.blend ?? 0) < o.radius);
      if (host) { this.cities.push({ ...c, ground: host.ground }); continue; }
      let sum = 0, n = 0;
      for (let a = 0; a < 8; a++) {
        const r = c.radius * 0.6;
        sum += this.wildHeightAt(c.x + Math.cos(a * Math.PI / 4) * r, c.z + Math.sin(a * Math.PI / 4) * r);
        n++;
      }
      sum += this.wildHeightAt(c.x, c.z) * 2; n += 2;
      const ground = Math.min(c.maxGround ?? 40, Math.max(SEA_LEVEL + (c.minAboveSea ?? 3), sum / n));
      this.cities.push({ ...c, ground });
    }
  }

  /** 0 in the wilds, 1 on a city's flat ground; eases between over the city's blend ring. */
  cityInfluence(x, z) {
    let best = null;
    for (const c of this.cities) {
      const d2 = (x - c.x) ** 2 + (z - c.z) ** 2;
      const outer = c.radius + c.blend;
      if (d2 < outer * outer) {
        const t = 1 - smoothstep(c.radius, outer, Math.sqrt(d2));
        if (!best || t > best.t) best = { city: c, t };
      }
    }
    return best;
  }

  /** Ground height of a city's plateau, by city id. */
  cityGround(id) {
    return this.cities.find((c) => c.id === id)?.ground ?? 0;
  }

  fbm(noise, x, z, octaves) {
    let amp = 1, freq = 1, sum = 0, norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += amp * noise(x * freq, z * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  }

  /** Biome blend weights at a point. They always sum to 1. */
  weights(x, z) {
    const b = this.nBiome(x * 0.0011, z * 0.0011) * 0.85 + this.nDetail(x * 0.004, z * 0.004) * 0.15;
    const wastes = smoothstep(-0.12, -0.4, b);
    const high = smoothstep(0.12, 0.4, b);
    return { wastes, high, plains: Math.max(0, 1 - wastes - high) };
  }

  biomeAt(x, z) {
    const w = this.weights(x, z);
    if (w.wastes >= w.plains && w.wastes >= w.high) return BIOMES[0];
    if (w.high >= w.plains) return BIOMES[2];
    return BIOMES[1];
  }

  heightAt(x, z) {
    let h = this.wildHeightAt(x, z);
    // Each flat pulls the ground towards its level in turn, so overlapping flats blend smoothly.
    for (const c of this.cities) {
      const d2 = (x - c.x) ** 2 + (z - c.z) ** 2;
      const outer = c.radius + c.blend;
      if (d2 >= outer * outer) continue;
      h += (c.ground - h) * (1 - smoothstep(c.radius, outer, Math.sqrt(d2)));
    }
    // Lanes: the highland rises behind cliffs past the lane edges (after the flats, which all stand on walkable ground).
    if (this.lanes) h += this.lanes.relief(x, z);
    return h;
  }

  /** Metres past the edge of the walkable ground (lanes; negative inside, -Infinity on a map without lanes). */
  wallDepth(x, z) {
    return this.lanes ? this.lanes.edge(x, z) : -Infinity;
  }

  /** On walkable ground (not the highland between lanes) with `margin` m to spare? Always true without lanes. */
  walkable(x, z, margin = 0) {
    return !this.lanes || this.lanes.edge(x, z) <= -margin;
  }

  /** Wild terrain shaped by the arena (if any), before flats. */
  wildHeightAt(x, z) {
    let h = this.baseHeightAt(x, z);
    if (!this.arena) return h;
    // Soft-compress the tallest hills so they stay places to fight over, not walls.
    if (h > GRASSLAND.hillSoftCap) h = GRASSLAND.hillSoftCap + (h - GRASSLAND.hillSoftCap) * 0.5;
    const d = Math.hypot(x, z), R = this.arena.radius;
    if (d > R - 90) {
      const k = smoothstep(R - 90, R + 10, d);
      h += k * (55 + this.nRidge(x * 0.02, z * 0.02) * 15);
    }
    return h;
  }

  /**
   * Wild terrain height, before cities flatten it: rolling grassland. Every biome is gentle
   * (no stepped mesas, sharp dunes or ridged peaks), so slopes are mostly walkable, and the
   * lowest ground stays above the sea (ponds are drawn by the client, not read by any rule).
   */
  baseHeightAt(x, z) {
    const w = this.weights(x, z);
    const G = GRASSLAND;

    // Rolling base shared by every biome.
    let h = this.fbm(this.nBase, x * 0.0035, z * 0.0035, 4) * G.rollAmp + G.baseLevel;

    // Meadows: soft mounds and swales.
    if (w.plains > 0) h += this.fbm(this.nMesa, x * 0.006, z * 0.006, 3) * G.moundAmp * w.plains;

    // Dry steppe: long, low swells.
    if (w.wastes > 0) {
      const warp = this.nDetail(x * 0.008, z * 0.008) * 6;
      h += Math.sin(x * 0.02 + z * 0.01 + warp) * G.swellAmp * w.wastes;
    }

    // Foothills: broad rounded hills.
    if (w.high > 0) {
      const r = 1 - Math.abs(this.fbm(this.nRidge, x * 0.0025, z * 0.0025, 4));
      h += r * r * r * G.hillAmp * w.high;
    }

    return h;
  }

  /**
   * Surface color for a vertex (client only, but deterministic too).
   * Grass layer only (plus city ground); slope is kept for callers and future biomes.
   */
  colorAt(x, z, h, slope, out) {
    const w = this.weights(x, z);
    const tint = this.nTint(x * 0.02, z * 0.02) * 0.5 + 0.5;
    const patch = this.nTint(x * 0.09 + 40, z * 0.09) * 0.5 + 0.5;
    const P = GRASSLAND_PALETTE;

    // Meadow grass runs from deep to light green with the large tint noise; steppe is dry grass;
    // foothills are olive. All muted so faction colours pop.
    const mix3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    const meadow = mix3(P.grassDeep, P.grassLight, tint * 0.8 + patch * 0.2);
    const steppe = mix3(P.dryGrass, P.grassLight, patch * 0.5);
    const hills = mix3(P.grassDeep, P.hillOlive, tint);
    let r = steppe[0] * w.wastes + meadow[0] * w.plains + hills[0] * w.high;
    let g = steppe[1] * w.wastes + meadow[1] * w.plains + hills[1] * w.high;
    let b = steppe[2] * w.wastes + meadow[2] * w.plains + hills[2] * w.high;

    // Steep ground, dirt and rock are blended per pixel by the client's terrain shader
    // (slope and height with a detail normal); vertex colour is the grass layer only.

    // City ground: pale poured stone for Aurex, packed ash-dirt for the Unbound.
    const ci = this.cityInfluence(x, z);
    if (ci && ci.city.faction) {
      const c = ci.city;
      const d = Math.hypot(x - c.x, z - c.z);
      const k = 1 - smoothstep(c.radius - 6, c.radius + 30, d);
      const [cr, cg, cb] = c.faction === 'aurex'
        ? [0.6 + tint * 0.06, 0.58 + tint * 0.06, 0.54 + tint * 0.06]
        : [0.3 + tint * 0.12, 0.22 + tint * 0.08, 0.18 + tint * 0.05];
      r += (cr - r) * k; g += (cg - g) * k; b += (cb - b) * k;
    }

    out[0] = r; out[1] = g; out[2] = b;
    return out;
  }
}
