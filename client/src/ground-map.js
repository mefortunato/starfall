// A map of the whole arena for the ground and grass shaders: how closed the canopy above a point is (leaf litter, thin grass,
// and shade where the shadow maps no longer reach) and the water level around ponds (wet banks, mud under water). Built once from
// the planned trees and the ponds, so ground, grass, trees and water agree. Visual only.
import * as THREE from 'three';
import { SUN_DIR } from './atmosphere.js';
import { GROUND_MAP as G } from './ground-data.js';

const half = THREE.DataUtils.toHalfFloat;

export class GroundMap {
  /** `trees`: [{ x, z, s, kind, rank }], `ponds`: findPonds() list. */
  constructor(trees, ponds, { density = 1 } = {}) {
    const N = (this.size = G.size), R = (this.reach = G.reach), m = (R * 2) / N;
    const cover = new Float32Array(N * N), shade = new Float32Array(N * N), level = new Float32Array(N * N).fill(G.dry);
    const splat = (to, x, z, r, amount) => {
      const i0 = Math.floor((x - r + R) / m), i1 = Math.ceil((x + r + R) / m), j0 = Math.floor((z - r + R) / m), j1 = Math.ceil((z + r + R) / m);
      for (let j = Math.max(0, j0); j <= Math.min(N - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(N - 1, i1); i++) {
        const d = Math.hypot((i + 0.5) * m - R - x, (j + 0.5) * m - R - z) / r;
        if (d < 1) { const k = j * N + i, a = amount * (1 - d * d); to[k] = 1 - (1 - to[k]) * (1 - a); }
      }
    };
    const flat = Math.hypot(SUN_DIR.x, SUN_DIR.z), reachOf = (h) => (h * flat) / SUN_DIR.y;
    for (const t of trees) {
      if (t.kind === 2 || t.rank >= density) continue;
      const r = G.crown[t.kind] * t.s, h = G.height[t.kind] * t.s;
      splat(cover, t.x, t.z, r * 1.25, 0.75);
      const d = reachOf(h);
      splat(shade, t.x - (SUN_DIR.x / flat) * d, t.z - (SUN_DIR.z / flat) * d, r * 1.3, 0.8);
    }
    for (const p of ponds) {
      // Only ground close to the flooded cells knows the level, so a hollow behind the bank stays dry land; it eases off outwards.
      const at = (v) => Math.floor((v + R) / m), b = G.bank;
      for (let c = 0; c < p.cells.length; c += 2) {
        const x = p.cells[c], z = p.cells[c + 1];
        for (let j = Math.max(0, at(z - b)); j <= Math.min(N - 1, at(z + b)); j++) for (let i = Math.max(0, at(x - b)); i <= Math.min(N - 1, at(x + b)); i++) {
          const d = Math.hypot((i + 0.5) * m - R - x, (j + 0.5) * m - R - z), k = j * N + i;
          if (d < b) level[k] = Math.max(level[k], p.level - Math.max(0, d - b * 0.5) * G.bankFall);
        }
      }
    }
    const data = new Uint16Array(N * N * 4);
    for (let k = 0; k < N * N; k++) { data[k * 4] = half(cover[k]); data[k * 4 + 1] = half(shade[k]); data[k * 4 + 2] = half(level[k]); data[k * 4 + 3] = half(1); }
    this.cover = cover;
    this.texture = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
    this.texture.magFilter = this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
  }

  /** Canopy cover 0..1 at a point. */
  coverAt(x, z) {
    const N = this.size, i = Math.floor(((x + this.reach) / (this.reach * 2)) * N), j = Math.floor(((z + this.reach) / (this.reach * 2)) * N);
    return i < 0 || j < 0 || i >= N || j >= N ? 0 : this.cover[j * N + i];
  }

  dispose() { this.texture.dispose(); }
}
