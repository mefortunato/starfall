// Deterministic procedural terrain. Given the same seed, the client and the server
// compute exactly the same height at every point, so the world itself never has to be
// sent over the network: only the seed.

import { createNoise2D } from 'simplex-noise';
import { SEA_LEVEL } from './constants.js';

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

export const BIOMES = ['Rust Wastes', 'Verdigris Flats', 'Shardspine Highlands'];

export class Terrain {
  constructor(seed) {
    this.seed = seed >>> 0;
    const rnd = mulberry32(this.seed);
    this.nBase = createNoise2D(rnd);
    this.nRidge = createNoise2D(rnd);
    this.nDetail = createNoise2D(rnd);
    this.nBiome = createNoise2D(rnd);
    this.nMesa = createNoise2D(rnd);
    this.nTint = createNoise2D(rnd);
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
    const w = this.weights(x, z);

    // Rolling base shared by every biome.
    let h = this.fbm(this.nBase, x * 0.0035, z * 0.0035, 4) * 14 + 2;

    // Verdigris Flats: stepped mesas.
    if (w.plains > 0) {
      const m = this.fbm(this.nMesa, x * 0.006, z * 0.006, 3);
      const mesa = smoothstep(0.22, 0.3, m) * 10 + smoothstep(0.45, 0.5, m) * 8;
      h += mesa * w.plains;
    }

    // Rust Wastes: wind-carved dunes with sharp crests.
    if (w.wastes > 0) {
      const warp = this.nDetail(x * 0.008, z * 0.008) * 6;
      const crest = 1 - Math.abs(Math.sin(x * 0.045 + z * 0.02 + warp));
      h += (crest * crest * 5 - 2) * w.wastes;
    }

    // Shardspine Highlands: ridged mountains.
    if (w.high > 0) {
      const r = 1 - Math.abs(this.fbm(this.nRidge, x * 0.0025, z * 0.0025, 5));
      h += r * r * r * r * 90 * w.high;
    }

    return h;
  }

  /**
   * Surface color for a vertex (client only, but deterministic too).
   * slope is 0 for flat ground and grows towards 1 for cliffs.
   */
  colorAt(x, z, h, slope, out) {
    const w = this.weights(x, z);
    const tint = this.nTint(x * 0.02, z * 0.02) * 0.5 + 0.5;

    // Rust Wastes: orange sand, darker in the troughs.
    const sr = 0.55 + tint * 0.25, sg = 0.27 + tint * 0.12, sb = 0.14 + tint * 0.05;
    // Verdigris Flats: teal moss blending into violet lichen.
    const pr = 0.16 + tint * 0.22, pg = 0.45 - tint * 0.17, pb = 0.4 + tint * 0.12;
    // Shardspine Highlands: dark rock, frosted cyan on the peaks.
    const frost = smoothstep(40, 60, h);
    const hr = 0.22 + frost * 0.55, hg = 0.21 + frost * 0.62, hb = 0.27 + frost * 0.66;

    let r = sr * w.wastes + pr * w.plains + hr * w.high;
    let g = sg * w.wastes + pg * w.plains + hg * w.high;
    let b = sb * w.wastes + pb * w.plains + hb * w.high;

    // Cliffs show bare purple-grey rock.
    const rock = smoothstep(0.45, 0.75, slope) * (1 - frost * 0.6);
    r += (0.3 - r) * rock; g += (0.26 - g) * rock; b += (0.32 - b) * rock;

    // Dark shore and seabed near/under the acid sea.
    const shore = smoothstep(SEA_LEVEL + 1.5, SEA_LEVEL - 0.5, h);
    r += (0.12 - r) * shore; g += (0.2 - g) * shore; b += (0.19 - b) * shore;

    out[0] = r; out[1] = g; out[2] = b;
    return out;
  }
}
