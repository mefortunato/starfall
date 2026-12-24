// Pooled combat VFX (V.5). Five instanced meshes, five draw calls, whatever is on screen:
//   glow   additive billboards: sparks, flashes, flares, embers, fire, motes   (quality.maxParticles)
//   smoke  soft normal-blended puffs: gun smoke, dust, blast and damage smoke    (quality.vfxSmoke)
//   streak additive camera-facing strips: tracers (a travelling bolt), beams    (quality.vfxStreaks)
//   ring   additive ground-aligned rings and telegraph discs                    (quality.vfxRings)
//   decal  normal-blended scorch marks                                          (quality.vfxDecals)
// A spawn writes one slot of per-instance data (a ring cursor, the oldest slot is reused); the vertex shader evaluates
// the motion from spawn data and one time uniform, so a frame costs one uniform write and a buffer upload only when
// something was spawned. No Three.js objects are created per effect. Delays are future birth times, so an
// anticipation glint and the flash that follows it are two slots, not two timers. Randomness is a seeded generator.
// Look numbers: vfx-data.js. Costs: the vfx* fields of quality.js PRESETS.

import * as THREE from 'three';
import { mulberry32 } from '../../shared/terrain.js';
import { WEAPONS } from '../../shared/game/data.js';
import { makeVfxMaterials } from './vfx-materials.js';
import {
  TEAM_FX, NEUTRAL_FX, TRACER_TEAM_MIX, FIRE, IMPACT, DECAL, BLAST, TELEGRAPH, HEAL, STUN, STRUCTURE_DAMAGE, CLASH, SWING,
} from './vfx-data.js';

const NEVER = 1e9;        // birth time of an empty slot: age is negative, so it is skipped
const _c = new THREE.Color();
const colCache = new Map();

/** [r, g, b] in linear space for a css colour, cached (the cache is filled by events, never per frame). */
export function rgb(hex) {
  let c = colCache.get(hex);
  if (!c) { _c.set(hex); c = [_c.r, _c.g, _c.b]; colCache.set(hex, c); }
  return c;
}

/** Mix two hex colours (0 = a, 1 = b) into a cached [r, g, b]. */
const mixCache = new Map();
export function mixRgb(a, b, t) {
  const key = `${a}|${b}|${t}`;
  let c = mixCache.get(key);
  if (!c) { const x = rgb(a), y = rgb(b); c = [x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]; mixCache.set(key, c); }
  return c;
}

export const teamFx = (team) => TEAM_FX[team] || NEUTRAL_FX;
const asRgb = (c) => (typeof c === 'string' ? rgb(c) : c);

const FIELDS = { aA: 4, aB: 4, aC: 4, aD: 4, aE: 4 };

/** One instanced quad mesh with a ring-cursor slot allocator. */
export class Pool {
  constructor(cap, fields, material, order = 10) {
    this.cap = Math.max(0, Math.floor(cap));
    this.cursor = 0;
    this.used = 0;
    this.dirtyLo = Infinity;
    this.dirtyHi = -1;
    this.mesh = null;
    if (this.cap === 0) return;
    const quad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    this.data = {};
    this.attrs = {};
    for (const name of fields) {
      const arr = new Float32Array(this.cap * 4);
      const a = new THREE.InstancedBufferAttribute(arr, 4);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, a);
      this.data[name] = arr;
      this.attrs[name] = a;
    }
    for (let i = 0; i < this.cap; i++) { this.data.aA[i * 4 + 3] = NEVER; this.data.aB[i * 4 + 3] = 1; }
    geo.instanceCount = 0;
    this.geo = geo;
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    this.mesh.matrixAutoUpdate = false;
    for (const a of Object.values(this.attrs)) a.needsUpdate = true;
  }

  /** Next slot (the oldest one when full), or -1 for an empty pool. */
  alloc() {
    if (this.cap === 0) return -1;
    const i = this.cursor;
    this.cursor = (i + 1) % this.cap;
    if (i + 1 > this.used) { this.used = i + 1; this.geo.instanceCount = this.used; }
    if (i < this.dirtyLo) this.dirtyLo = i;
    if (i > this.dirtyHi) this.dirtyHi = i;
    return i;
  }

  flush() {
    if (this.dirtyHi < 0 || !this.mesh) return;
    const count = this.dirtyHi - this.dirtyLo + 1;
    for (const a of Object.values(this.attrs)) {
      a.clearUpdateRanges();
      a.addUpdateRange(this.dirtyLo * 4, count * 4);
      a.needsUpdate = true;
    }
    this.dirtyLo = Infinity; this.dirtyHi = -1;
  }

  /** Slots still alive at `time` (for tests and stats). */
  live(time) {
    if (!this.mesh) return 0;
    let n = 0;
    const A = this.data.aA, B = this.data.aB;
    for (let i = 0; i < this.used; i++) { const age = time - A[i * 4 + 3]; if (age >= 0 && age < B[i * 4 + 3]) n++; }
    return n;
  }

  dispose() {
    if (!this.mesh) return;
    this.mesh.removeFromParent();
    this.geo.dispose();
  }
}

export class Vfx {
  /** `quality` is a PRESETS entry (read live, so a preset change only needs rebuild()). */
  constructor(scene, quality) {
    this.scene = scene;
    this.rnd = mulberry32(0x5f3759df);
    this.time = 0;
    this.uTime = { value: 0 };
    this.root = new THREE.Group();
    this.root.name = 'vfx';
    scene.add(this.root);
    this.build(quality);
  }

  build(q) {
    this.q = q;
    this.mats = makeVfxMaterials(this.uTime);
    const f = Object.keys(FIELDS), f4 = f.slice(0, 4);
    this.glow = new Pool(q.maxParticles, f, this.mats.glow, 31);
    this.smoke = new Pool(q.vfxSmoke, f, this.mats.smoke, 30);
    this.streak = new Pool(q.vfxStreaks, f4, this.mats.streak, 32);
    this.ring = new Pool(q.vfxRings, f4, this.mats.ring, 29);
    this.decal = new Pool(q.vfxDecals, f4, this.mats.decal, 28);
    this.pools = [this.glow, this.smoke, this.streak, this.ring, this.decal];
    for (const p of this.pools) if (p.mesh) this.root.add(p.mesh);
  }

  /** The preset changed: pools are sized from it, so build them again (live effects are dropped). */
  rebuild(q) {
    this.dispose(false);
    this.build(q);
  }

  dispose(all = true) {
    for (const p of this.pools) p.dispose();
    for (const m of Object.values(this.mats)) m.dispose();
    if (all) this.root.removeFromParent();
  }

  update(dt) {
    this.time += dt;
    // Keep the shader clock in float range during a very long session: shift every live birth time down.
    if (this.time > 3600) this.rebase();
    this.uTime.value = this.time;
    for (const p of this.pools) p.flush();
  }

  rebase() {
    const d = this.time;
    for (const p of this.pools) if (p.mesh) for (let i = 0; i < p.used; i++) { const k = i * 4 + 3; if (p.data.aA[k] < NEVER) p.data.aA[k] -= d; p.dirtyLo = 0; p.dirtyHi = p.used - 1; }
    this.time = 0;
  }

  r(a = 0, b = 1) { return a + (b - a) * this.rnd(); }
  /** Scale a burst count by the preset density, rounding randomly so small counts still sometimes fire. */
  n(count) { return Math.floor(count * this.q.vfxDensity + this.rnd()); }

  // ------------------------------------------------------------------ slot writers

  /** A billboard in `pool` (glow or smoke). rgb: [r, g, b]; hdr multiplies it (> 1 blooms). shape 0 glow 1 spark 2 smoke 3 star 4 fire. */
  put(pool, x, y, z, vx, vy, vz, life, s0, s1, c, hdr, alpha, grav = 0, drag = 0.001, stretch = 0, shape = 0, delay = 0) {
    const i = pool.alloc();
    if (i < 0) return;
    const A = pool.data.aA, B = pool.data.aB, C = pool.data.aC, D = pool.data.aD, E = pool.data.aE, o = i * 4;
    A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = this.time + delay;
    B[o] = vx; B[o + 1] = vy; B[o + 2] = vz; B[o + 3] = life;
    C[o] = c[0] * hdr; C[o + 1] = c[1] * hdr; C[o + 2] = c[2] * hdr; C[o + 3] = alpha;
    D[o] = s0; D[o + 1] = s1; D[o + 2] = grav; D[o + 3] = drag;
    E[o] = stretch; E[o + 1] = shape; E[o + 2] = this.rnd(); E[o + 3] = 0;
  }

  /** A streak from a to b. speed 0 = a static beam for `life` s; speed > 0 = a bolt of length `tail` travelling a to b. */
  strip(ax, ay, az, bx, by, bz, life, width, speed, tail, grow, c, hdr, alpha, delay = 0) {
    const pool = this.streak, i = pool.alloc();
    if (i < 0) return;
    const A = pool.data.aA, B = pool.data.aB, C = pool.data.aC, D = pool.data.aD, o = i * 4;
    A[o] = ax; A[o + 1] = ay; A[o + 2] = az; A[o + 3] = this.time + delay;
    B[o] = bx; B[o + 1] = by; B[o + 2] = bz; B[o + 3] = life;
    C[o] = c[0] * hdr; C[o + 1] = c[1] * hdr; C[o + 2] = c[2] * hdr; C[o + 3] = alpha;
    D[o] = width; D[o + 1] = speed; D[o + 2] = tail; D[o + 3] = grow;
  }

  /** A flat quad lying on the plane with normal (nx, ny, nz). shape 0 ring (aux = band width) 1 telegraph disc 2 scorch decal. */
  plate(pool, x, y, z, nx, ny, nz, life, r0, r1, shape, aux, c, alpha, delay = 0) {
    const i = pool.alloc();
    if (i < 0) return;
    const A = pool.data.aA, B = pool.data.aB, C = pool.data.aC, D = pool.data.aD, o = i * 4;
    A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = this.time + delay;
    B[o] = nx; B[o + 1] = ny; B[o + 2] = nz; B[o + 3] = life;
    C[o] = c[0]; C[o + 1] = c[1]; C[o + 2] = c[2]; C[o + 3] = alpha;
    D[o] = r0; D[o + 1] = r1; D[o + 2] = shape; D[o + 3] = aux;
  }

  // ------------------------------------------------------------------ recipes: fire

  /** Muzzle flash at `p` ([x, y, z]): an inward glint (anticipation), then the star flash and a wisp of gun smoke. */
  muzzle(p, weapon, team) {
    const spec = FIRE[weapon] || FIRE.fallback, tf = teamFx(team);
    const core = rgb(tf.core), hot = rgb(tf.hot);
    const s = spec.flash;
    // Anticipation: a small bright point that collapses into the barrel while the flash builds.
    this.put(this.glow, p[0], p[1], p[2], 0, 0, 0, spec.charge + 0.02, s * 0.9, s * 0.12, core, 1.3, 0.9, 0, 0.001, 0, 0);
    this.put(this.glow, p[0], p[1], p[2], 0, 0, 0, 0.07 + s * 0.02, s * 0.5, s * 1.25, hot, 1.4, 1, 0, 0.001, 0, 3, spec.charge);
    this.put(this.glow, p[0], p[1], p[2], 0, 0, 0, 0.09, s * 0.7, s * 1.5, core, 1.2, 0.55, 0, 0.001, 0, 0, spec.charge);
    if (s >= 1 && this.q.vfxDensity > 0.4) this.put(this.smoke, p[0], p[1], p[2], 0, 0.5, 0, 0.55, s * 0.25, s * 0.9, rgb('#bcb6aa'), 1, 0.22, -0.4, 2, 0, 2, spec.charge);
  }

  /** Sparks thrown from the muzzle along the shot (called with the shot's tracer: the direction is known there). */
  muzzleSpray(a, b, weapon, team) {
    const spec = FIRE[weapon] || FIRE.fallback, tf = teamFx(team);
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
    if (len < 0.5) return;
    const ux = dx / len, uy = dy / len, uz = dz / len;
    const n = this.n(spec.sparks);
    for (let i = 0; i < n; i++) {
      const sp = this.r(5, 14);
      this.put(this.glow, a[0] + ux * 0.2, a[1] + uy * 0.2, a[2] + uz * 0.2,
        ux * sp + this.r(-2.4, 2.4), uy * sp + this.r(-1.6, 2.4), uz * sp + this.r(-2.4, 2.4),
        this.r(0.1, 0.24), 0.07, 0.01, rgb(i % 2 ? tf.accent : tf.hot), 1.5, 1, 9, 2.2, 1.3, 1, spec.charge);
    }
  }

  /** A shot from a to b: a travelling bolt (or a lingering beam for the rail) in the shooter's team colour. */
  tracer(a, b, weapon, team) {
    const spec = FIRE[weapon] || FIRE.fallback, bolt = spec.bolt;
    if (!bolt) return;
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
    if (len < 0.5) return;
    const base = WEAPONS[weapon]?.tracer || teamFx(team).core;
    const c = team === 0 || team === 1 ? mixRgb(base, teamFx(team).core, TRACER_TEAM_MIX) : rgb(base);
    const trails = this.q.vfxTrails;
    if (!(bolt.speed > 0)) {
      this.strip(a[0], a[1], a[2], b[0], b[1], b[2], bolt.life || 0.5, bolt.width, 0, 0, bolt.grow || 0, c, 1.6, 1, spec.charge);
      return;
    }
    const pellets = bolt.pellets || 1;
    const tail = bolt.tail * (0.65 + 0.2 * trails);
    for (let i = 0; i < pellets; i++) {
      const j = i === 0 ? 0 : bolt.spread * len;
      const bx = b[0] + this.r(-j, j), by = b[1] + this.r(-j, j), bz = b[2] + this.r(-j, j);
      const l = Math.hypot(bx - a[0], by - a[1], bz - a[2]);
      this.strip(a[0], a[1], a[2], bx, by, bz, (l + tail) / bolt.speed + 0.02, bolt.width, bolt.speed, tail, 0, c, 1.5, 1, spec.charge * 0.5);
    }
  }

  // ------------------------------------------------------------------ recipes: impacts

  /** Hit sparks, puff and scorch at p; `kind` ground | structure | flesh | alien | air; `from` the shooter ([x,y,z]) orients the decal. */
  impact(p, kind, from) {
    const def = IMPACT[kind] || IMPACT.air;
    // Surface normal: up on the ground, back toward the shooter on a wall or body.
    let nx = 0, ny = 1, nz = 0;
    if (kind !== 'ground' && from) {
      nx = from[0] - p[0]; ny = (from[1] - p[1]) * 0.3; nz = from[2] - p[2];
      const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    }
    this.put(this.glow, p[0], p[1], p[2], 0, 0, 0, 0.09, def.flash * 0.6, def.flash * 1.6, rgb(def.sparkColor), 1.7, 0.9, 0, 0.001, 0, 0);
    const n = this.n(def.spark), sc = rgb(def.sparkColor);
    for (let i = 0; i < n; i++) {
      const sp = def.speed * this.r(0.5, 1.4);
      this.put(this.glow, p[0], p[1], p[2], nx * sp + this.r(-1, 1) * sp * 0.7, ny * sp + this.r(0.2, 1) * sp * 0.8, nz * sp + this.r(-1, 1) * sp * 0.7,
        this.r(0.18, 0.45), 0.09, 0.015, sc, 1.4, 1, 14, 1.2, 1.2, 1);
    }
    const pn = this.n(def.puff);
    for (let i = 0; i < pn; i++) {
      this.put(this.smoke, p[0], p[1], p[2], nx * 0.8 + this.r(-0.6, 0.6), 0.5 + ny * 0.6, nz * 0.8 + this.r(-0.6, 0.6),
        this.r(0.45, 0.9), 0.18, this.r(0.7, 1.1), rgb(def.puffColor), 1, kind === 'ground' ? 0.5 : 0.4, -0.5, 2.2, 0, 2);
    }
    if (def.decal > 0 && this.q.vfxDecals > 0 && this.rnd() < def.decal) {
      const s = this.r(DECAL.size[0], DECAL.size[1]);
      this.plate(this.decal, p[0], p[1] + 0.02, p[2], nx, ny, nz, DECAL.life, s, s, 2, 0, rgb(DECAL.color), DECAL.alpha);
    }
  }

  /** Blast: flash, fireball, shockwave ring, debris, rising smoke and a scorch; `ground` is the terrain height under p. */
  explosion(p, size, color, ground, delay = 0) {
    const c = rgb(color || BLAST.fire.color), hotc = rgb(BLAST.fire.hot);
    this.put(this.glow, p[0], p[1], p[2], 0, 0, 0, BLAST.flash.life, size * 0.8, size * BLAST.flash.scale, hotc, BLAST.flash.hdr, 1, 0, 0.001, 0, 0, delay);
    this.put(this.glow, p[0], p[1], p[2], 0, 0, 0, BLAST.flash.life * 1.6, size * 0.6, size * 2.2, hotc, 1.6, 0.8, 0, 0.001, 0, 3, delay);
    const nf = this.n(BLAST.fire.count);
    for (let i = 0; i < nf; i++) {
      const a = this.r(0, 6.283), e = this.r(-0.2, 1), sp = size * BLAST.fire.speed * this.r(0.3, 1);
      this.put(this.glow, p[0], p[1], p[2], Math.cos(a) * sp * (1 - e * 0.4), sp * e * 0.9 + 1, Math.sin(a) * sp * (1 - e * 0.4),
        this.r(BLAST.fire.life[0], BLAST.fire.life[1]), size * BLAST.fire.scale[0], size * BLAST.fire.scale[1] * this.r(0.8, 1.3), c, 1.15, 0.9, -2, 3, 0, 4, delay);
    }
    const nd = this.n(BLAST.debris.count);
    for (let i = 0; i < nd; i++) {
      const a = this.r(0, 6.283), up = this.r(0.25, 1), sp = this.r(BLAST.debris.speed[0], BLAST.debris.speed[1]) * (0.6 + size * 0.1);
      this.put(this.glow, p[0], p[1], p[2], Math.cos(a) * sp * (1 - up * 0.5), sp * up, Math.sin(a) * sp * (1 - up * 0.5),
        this.r(BLAST.debris.life[0], BLAST.debris.life[1]), BLAST.debris.size, 0.02, rgb(i % 3 ? BLAST.debris.color : '#fff0c0'), 1.5, 1, BLAST.debris.gravity, 0.3, 1.5, 1, delay);
    }
    const ns = this.n(BLAST.smoke.count);
    for (let i = 0; i < ns; i++) {
      const a = this.r(0, 6.283), sp = size * this.r(0.1, 0.5);
      this.put(this.smoke, p[0], p[1] + size * 0.2, p[2], Math.cos(a) * sp, BLAST.smoke.rise * this.r(0.7, 1.4), Math.sin(a) * sp,
        this.r(BLAST.smoke.life[0], BLAST.smoke.life[1]), size * BLAST.smoke.scale[0], size * BLAST.smoke.scale[1] * 1.6, rgb(BLAST.smoke.color), 1, 0.55, -0.2, 1.4, 0, 2, delay + 0.05);
    }
    const gy = ground !== undefined && p[1] - ground < size * 2 ? ground : p[1];
    const R = BLAST.ring;
    this.plate(this.ring, p[0], gy + 0.1, p[2], 0, 1, 0, R.life, size * R.from, size * R.to, 0, R.width, rgb(R.color), R.alpha, delay);
    if (this.q.vfxDensity >= 0.8) this.plate(this.ring, p[0], gy + 0.12, p[2], 0, 1, 0, R.life * 1.5, size * R.from * 0.5, size * R.to * 0.65, 0, 0.3, c, 0.4, delay + 0.05);
    if (gy === ground) this.plate(this.decal, p[0], gy + 0.03, p[2], 0, 1, 0, BLAST.scorch.life, size * BLAST.scorch.scale, size * BLAST.scorch.scale, 2, 0, rgb(DECAL.color), 0.7, delay + 0.03);
  }

  /** A ground slam of radius r (Tyrant): a fast shockwave, a dust ring and flung debris. No fire. */
  slam(x, y, z, r) {
    this.plate(this.ring, x, y + 0.12, z, 0, 1, 0, 0.55, r * 0.15, r, 0, 0.14, rgb('#ffd9a0'), 0.9);
    this.plate(this.ring, x, y + 0.14, z, 0, 1, 0, 0.4, r * 0.1, r * 0.6, 0, 0.2, rgb('#ff6a3a'), 0.7, 0.04);
    this.plate(this.decal, x, y + 0.04, z, 0, 1, 0, BLAST.scorch.life, r * 0.5, r * 0.5, 2, 0, rgb(DECAL.color), 0.6, 0.05);
    const nd = this.n(18);
    for (let i = 0; i < nd; i++) {
      const a = (i / Math.max(1, nd)) * 6.283 + this.r(0, 0.3), sp = r * this.r(1.0, 1.9);
      this.put(this.smoke, x + Math.cos(a) * r * 0.2, y + 0.3, z + Math.sin(a) * r * 0.2, Math.cos(a) * sp, this.r(0.4, 1.4), Math.sin(a) * sp, this.r(0.7, 1.3), 0.8, 2.6, rgb('#8c7e68'), 1, 0.5, -0.3, 2.4, 0, 2);
    }
    const ns = this.n(14);
    for (let i = 0; i < ns; i++) {
      const a = this.r(0, 6.283), sp = this.r(5, 14);
      this.put(this.glow, x, y + 0.4, z, Math.cos(a) * sp, this.r(5, 13), Math.sin(a) * sp, this.r(0.5, 1.1), 0.16, 0.02, rgb(i % 2 ? '#ffc060' : '#ff7a3a'), 1.4, 1, 24, 0.4, 1.4, 1);
    }
  }

  /** A generic soft flash (replaces the old per-call sprite): colour hex, diameter m, life s, growth factor. */
  flare(p, color, size, life, grow = 0, hdr = 1.4) {
    this.put(this.glow, p[0], p[1], p[2], 0, 0, 0, life, size, size * (1 + grow), rgb(color), hdr, 1, 0, 0.001, 0, 0);
  }

  /** A static beam a to b for `life` s (mender, blink streak, orbital marker). */
  beam(a, b, color, life = 0.22, width = 0.05, grow = 0, hdr = 1.3, alpha = 1) {
    this.strip(a[0], a[1], a[2], b[0], b[1], b[2], life, width, 0, 0, grow, rgb(color), hdr, alpha);
  }

  /** A ground ring that expands from r0 to r1 in `life` s (shockwaves, ability pulses). */
  pulse(x, y, z, r0, r1, life, color, alpha = 0.9, band = 0.16, delay = 0) {
    this.plate(this.ring, x, y, z, 0, 1, 0, life, r0, r1, 0, band, rgb(color), alpha, delay);
  }

  // ------------------------------------------------------------------ recipes: melee, abilities, tells

  /** A melee hit: a spark fan, a flash and (heavy) a small shockwave. Colour is the weapon's team-mixed colour. */
  slashHit(p, dirYaw, heavy, color) {
    const c = asRgb(color), hot = rgb(SWING.hot);
    this.put(this.glow, p[0], p[1], p[2], 0, 0, 0, 0.12, 0.4, heavy ? SWING.hitFlash.heavy : SWING.hitFlash.light, hot, 1.7, 1, 0, 0.001, 0, 3);
    const n = this.n(heavy ? SWING.heavySparks : SWING.sparks);
    for (let i = 0; i < n; i++) {
      const a = dirYaw + this.r(-1.1, 1.1), sp = this.r(4, heavy ? 12 : 9);
      this.put(this.glow, p[0], p[1], p[2], Math.sin(a) * sp, this.r(0.5, 4), Math.cos(a) * sp, this.r(0.15, 0.4), 0.09, 0.01, i % 2 ? c : hot, 1.5, 1, 12, 2.4, 1.3, 1);
    }
    if (heavy) this.plate(this.ring, p[0], p[1] - 0.8, p[2], 0, 1, 0, 0.3, 0.3, 2.6, 0, 0.2, c, 0.6);
  }

  /** Blade on a guard at p: a star flash, a fan of long hot sparks back toward the attacker (dirYaw) and a ring standing in the guard's plane. */
  clash(p, dirYaw, strong, color) {
    const c = asRgb(color), hot = rgb(SWING.hot), K = strong ? CLASH.strong : CLASH.soft, dx = Math.sin(dirYaw), dz = Math.cos(dirYaw);
    this.put(this.glow, p[0], p[1], p[2], 0, 0, 0, K.flashFor, K.flash * 0.4, K.flash, hot, 1.8, 1, 0, 0.001, 0, 3);
    for (let i = 0, n = this.n(K.sparks); i < n; i++) {
      const a = dirYaw + this.r(-1, 1) * CLASH.spread, sp = this.r(K.speed[0], K.speed[1]);
      this.put(this.glow, p[0], p[1], p[2], Math.sin(a) * sp, this.r(-1.5, 5), Math.cos(a) * sp, this.r(0.2, 0.55), 0.06, 0.012, i % 3 ? rgb(CLASH.ember) : hot, 1.7, 1, 13, 1.6, 2.6, 1);
    }
    if (strong) this.plate(this.ring, p[0], p[1], p[2], dx, 0, dz, 0.22, 0.15, CLASH.ring, 0, 0.22, c, 0.8);
  }

  /** A cut that landed at p: a slit of light along the blade's path (`along`: unit vector) and sparks thrown the way the blade went. */
  cut(p, along, heavy, color) {
    const c = asRgb(color), hot = rgb(SWING.hot), L = heavy ? CLASH.slit.heavy : CLASH.slit.light, [x, y, z] = along;
    this.strip(p[0] - x * L, p[1] - y * L, p[2] - z * L, p[0] + x * L, p[1] + y * L, p[2] + z * L, 0.13, heavy ? 0.09 : 0.055, 0, 0, -0.7, hot, 1.8, 1);
    this.put(this.glow, p[0], p[1], p[2], 0, 0, 0, 0.1, 0.3, heavy ? 1.3 : 0.8, c, 1.4, 0.8, 0, 0.001, 0, 0);
    for (let i = 0, n = this.n(heavy ? 16 : 10); i < n; i++) {
      const sp = this.r(3, heavy ? 11 : 8);
      this.put(this.glow, p[0], p[1], p[2], x * sp + this.r(-1.6, 1.6), y * sp + this.r(0, 2.6), z * sp + this.r(-1.6, 1.6), this.r(0.2, 0.5), 0.06, 0.012, i % 2 ? rgb(CLASH.ember) : c, 1.5, 1, 13, 1.8, 2.2, 1);
    }
  }

  /** Sparks shed along a swing's tip path (trails preset > 0). */
  slashTrail(p, dirYaw, color) {
    if (this.q.vfxTrails <= 0) return;
    const c = asRgb(color), n = this.n(3 * this.q.vfxTrails);
    for (let i = 0; i < n; i++) {
      const a = dirYaw + this.r(-1.4, 1.4), sp = this.r(1, 3.5);
      this.put(this.glow, p[0], p[1] + this.r(-0.2, 0.3), p[2], Math.sin(a) * sp, this.r(0, 1.5), Math.cos(a) * sp, this.r(0.2, 0.45), 0.07, 0.01, c, 1.4, 1, 5, 2.5, 0, 1);
    }
  }

  /** A dash path a to b: a fading streak and a glint scatter along it (more with the trails preset). */
  dash(a, b, color) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
    if (len < 0.5) return;
    this.strip(a[0], a[1] + 0.9, a[2], b[0], b[1] + 0.9, b[2], 0.25, 0.28, 0, 0, -0.5, rgb(color), 1.3, 0.9);
    this.flare([a[0], a[1] + 0.9, a[2]], color, 2, 0.2, 0.5);
    this.slashHit([b[0], b[1] + 0.2, b[2]], Math.atan2(dx, dz), false, color);
    const n = this.n(len * 0.7 * this.q.vfxTrails);
    for (let i = 0; i < n; i++) {
      const t = this.rnd();
      this.put(this.glow, a[0] + dx * t, a[1] + 0.9 + dy * t + this.r(-0.5, 0.5), a[2] + dz * t, this.r(-1, 1), this.r(0, 1.5), this.r(-1, 1), this.r(0.2, 0.5), 0.14, 0.01, rgb(color), 1.3, 0.9, 1, 1.5, 0, 0);
    }
  }

  /** Green and white motes rising off p (a chest point), and a faint ground ring. */
  heal(p, ground) {
    const n = this.n(HEAL.motes);
    for (let i = 0; i < n; i++) {
      const a = this.r(0, 6.283), rr = this.r(0.1, 0.55);
      this.put(this.glow, p[0] + Math.cos(a) * rr, p[1] - 0.6 + this.r(0, 0.6), p[2] + Math.sin(a) * rr, this.r(-0.2, 0.2), this.r(HEAL.rise[0], HEAL.rise[1]), this.r(-0.2, 0.2),
        this.r(HEAL.life[0], HEAL.life[1]), this.r(0.22, 0.34), 0.04, rgb(i % 3 ? HEAL.color : HEAL.white), 1.3, 0.95, 0, 0.7, 0, 0, this.r(0, 0.25));
    }
    const gy = ground ?? p[1] - 1.2;
    this.pulse(p[0], gy + 0.08, p[2], 0.2, HEAL.ring, 0.55, HEAL.color, 0.5, 0.2);
  }

  /** A stun: an amber ring at head height and a halo of glints thrown outward. */
  stun(p) {
    this.pulse(p[0], p[1] + 0.4, p[2], 0.2, STUN.ring, 0.35, STUN.color, 0.85, 0.2);
    const n = this.n(STUN.glints);
    for (let i = 0; i < n; i++) {
      const a = (i / Math.max(1, n)) * 6.283 + this.r(0, 0.4);
      this.put(this.glow, p[0], p[1] + 0.4, p[2], Math.cos(a) * 3.4, this.r(0, 1.2), Math.sin(a) * 3.4, 0.4, 0.14, 0.02, rgb(STUN.color), 1.5, 1, 0, 5, 1, 1);
    }
  }

  /** A telegraph (readability rule 5): a ground disc that fills to the rim over `dur` s, a rising glow and inward glints. */
  telegraph(x, y, z, radius, dur, color) {
    const c = rgb(color || TELEGRAPH.color);
    this.plate(this.ring, x, y + TELEGRAPH.lift, z, 0, 1, 0, dur, radius, radius, 1, 0, c, TELEGRAPH.alpha);
    this.strip(x, y, z, x, y + radius * 0.8, z, dur, radius * 0.1, 0, 0, 1.5, rgb(TELEGRAPH.edge), 1.1, 0.3);
    const n = this.n(TELEGRAPH.glints);
    for (let i = 0; i < n; i++) {
      const a = (i / Math.max(1, n)) * 6.283 + this.r(0, 0.4), r0 = radius * this.r(0.8, 1);
      this.put(this.glow, x + Math.cos(a) * r0, y + 0.3, z + Math.sin(a) * r0, -Math.cos(a) * r0 / dur, this.r(0.3, 2), -Math.sin(a) * r0 / dur,
        dur, 0.28, 0.05, rgb(TELEGRAPH.glintColor), 1.4, 0.9, 0, 0.001, 0, 0, this.r(0, dur * 0.2));
    }
  }

  /** One puff of damage smoke (and fire when `fire`) from a structure at p; `scale` grows the puffs with the structure's size. */
  damage(p, fire, scale = 1) {
    const D = STRUCTURE_DAMAGE;
    this.put(this.smoke, p[0] + this.r(-0.8, 0.8), p[1], p[2] + this.r(-0.8, 0.8), this.r(-0.4, 0.4), this.r(D.riseSpeed[0], D.riseSpeed[1]), this.r(-0.4, 0.4),
      this.r(2, 3.4), 0.4 * scale, this.r(1.2, 1.9) * scale, rgb(D.smokeColor), 1, fire ? 0.38 : 0.28, -0.1, 0.8, 0, 2);
    if (fire) {
      this.put(this.glow, p[0] + this.r(-0.6, 0.6), p[1] - 0.2, p[2] + this.r(-0.6, 0.6), this.r(-0.3, 0.3), this.r(1.2, 2.6), this.r(-0.3, 0.3),
        this.r(0.6, 1.2), 2.4 * scale, 0.6 * scale, rgb(D.fireColor), 1.6, 1, -1.5, 1.5, 0, 4);
      if (this.rnd() < 0.5) this.put(this.glow, p[0], p[1], p[2], this.r(-1.5, 1.5), this.r(2, 5), this.r(-1.5, 1.5), this.r(0.5, 1), 0.07, 0.01, rgb('#ffc060'), 1.5, 1, 6, 0.6, 1.2, 1);
    }
  }

  /** Rocket or shell exhaust: a smoke puff and a hot ember at p, thrown back along -dir. */
  exhaust(p, vx, vy, vz, color) {
    const l = Math.hypot(vx, vy, vz) || 1, bx = -vx / l, by = -vy / l, bz = -vz / l;
    this.put(this.smoke, p[0] + bx * 0.5, p[1] + by * 0.5, p[2] + bz * 0.5, this.r(-0.3, 0.3), this.r(0.1, 0.5), this.r(-0.3, 0.3), 0.9, 0.35, 1.3, rgb('#a9a396'), 1, 0.3, -0.2, 1.5, 0, 2);
    this.put(this.glow, p[0] + bx * 0.6, p[1] + by * 0.6, p[2] + bz * 0.6, bx * 2, by * 2, bz * 2, 0.22, 0.4, 0.05, rgb(color || '#ffb060'), 1.5, 1, 0, 3, 0, 4);
  }
}
