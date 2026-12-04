// Collision against city structures.
//
// Colliders are simple solids, declared by each asset next to its visuals:
//   box: an oriented box in plan (centre x/z, yaw, half sizes hx/hz) from y0 up to a top
//        surface that may slope (top + gx·lx + gz·lz in the box's local axes), which is
//        how ramps, gangways and the tilted hull of the Wreck are walkable;
//   cyl: an upright cylinder (x/z, r) from y0 to top.
// The player is an upright capsule-ish cylinder. A solid whose top is within STEP of the
// player's feet is something to step up onto, otherwise it is a wall to slide along.
// Plain JS (no three.js), so it can run anywhere.

// Default body. The game sizes the real one from the character model (bodyFromModel), since
// races differ a lot in bulk and height.
export const PLAYER = { radius: 0.45, height: 1.9, step: 0.65 };

/** Collision body for a character whose mesh mostly fits within `radius` and is `height` tall. */
export function bodyFromModel(radius, height) {
  return { radius: Math.min(0.8, Math.max(0.3, radius)), height: Math.max(1.2, height), step: PLAYER.step };
}

const CELL = 16;

export class Colliders {
  constructor() {
    this.grid = new Map();
    this.count = 0;
    this.stamp = 0;
    this.found = [];
  }

  /** Adds a collider (in world space), shifted by (ox, oy, oz). */
  add(src, ox = 0, oy = 0, oz = 0) {
    const c = { ...src, x: src.x + ox, z: src.z + oz, y0: src.y0 + oy, top: src.top + oy, seen: 0 };
    let ex, ez;
    if (c.kind === 'box') {
      c.c = Math.cos(c.yaw);
      c.s = Math.sin(c.yaw);
      c.gx = c.gx || 0;
      c.gz = c.gz || 0;
      ex = Math.abs(c.c) * c.hx + Math.abs(c.s) * c.hz;
      ez = Math.abs(c.s) * c.hx + Math.abs(c.c) * c.hz;
      // Highest point of a sloped top, for quick rejections.
      c.maxTop = c.top + Math.abs(c.gx) * c.hx + Math.abs(c.gz) * c.hz;
    } else {
      ex = ez = c.r;
      c.maxTop = c.top;
    }
    for (let i = Math.floor((c.x - ex) / CELL); i <= Math.floor((c.x + ex) / CELL); i++) {
      for (let j = Math.floor((c.z - ez) / CELL); j <= Math.floor((c.z + ez) / CELL); j++) {
        const key = i * 73856093 ^ j * 19349663;
        let list = this.grid.get(key);
        if (!list) this.grid.set(key, (list = []));
        list.push(c);
      }
    }
    c.cells = [];
    for (let i = Math.floor((c.x - ex) / CELL); i <= Math.floor((c.x + ex) / CELL); i++) {
      for (let j = Math.floor((c.z - ez) / CELL); j <= Math.floor((c.z + ez) / CELL); j++) c.cells.push(i * 73856093 ^ j * 19349663);
    }
    this.count++;
    return c;
  }

  /** Removes a collider returned by add(). */
  remove(c) {
    for (const key of c.cells || []) {
      const list = this.grid.get(key);
      if (!list) continue;
      const k = list.indexOf(c);
      if (k >= 0) list.splice(k, 1);
      if (!list.length) this.grid.delete(key);
    }
    c.cells = null;
    this.count--;
  }

  /**
   * First solid hit by the ray from (ox, oy, oz) along the unit direction (dx, dy, dz), up to
   * maxDist. Returns { t, c } or null. Solids are treated as prisms with a flat top at maxTop.
   */
  raycast(ox, oy, oz, dx, dy, dz, maxDist, ignoreOwner = null) {
    let best = null, bestT = maxDist;
    // Walk the grid cells along the ray (sampled every half cell; solids are bigger than that).
    const seen = ++this.stamp;
    const steps = Math.ceil(maxDist / (CELL * 0.5)) + 1;
    for (let s = 0; s <= steps; s++) {
      const t0 = Math.min(maxDist, s * CELL * 0.5);
      if (t0 > bestT + CELL) break;
      const px = ox + dx * t0, pz = oz + dz * t0;
      for (let i = Math.floor((px - CELL * 0.5) / CELL); i <= Math.floor((px + CELL * 0.5) / CELL); i++) {
        for (let j = Math.floor((pz - CELL * 0.5) / CELL); j <= Math.floor((pz + CELL * 0.5) / CELL); j++) {
          const list = this.grid.get(i * 73856093 ^ j * 19349663);
          if (!list) continue;
          for (const c of list) {
            if (c.seen === seen || (ignoreOwner != null && c.owner === ignoreOwner)) continue;
            c.seen = seen;
            const t = rayHit(c, ox, oy, oz, dx, dy, dz);
            if (t !== null && t < bestT) { bestT = t; best = c; }
          }
        }
      }
    }
    return best ? { t: bestT, c: best } : null;
  }

  addAll(list, ox, oy, oz) { for (const c of list) this.add(c, ox, oy, oz); }

  /** Colliders whose cells touch the square of half-size r around (x, z). */
  near(x, z, r) {
    const out = this.found;
    out.length = 0;
    if (!this.count) return out;
    const stamp = ++this.stamp;
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) {
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
        const list = this.grid.get(i * 73856093 ^ j * 19349663);
        if (!list) continue;
        for (const c of list) {
          if (c.seen !== stamp) { c.seen = stamp; out.push(c); }
        }
      }
    }
    return out;
  }

  /**
   * Height of whatever the player would stand on at (x, z): the terrain, or the top of a
   * solid if that top is no more than a step above their feet.
   */
  groundAt(x, z, feet, terrainH, step = PLAYER.step) {
    let h = terrainH;
    for (const c of this.near(x, z, 0)) {
      const t = topAt(c, x, z);
      if (t !== null && t <= feet + step && t > h) h = t;
    }
    return h;
  }

  /**
   * Pushes pos (feet position, mutated) out of every solid it overlaps sideways.
   * Returns 0 if nothing was hit, 1 if it was pushed clear, 2 if it is still wedged
   * (pushed back and forth between solids without coming free).
   */
  resolve(pos, { radius, height, step } = PLAYER, prevX = pos.x, prevZ = pos.z) {
    let hit = false, moved = false;
    for (let iter = 0; iter < 4; iter++) {
      moved = false;
      for (const c of this.near(pos.x, pos.z, radius)) {
        if (c.y0 >= pos.y + height || c.maxTop <= pos.y + step) continue; // above head / below step
        if (c.kind === 'cyl') {
          let dx = pos.x - c.x, dz = pos.z - c.z;
          const min = c.r + radius;
          const d2 = dx * dx + dz * dz;
          if (d2 >= min * min) continue;
          const d = Math.sqrt(d2);
          if (d < 1e-6) { dx = 1; dz = 0; } else { dx /= d; dz /= d; }
          pos.x = c.x + dx * min;
          pos.z = c.z + dz * min;
          moved = hit = true;
          continue;
        }
        // Box: work in its local axes.
        const wx = pos.x - c.x, wz = pos.z - c.z;
        const lx = wx * c.c - wz * c.s, lz = wx * c.s + wz * c.c;
        if (Math.abs(lx) >= c.hx + radius || Math.abs(lz) >= c.hz + radius) continue;
        const qx = Math.max(-c.hx, Math.min(c.hx, lx)), qz = Math.max(-c.hz, Math.min(c.hz, lz));
        // A sloped top only blocks where it is too high above the feet.
        if (c.top + c.gx * qx + c.gz * qz <= pos.y + step) continue;
        let px = 0, pz = 0;
        const dx = lx - qx, dz = lz - qz;
        const d2 = dx * dx + dz * dz;
        if (d2 > 1e-12) {
          if (d2 >= radius * radius) continue;
          const d = Math.sqrt(d2);
          px = dx / d * (radius - d);
          pz = dz / d * (radius - d);
        } else {
          // Centre inside the box: leave on the side we came from (so a thin wall can't be
          // crossed by landing in it), else by the shortest way.
          const vx = prevX - c.x, vz = prevZ - c.z;
          const plx = vx * c.c - vz * c.s, plz = vx * c.s + vz * c.c;
          const outX = Math.abs(plx) - c.hx, outZ = Math.abs(plz) - c.hz;
          const ox = c.hx - Math.abs(lx) + radius, oz = c.hz - Math.abs(lz) + radius;
          if (outX > 0 || outZ > 0) {
            if (outX > outZ) px = (plx < 0 ? -1 : 1) * (c.hx + radius) - lx;
            else pz = (plz < 0 ? -1 : 1) * (c.hz + radius) - lz;
          } else if (ox < oz) px = (lx < 0 ? -1 : 1) * ox;
          else pz = (lz < 0 ? -1 : 1) * oz;
        }
        pos.x += px * c.c + pz * c.s;
        pos.z += -px * c.s + pz * c.c;
        moved = hit = true;
      }
      if (!moved) break;
    }
    return !hit ? 0 : moved ? 2 : 1;
  }

  /** True if the point is inside a solid (used to keep the camera out of walls). */
  pointBlocked(x, y, z) {
    for (const c of this.near(x, z, 0)) {
      if (y < c.y0) continue;
      const t = topAt(c, x, z);
      if (t !== null && y <= t) return true;
    }
    return false;
  }

  /** Every collider once (for debug drawing). */
  all() {
    const seen = new Set();
    for (const list of this.grid.values()) for (const c of list) seen.add(c);
    return [...seen];
  }
}

/** Distance along a ray to where it enters solid c (as a prism up to maxTop), or null. */
function rayHit(c, ox, oy, oz, dx, dy, dz) {
  let tmin = 0, tmax = Infinity;
  // Vertical slab.
  if (Math.abs(dy) < 1e-9) { if (oy < c.y0 || oy > c.maxTop) return null; } else {
    let a = (c.y0 - oy) / dy, b = (c.maxTop - oy) / dy;
    if (a > b) [a, b] = [b, a];
    tmin = Math.max(tmin, a); tmax = Math.min(tmax, b);
    if (tmin > tmax) return null;
  }
  const wx = ox - c.x, wz = oz - c.z;
  if (c.kind === 'cyl') {
    const A = dx * dx + dz * dz, B = 2 * (wx * dx + wz * dz), C = wx * wx + wz * wz - c.r * c.r;
    if (A < 1e-12) { if (C > 0) return null; } else {
      const disc = B * B - 4 * A * C;
      if (disc < 0) return null;
      const q = Math.sqrt(disc);
      tmin = Math.max(tmin, (-B - q) / (2 * A)); tmax = Math.min(tmax, (-B + q) / (2 * A));
    }
  } else {
    const lx = wx * c.c - wz * c.s, lz = wx * c.s + wz * c.c;
    const ldx = dx * c.c - dz * c.s, ldz = dx * c.s + dz * c.c;
    for (const [o, d, h] of [[lx, ldx, c.hx], [lz, ldz, c.hz]]) {
      if (Math.abs(d) < 1e-12) { if (o < -h || o > h) return null; continue; }
      let a = (-h - o) / d, b = (h - o) / d;
      if (a > b) [a, b] = [b, a];
      tmin = Math.max(tmin, a); tmax = Math.min(tmax, b);
    }
  }
  return tmin <= tmax ? tmin : null;
}

/** Top of the solid at (x, z), or null if (x, z) is outside its footprint. */
function topAt(c, x, z) {
  const wx = x - c.x, wz = z - c.z;
  if (c.kind === 'cyl') return wx * wx + wz * wz <= c.r * c.r ? c.top : null;
  const lx = wx * c.c - wz * c.s, lz = wx * c.s + wz * c.c;
  if (Math.abs(lx) > c.hx || Math.abs(lz) > c.hz) return null;
  return c.top + c.gx * lx + c.gz * lz;
}

/**
 * Settles a moving body after it has been integrated for one step: slides it out of walls,
 * then puts it on the ground (terrain or a solid's top) if it landed or is walking down.
 * Returns whether it is on the ground. pos/vel are {x, y, z} objects and are mutated.
 */
export function settleBody(pos, vel, wasOnGround, heightAt, colliders, prevX = pos.x, prevZ = pos.z, body = PLAYER) {
  // Wedged between solids: stay where we were rather than end up inside one.
  if (colliders && colliders.resolve(pos, body, prevX, prevZ) === 2) { pos.x = prevX; pos.z = prevZ; }
  const terrainH = heightAt(pos.x, pos.z);
  const h = colliders ? colliders.groundAt(pos.x, pos.z, pos.y, terrainH, body.step) : terrainH;
  if (pos.y <= h || (wasOnGround && vel.y <= 0 && pos.y - h < 0.7)) {
    pos.y = h;
    if (vel.y < 0) vel.y = 0;
    return true;
  }
  // Bumping the underside of something while jumping: stop rising.
  if (vel.y > 0 && colliders?.pointBlocked(pos.x, pos.y + body.height, pos.z)) vel.y = 0;
  return false;
}
