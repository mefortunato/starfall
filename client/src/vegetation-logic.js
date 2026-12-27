// Seeded variant choice for plants, rocks and props. No three.js, no DOM, so tests can import it directly. Everything is deterministic: the same hash always picks the same model.

import { hash2 } from '../../shared/terrain.js';

/** Smooth seeded noise 0..1 with one lattice point per unit: where thickets and reed beds gather. */
export function valueNoise(x, z, seed) {
  const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  const h = (p, q) => hash2(i + p, j + q, seed);
  return (h(0, 0) * (1 - a) + h(1, 0) * a) * (1 - b) + (h(0, 1) * (1 - a) + h(1, 1) * a) * b;
}

/** Index into `list` (entries with a `weight`) for u in [0, 1): weighted, deterministic. */
export function pickWeighted(list, u) {
  let total = 0;
  for (const e of list) total += e.weight ?? 1;
  let t = Math.min(0.999999, Math.max(0, u)) * total;
  for (let i = 0; i < list.length; i++) {
    t -= list[i].weight ?? 1;
    if (t < 0) return i;
  }
  return list.length - 1;
}
