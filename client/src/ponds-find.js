// Finds the ponds of a map (V.2c): pure and deterministic from the shared terrain, so every client draws the same
// water and tests can run it in Node. A pond is a basin floor (a local minimum of the ground) filled to a flat
// water level that stays inside a closed basin of limited size.

import { mulberry32 } from '../../shared/terrain.js';
import { PONDS } from './ponds-data.js';

/**
 * Returns [{ x, z, level, floor, radius, area, bbox: [x0, z0, x1, z1], cells: [x, z, x, z ...] }] sorted by
 * strength; `cells` are the flooded points (2 m grid), which tell the pond from other low ground beside it. `terrain` is the
 * shared Terrain (heightAt, cities as the clearings, arena).
 */
export function findPonds(terrain) {
  const P = terrain.lanes ? { ...PONDS, ...PONDS.lanes } : PONDS, clearing = P.clearingMargin;
  const seed = (terrain.seed ^ P.seedSalt) >>> 0;
  const R = Math.min(P.scanRadius, terrain.arena ? terrain.arena.radius - P.rimMargin : P.scanRadius);
  const step = P.scanStep, n = Math.ceil((R * 2) / step) + 1, o = -R;
  const H = new Float32Array(n * n);
  const free = (x, z, extra = 0) => {
    for (const c of terrain.cities) {
      const r = c.radius + c.blend + clearing + extra;
      if ((x - c.x) ** 2 + (z - c.z) ** 2 < r * r) return false;
    }
    return true;
  };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) H[j * n + i] = terrain.heightAt(o + i * step, o + j * step);

  // Candidate floors: lowest within `minorRadius` cells, inside the scan disc and outside every clearing.
  const m = P.minorRadius, cands = [];
  for (let j = m; j < n - m; j++) {
    for (let i = m; i < n - m; i++) {
      const x = o + i * step, z = o + j * step;
      if (x * x + z * z > R * R || !free(x, z)) continue;
      const h = H[j * n + i];
      if (h > P.maxFloor) continue;
      let low = true, rim = 0;
      for (let dj = -m; dj <= m && low; dj++) for (let di = -m; di <= m; di++) {
        const v = H[(j + dj) * n + i + di];
        if (v < h || (v === h && (dj < 0 || (dj === 0 && di < 0)))) { low = false; break; }
        rim += v - h;
      }
      if (low) cands.push({ i, j, x, z, h, strength: rim / ((2 * m + 1) ** 2) + (terrain.lanes && terrain.wallDepth(x, z) < 0 ? 100 : 0) });
    }
  }
  cands.sort((a, b) => b.strength - a.strength || a.x - b.x || a.z - b.z);

  const ponds = [];
  const rnd = mulberry32(seed);
  for (const c of cands) {
    if (ponds.length >= P.maxPonds) break;
    if (ponds.some((p) => (p.x - c.x) ** 2 + (p.z - c.z) ** 2 < P.minSeparation ** 2)) continue;
    const want = P.depth[0] + (P.depth[1] - P.depth[0]) * rnd();
    const pond = fill(terrain, c, want, free, P);
    if (pond) ponds.push(pond);
  }
  return ponds;
}

/** Fills the basin at `c` to `want` metres, lowering the level until the water stays closed and small. */
function fill(terrain, c, want, free, P) {
  const fine = 2;                                // m: flood-fill grid
  const maxCells = Math.ceil(P.maxRadius / fine);
  const half = maxCells + 1, w = half * 2 + 1;
  const hAt = new Float32Array(w * w);
  const cx = c.x, cz = c.z;
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) hAt[j * w + i] = terrain.heightAt(cx + (i - half) * fine, cz + (j - half) * fine);
  // Settle on the true floor near the candidate (the scan grid is coarse).
  let fi = half, fj = half, floor = hAt[fj * w + fi];
  for (let dj = -4; dj <= 4; dj++) for (let di = -4; di <= 4; di++) {
    const v = hAt[(half + dj) * w + half + di];
    if (v < floor) { floor = v; fi = half + di; fj = half + dj; }
  }
  for (let level = floor + want; level > floor + 0.35; level -= P.levelStep) {
    const seen = new Uint8Array(w * w), stack = [fj * w + fi];
    seen[fj * w + fi] = 1;
    const cells = [];
    let area = 0, leak = false, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, sx = 0, sz = 0;
    while (stack.length) {
      const k = stack.pop(), i = k % w, j = (k - i) / w;
      area++;
      const x = cx + (i - half) * fine, z = cz + (j - half) * fine;
      sx += x; sz += z;
      cells.push(x, z);
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
      if (i <= 1 || j <= 1 || i >= w - 2 || j >= w - 2 || !free(x, z, 4)) { leak = true; break; }
      for (const nk of [k - 1, k + 1, k - w, k + w]) {
        if (!seen[nk] && hAt[nk] < level) { seen[nk] = 1; stack.push(nk); }
      }
    }
    if (leak) continue;
    const m2 = area * fine * fine;
    if (m2 < P.minArea) return null;               // lower levels only get smaller
    const mx = sx / area, mz = sz / area;
    const radius = Math.sqrt(m2 / Math.PI);
    return { x: mx, z: mz, level, floor, radius, area: m2, bbox: [x0 - 4, z0 - 4, x1 + 4, z1 + 4], cells };
  }
  return null;
}

/** True when (x, z) is within `margin` metres of a pond's water (cheap: ellipse by bbox, then ground height). */
export function nearPond(ponds, terrain, x, z, margin = PONDS.margin) {
  for (const p of ponds) {
    const b = p.bbox;
    if (x < b[0] - margin || x > b[2] + margin || z < b[1] - margin || z > b[3] + margin) continue;
    if (terrain.heightAt(x, z) < p.level + 0.25) return true;
    // Close to the waterline but on the bank: probe around.
    for (let a = 0; a < 6; a++) {
      const px = x + Math.cos(a * 1.0472) * margin, pz = z + Math.sin(a * 1.0472) * margin;
      if (terrain.heightAt(px, pz) < p.level) return true;
    }
  }
  return false;
}


/** A test (x, z) => is this within about `reach` metres of the pond's own water (not of low ground behind its bank)? */
export function besideWater(pond, reach = 3) {
  const size = 2, key = (i, j) => i * 100003 + j, near = new Set(), n = Math.ceil(reach / size);
  for (let c = 0; c < pond.cells.length; c += 2) {
    const i = Math.round(pond.cells[c] / size), j = Math.round(pond.cells[c + 1] / size);
    for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) if (a * a + b * b <= (n + 0.3) ** 2) near.add(key(i + a, j + b));
  }
  return (x, z) => near.has(key(Math.round(x / size), Math.round(z / size)));
}
