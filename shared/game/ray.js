// Ray tests shared by the simulation (hits) and the client (tracer ends, picking).

/** Distance along the ray from o along unit d to the terrain, or null within range. */
export function terrainHit(terrain, o, d, range, step = 1.5) {
  let prev = 0;
  for (let t = step; t <= range + step; t += step) {
    const tt = Math.min(t, range);
    if (o[1] + d[1] * tt < terrain.heightAt(o[0] + d[0] * tt, o[2] + d[2] * tt)) {
      let lo = prev, hi = tt;
      for (let i = 0; i < 6; i++) {
        const m = (lo + hi) / 2;
        if (o[1] + d[1] * m < terrain.heightAt(o[0] + d[0] * m, o[2] + d[2] * m)) hi = m; else lo = m;
      }
      return hi;
    }
    prev = tt;
    if (tt >= range) break;
  }
  return null;
}

/** Distance to an upright cylinder (feet at base {x,y,z}, radius r, height h), or null. */
export function rayCylinder(o, d, base, r, h, maxT) {
  const wx = o[0] - base.x, wz = o[2] - base.z;
  const A = d[0] * d[0] + d[2] * d[2], B = 2 * (wx * d[0] + wz * d[2]), C = wx * wx + wz * wz - r * r;
  let t0 = 0, t1 = maxT;
  if (A < 1e-9) { if (C > 0) return null; } else {
    const disc = B * B - 4 * A * C;
    if (disc < 0) return null;
    const q = Math.sqrt(disc);
    t0 = Math.max(t0, (-B - q) / (2 * A)); t1 = Math.min(t1, (-B + q) / (2 * A));
  }
  if (Math.abs(d[1]) < 1e-9) { if (o[1] < base.y || o[1] > base.y + h) return null; } else {
    let a = (base.y - o[1]) / d[1], b = (base.y + h - o[1]) / d[1];
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
  }
  return t0 <= t1 ? t0 : null;
}
