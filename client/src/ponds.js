// Ponds: visual-only water in low basins found from the seed (ponds-find.js). One merged mesh, one draw call. The bed shows
// through and is lost with depth (absorption along the bent line of sight), waves come from a tiling slope map that flattens
// with distance, and the surface mirrors the banks by a short march through the depth buffer (pondMarch steps) with the
// clouded sky and a dark treeline where the screen has no answer. Low skips the see-through and the march.
// Nothing in shared/ reads this: the ground under the water stays walkable.

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Fn, If, Loop, Break, abs, attribute, cameraFar, cameraNear, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, dot, exp, float, int, max, min, mix, normalize,
  perspectiveDepthToViewZ, positionView, positionWorld, pow, reflect, screenCoordinate, screenUV, smoothstep, texture, uniform, vec2, vec3, vec4, viewportDepthTexture, viewportMipTexture, viewportSharedTexture,
} from 'three/tsl';
import { PONDS as P } from './ponds-data.js';
import { besideWater, findPonds, nearPond } from './ponds-find.js';
import { LOOK } from './look-data.js';
import { SUN_DIR, skyWithClouds } from './sky.js';
import { getQuality } from './quality.js';
import { PROPS } from './props-data.js';
import { hash2, mulberry32 } from '../../shared/terrain.js';
import { vegMaterial, surfaceMaterial, tuftGeometry, rockGeometry, merge, place, prep, col } from './props.js';
import { FOREST } from './forest-data.js';
import { ForestKit, onForestKit } from './forest-kit.js';
import { pickWeighted, valueNoise } from './vegetation-logic.js';
import { groundNoise } from './terrain-material.js';

const c3 = (hex) => { const c = new THREE.Color(hex); return vec3(c.r, c.g, c.b); };

/** A tiling map of small wind waves: slope x and y in RG, summed from `n` random waves that fit the tile. */
export function waveTexture(size = 256, n = 64) {
  const rnd = mulberry32(0x3a7e), waves = [];
  for (let i = 0; i < n; i++) {
    const k = 2 + Math.floor(rnd() ** 1.7 * 22), a = (rnd() - 0.5) * 2.4;     // mostly downwind
    const kx = Math.round(Math.cos(a) * k), ky = Math.round(Math.sin(a) * k), l = Math.hypot(kx, ky);
    if (l) waves.push([kx, ky, rnd() * 6.2832, l ** -0.35]);
  }
  const f = new Float32Array(size * size * 2);
  let most = 0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let sx = 0, sy = 0;
    for (const [kx, ky, p, a] of waves) {
      const w = Math.sin((x * kx + y * ky) / size * 6.2832 + p), l = Math.hypot(kx, ky);
      sx += w * a * kx / l; sy += w * a * ky / l;
    }
    const i = (y * size + x) * 2;
    f[i] = sx; f[i + 1] = sy;
    most = Math.max(most, Math.abs(sx), Math.abs(sy));
  }
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) data.set([(f[i * 2] / most * 0.5 + 0.5) * 255, (f[i * 2 + 1] / most * 0.5 + 0.5) * 255, 0, 255], i * 4);
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** `march`: steps of the screen-space reflection; `clear`: the bed shows through (needs the scene behind the water). */
function waterMaterial(waves, { march = 0, clear = true } = {}) {
  const L = P.look, W = L.wave;
  const uTime = uniform(0), uRipple = uniform(1);
  const sun = vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z);
  const mat = new MeshBasicNodeMaterial({ transparent: true, depthWrite: true, side: THREE.FrontSide });
  mat.userData.uniforms = { uTime, uRipple };
  const depth = max(attribute('aDepth', 'float'), 0.0);

  const water = Fn(() => {
    const toEye = cameraPosition.sub(positionWorld), dist = toEye.length().toVar(), V = toEye.div(dist).toVar();
    const wp = positionWorld.xz;
    // Two layers of waves drift across each other; gusts leave calm streaks between them.
    const a = texture(waves, wp.mul(W.scale[0]).add(vec2(uTime.mul(W.speed[0]), uTime.mul(W.speed[0] * 0.35)))).rg;
    const b = texture(waves, vec2(wp.x.mul(0.8).sub(wp.y.mul(0.6)), wp.x.mul(0.6).add(wp.y.mul(0.8))).mul(W.scale[1]).sub(vec2(uTime.mul(W.speed[1] * 0.3), uTime.mul(W.speed[1])))).rg;
    const gust = mix(W.calm, 1.0, smoothstep(0.3, 0.7, groundNoise(wp.mul(W.calmScale).add(uTime.mul(0.03)))));
    const far = smoothstep(W.far[0], W.far[1], dist);
    const slope = a.add(b).sub(1.0).mul(W.slope * 2).mul(gust).mul(uRipple).mul(mix(1.0, 0.3, far)).mul(smoothstep(0.0, 0.3, depth).mul(0.5).add(0.5)).toVar();
    const N = normalize(vec3(slope.x.negate(), 1.0, slope.y.negate())).toVar();
    const nv = clamp(dot(N, V), 0.02, 1.0);
    const fresnel = float(L.f0).add(pow(float(1.0).sub(nv), L.grazing).mul(1.0 - L.f0)).toVar();

    // What the surface mirrors.
    const R = reflect(V.negate(), N).toVar();
    R.y.assign(max(abs(R.y), 0.015));
    R.assign(normalize(R));
    const sky = skyWithClouds(R).color;
    const crest = mix(L.trees.height[0], L.trees.height[1], groundNoise(vec2(R.x.div(R.z.add(1.7)).mul(14.0), 3.0)).mul(0.6).add(groundNoise(vec2(R.x.sub(R.z).mul(38.0), 9.0)).mul(0.4)));
    const mirror = mix(mix(c3(L.trees.color), c3(LOOK.fog.color).mul(0.5), 0.25), sky, smoothstep(crest.sub(0.03), crest.add(0.03), R.y)).toVar();
    if (march > 0) {
      const from = positionView.add(cameraViewMatrix.mul(vec4(0, 0.03, 0, 0)).xyz), dir = normalize(cameraViewMatrix.mul(vec4(R, 0.0)).xyz).toVar();
      const jitter = groundNoise(screenCoordinate.xy.mul(0.77)).toVar(), last = float(0.0).toVar(), found = float(0.0).toVar(), hit = vec2(0.0).toVar();
      const project = (p) => { const q = cameraProjectionMatrix.mul(vec4(p, 1.0)); const n = q.xy.div(q.w).mul(0.5).add(0.5); return vec2(n.x, float(1.0).sub(n.y)); };
      const gap = (p, u) => perspectiveDepthToViewZ(viewportDepthTexture(u).r, cameraNear, cameraFar).sub(p.z);   // > 0: the point is behind what the screen shows
      Loop({ start: int(0), end: int(march) }, ({ i }) => {
        const t = pow(float(i).add(jitter.mul(0.5)).add(0.3).div(march), 2.0).mul(L.march.length).add(0.15).toVar();
        const p = from.add(dir.mul(t)).toVar();
        If(p.z.greaterThan(-0.2), () => { found.assign(0.0); Break(); });
        const u = project(p).toVar();
        If(u.x.lessThan(0.0).or(u.x.greaterThan(1.0)).or(u.y.lessThan(0.0)).or(u.y.greaterThan(1.0)), () => Break());
        // A ray that meets nothing shows what the screen shows where it ends (sky through the leaves): one source for all, no speckle.
        hit.assign(u);
        found.assign(1.0);
        const g = gap(p, u).toVar();
        If(g.greaterThan(0.0).and(g.lessThan(t.sub(last).add(L.march.thick))), () => {
          // Close in between the last free point and this one.
          const lo = last.toVar(), hi = t.toVar();
          for (let k = 0; k < 5; k++) {
            const m = lo.add(hi).mul(0.5).toVar(), q = from.add(dir.mul(m)).toVar();
            If(gap(q, project(q)).greaterThan(0.0), () => { hi.assign(m); }).Else(() => { lo.assign(m); });
          }
          hit.assign(project(from.add(dir.mul(hi))));
          Break();
        });
        last.assign(t);
      });
      const edge = smoothstep(0.0, 0.08, hit.x).mul(smoothstep(1.0, 0.92, hit.x)).mul(smoothstep(0.0, 0.08, hit.y)).mul(smoothstep(1.0, 0.97, hit.y));
      mirror.assign(mix(mirror, min(viewportMipTexture(hit, L.march.blur).rgb, vec3(4.0)), found.mul(edge)));
    }

    // Under the surface.
    const path = depth.div(max(V.y, 0.0).mul(0.72).add(0.28)).toVar();       // the line of sight bends down into the water
    const body = c3(L.scatter).mul(float(1.0).sub(exp(path.mul(-L.murk * 1.6)))).toVar();
    if (clear) {
      const u = screenUV.add(slope.mul(vec2(1.0, -1.0)).mul(L.refract / 0.1).mul(smoothstep(0.0, 0.7, depth)).div(max(dist.mul(0.22), 1.0)));
      const light = exp(vec3(...L.absorb).mul(path.add(depth)).negate());
      body.addAssign(viewportSharedTexture(u).rgb.mul(light));
    }

    const power = mix(L.glint.near, L.glint.far, far);
    const glint = pow(max(dot(R, sun), 0.0), power).mul(L.glint.strength);
    const col = mix(body, mirror.mul(L.gloss), fresnel).add(c3(LOOK.sky.sunColor).mul(glint).mul(fresnel.mul(4.0).add(0.15)));
    const edge = smoothstep(0.0, L.shore, depth);
    return vec4(col, clear ? edge : edge.mul(clamp(fresnel.add(float(1.0).sub(exp(path.mul(-1.1)))), 0.0, 1.0)));
  })();
  mat.colorNode = water.rgb;
  mat.opacityNode = water.a;
  return mat;
}

/** One reed clump: tapered blades plus two cattail heads (double-sided, vertex colours, 1 m at scale 1 = ~1.5 m tall). */
function reedGeometry() {
  const R = PROPS.pondEdge.reed;
  const blades = tuftGeometry({ blades: 10, radius: 0.3, height: 1.5, width: 0.03, seed: 9, root: '#3f5a26', mid: R.stem, tip: R.tip });
  const heads = [[0.06, 1.35, 0.04, 0.12], [-0.1, 1.15, -0.05, 0.1]].map(([x, y, z, h]) => {
    const g = new THREE.CylinderGeometry(0.035, 0.035, h, 5).translate(x, y, z).toNonIndexed();
    g.deleteAttribute('uv');
    const c = col(R.head), a = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  });
  return merge([blades, ...heads]);
}

export class Ponds {
  constructor(scene, terrain) {
    this.scene = scene;
    this.terrain = terrain;
    this.list = findPonds(terrain);
    this.waves = waveTexture();
    this.mat = null;
    this.time = 0;
    this.mesh = null;
    this.step = 0;
    onForestKit((kit) => { this.kit = kit; if (this.gone) return; if (this.edge) { this.scene.remove(this.edge.group); this.edge = null; } this.setEdge(getQuality()); });
    this.edge = null;     // { reeds, rocks, nReeds, nRocks }: instanced reeds and rocks on the banks (built lazily)
    this.setDetail();
  }

  /** True when a point is in or next to the water (the trees use it to keep trunks out of ponds). */
  near(x, z, margin = P.margin) { return nearPond(this.list, this.terrain, x, z, margin); }

  /** Rebuilds the mesh at the preset's grid step (pondStep m; 0 hides the ponds) and sets the ripple strength. */
  setDetail(preset = getQuality()) {
    const look = `${preset.pondMarch}|${preset.post}`;
    if (look !== this.look) {
      this.look = look;
      this.mat?.dispose();
      this.mat = waterMaterial(this.waves, { march: preset.post === 'off' ? 0 : preset.pondMarch, clear: preset.post !== 'off' });
      if (this.mesh) this.mesh.material = this.mat;
    }
    this.mat.userData.uniforms.uRipple.value = preset.pondRipple;
    this.setEdge(preset);
    if (preset.pondStep === this.step && (this.mesh || !this.list.length)) return;
    this.step = preset.pondStep;
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh = null; }
    if (!this.step || !this.list.length) return;
    this.mesh = this.build(this.step);
    this.scene.add(this.mesh);
  }

  build(step) {
    const t = this.terrain;
    const pos = [], depth = [], idx = [];
    for (const p of this.list) {
      const [x0, z0, x1, z1] = p.bbox;
      const nx = Math.ceil((x1 - x0) / step) + 1, nz = Math.ceil((z1 - z0) / step) + 1;
      const base = pos.length / 3, wet = besideWater(p, 4);
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i < nx; i++) {
          const x = x0 + i * step, z = z0 + j * step;
          pos.push(x, p.level, z);
          depth.push(wet(x, z) ? p.level - t.heightAt(x, z) : -1);
        }
      }
      for (let j = 0; j < nz - 1; j++) {
        for (let i = 0; i < nx - 1; i++) {
          const a = base + j * nx + i, b = a + 1, c = a + nx, d = c + 1;
          if (depth[a] <= 0 && depth[b] <= 0 && depth[c] <= 0 && depth[d] <= 0) continue;
          idx.push(a, c, b, b, c, d);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, this.mat);
    mesh.renderOrder = 1;
    mesh.frustumCulled = true;
    return mesh;
  }

  /**
   * Reeds and rocks along the banks: candidates come from a hashed grid over each pond (deterministic from the seed and
   * the pond list), each with a rank; the preset's pondReeds keeps the first share (pondReeds / the largest preset's).
   */
  setEdge(preset) {
    const share = Math.min(1, (preset.pondReeds || 0) / 1.5);
    this.edgePreset = preset;
    this.edgeOn = this.list.length > 0 && share > 0;
    if (!this.edgeOn) { if (this.edge) this.edge.group.visible = false; return; }
    if (!this.edge) this.edge = this.buildEdge();
    this.edge.group.visible = true;
    for (const [mesh, n] of this.edge.meshes) if (mesh.isInstancedMesh) mesh.count = Math.floor(n * share);
    this.reedShare = share;
    this.reedsAt = null;
    for (const [mesh] of this.edge.meshes) mesh.castShadow = !!preset.shadows && !mesh.geometry.isInstancedBufferGeometry;   // thin blades would only shade themselves
  }

  buildEdge() {
    const E = PROPS.pondEdge, t = this.terrain, seed = (t.seed ^ E.seedSalt) | 0;
    const reeds = [], rocks = [];
    const cell = this.kit ? E.cell : 1.6;
    for (const [pi, p] of this.list.entries()) {
      const [x0, z0, x1, z1] = p.bbox;
      const beside = besideWater(p, 7);
      const gx0 = Math.floor((x0 - 6) / cell), gx1 = Math.ceil((x1 + 6) / cell), gz0 = Math.floor((z0 - 6) / cell), gz1 = Math.ceil((z1 + 6) / cell);
      for (let gz = gz0; gz <= gz1; gz++) {
        for (let gx = gx0; gx <= gx1; gx++) {
          const k = hash2(gx, gz, seed + pi * 31);
          const x = (gx + hash2(gx, gz, seed + 1)) * cell, z = (gz + hash2(gx, gz, seed + 2)) * cell;
          if (!beside(x, z)) continue;
          const h = t.heightAt(x, z), wet = p.level - h;      // > 0 in the water, < 0 on the bank
          if (wet > 0.55 || wet < -E.ring[1] * 0.55) continue;
          // Bank slope: how quickly the ground rises, to keep reeds on gentle shores.
          const bank = 1 - Math.min(1, Math.max(0, (-wet) / (E.ring[1] * 0.55)));
          // Real reeds stand in dense beds with open shore between them.
          const bed = this.kit ? Math.min(1, Math.max(0, (valueNoise(x * E.bed.scale, z * E.bed.scale, seed) - E.bed.from) / 0.12)) : 1;
          if (this.kit && wet > -0.35 && wet < 0.5) { if (k < E.bed.chance * bed) reeds.push({ x, y: h - 0.05, z, s: (0.7 + hash2(gx, gz, seed + 3) * 0.5) * (0.65 + 0.35 * bed), rot: hash2(gx, gz, seed + 4) * 6.28, rank: hash2(gx, gz, seed + 5), t: hash2(gx, gz, seed + 6) }); else if (k > 0.965 && wet < 0.15) rocks.push({ x, y: h - 0.1, z, s: 0.25 + hash2(gx, gz, seed + 7) ** 2 * 1.3, rot: hash2(gx, gz, seed + 8) * 6.28, rank: hash2(gx, gz, seed + 9), t: hash2(gx, gz, seed + 10) }); continue; }
          if (this.kit) continue;
          if (wet < 0.1 && k < 0.5 * bank) {
            reeds.push({ x, y: h - 0.05, z, s: 0.7 + hash2(gx, gz, seed + 3) * 0.7, rot: hash2(gx, gz, seed + 4) * 6.28, rank: hash2(gx, gz, seed + 5), t: hash2(gx, gz, seed + 6) });
          } else if (wet > 0.1 && wet < 0.5 && k < 0.14) {
            reeds.push({ x, y: h - 0.05, z, s: 0.6 + hash2(gx, gz, seed + 3) * 0.5, rot: hash2(gx, gz, seed + 4) * 6.28, rank: hash2(gx, gz, seed + 5), t: hash2(gx, gz, seed + 6) });
          } else if (wet < 0.05 && wet > -1.4 && k > 0.93) {
            rocks.push({ x, y: h - 0.1, z, s: 0.5 + hash2(gx, gz, seed + 7) * 1.1, rot: hash2(gx, gz, seed + 8) * 6.28, rank: hash2(gx, gz, seed + 9), t: hash2(gx, gz, seed + 10) });
          }
        }
      }
    }
    const make = (items, geo, mat, name) => {
      items.sort((a, b) => a.rank - b.rank);   // the first N are the ones a lower preset keeps
      const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pv = new THREE.Vector3(), sv = new THREE.Vector3(), c = new THREE.Color();
      items.forEach((it, i) => {
        q.setFromEuler(e.set(0, it.rot, 0));
        m.compose(pv.set(it.x, it.y, it.z), q, sv.set(it.s, it.s * (0.9 + it.t * 0.3), it.s));
        mesh.setMatrixAt(i, m);
        const b = 0.88 + it.t * 0.24;
        mesh.setColorAt(i, c.setRGB(b, b, b));
      });
      mesh.count = items.length;
      mesh.computeBoundingSphere();
      mesh.name = name;
      return mesh;
    };
    const group = new THREE.Group(), meshes = [];
    group.name = 'pond-edge';
    if (this.kit) {
      const U = FOREST.under, E2 = E.near;
      if (!this.reedMats) {
        this.view = ForestKit.view();
        const u = [0, E2.full, E2.end].map((v) => uniform(v));
        this.reedMats = [0, 1].map((i) => this.kit.nearMaterial(this.view, u[i], u[i + 1], { detail: false, bush: true, map: this.kit.tex.under, gain: U.gain * 0.8, overWater: true }));
      }
      this.reeds = reeds.map((r) => { const b = 0.6 + r.t * 0.25; return { ...r, plant: U.reeds[pickWeighted(U.reeds, r.t)].name, b, lean: (r.rank - 0.5) * 0.25, lean2: (r.t - 0.5) * 0.25 }; });
      this.reedMeshes = new Map();
      for (const { name } of U.reeds) for (const lod of [0, 1]) {
        const mesh = this.kit.mesh(name, lod, this.reedMats[lod], E2.capacity);
        mesh.renderOrder = 2;
        this.reedMeshes.set(`${name}.${lod}`, mesh);
        meshes.push([mesh, 0]);
      }
      this.reedsAt = null;
      U.boulders.forEach((e, i) => {
        const items = rocks.filter((r) => pickWeighted(U.boulders, r.t) === i), { geometry, material } = this.kit.rock(e.name, 1);
        meshes.push([make(items.map((r) => ({ ...r, y: r.y - r.s * 0.09, s: r.s * 0.55 })), geometry, material, `pond-rocks-${i}`), items.length]);
      });
    } else {
      this.reedMat = vegMaterial({ amount: 0.14, speed: 1.2 });
      this.rockMat = surfaceMaterial({ roughness: 1 });
      meshes.push([make(reeds, reedGeometry(), this.reedMat, 'pond-reeds'), reeds.length]);
      meshes.push([make(rocks, rockGeometry(0.7, 29, { detail: 1, squash: 0.6, moss: 0.5 }), this.rockMat, 'pond-rocks'), rocks.length]);
    }
    for (const [m] of meshes) { m.receiveShadow = true; group.add(m); }
    this.scene.add(group);
    return { group, meshes };
  }

  dispose() {
    this.gone = true;
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); }
    if (this.edge) this.scene.remove(this.edge.group);
    this.mat.dispose(); for (const m of this.reedMats ?? []) m.dispose(); this.waves.dispose();
  }

  /** The scanned reeds near the eye, in two levels of detail (refilled as it moves). */
  fillReeds(eye, time) {
    ForestKit.stepView(this.view, time);
    const N = PROPS.pondEdge.near;
    if (this.reedsAt && this.reedsAt.distanceTo(eye) < N.step) return;
    (this.reedsAt ??= new THREE.Vector3()).copy(eye);
    ForestKit.moveView(this.view, eye, time);
    for (const m of this.reedMeshes.values()) ForestKit.clear(m);
    for (const r of this.reeds) {
      const d = Math.hypot(r.x - eye.x, r.y - eye.y, r.z - eye.z);
      if (d > N.end + N.slack || r.rank >= this.reedShare) continue;
      if (d < N.full + N.slack) ForestKit.put(this.reedMeshes.get(`${r.plant}.0`), r, r.b, r.b, r.b * 0.8, 0);
      if (d > N.full - N.slack) ForestKit.put(this.reedMeshes.get(`${r.plant}.1`), r, r.b, r.b, r.b * 0.8, 0);
    }
    for (const m of this.reedMeshes.values()) ForestKit.flush(m);
  }

  update(time, topDown = false, eye = null) {
    if (eye && this.reedMeshes && this.edgeOn) this.fillReeds(eye, time);
    this.mat.userData.uniforms.uTime.value = time;
    // Reeds are small: the commander's overview skips them unless the preset also draws flora there.
    if (this.edge) this.edge.group.visible = this.edgeOn && (!topDown || this.edgePreset.floraCommanderRadius > 0);
    if (this.reedMat) this.reedMat.userData.uTime.value = time;
  }
}
