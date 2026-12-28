// Dense grass around the soldier: every blade is placed, bent and coloured in the vertex shader, one draw call per ring.
// The CPU only keeps a small window of the ground around the camera in two textures (height, gradient and where grass may
// grow; ground colour), scrolled a few rows at a time. Tufts sit at fixed world positions: a tuft leaving one side of the
// ring comes back on the other. Grass follows the same bare-earth masks as the terrain shader, so the two always agree.
// Presentation only: nothing in shared/ reads it.

import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import {
  attribute, cameraPosition, cameraViewMatrix, clamp, cos, dot, float, floor, fract, instanceIndex, max, mix, normalize,
  positionWorld, pow, sin, smoothstep, texture, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { GRASS as G } from './grass-data.js';
import { LOOK } from './look-data.js';
import { GROUND_LOOK } from './ground-data.js';
import { SUN_DIR } from './atmosphere.js';
import { getQuality } from './quality.js';
import { bareEarth, groundNoise, TERRAIN_LOOK } from './terrain-material.js';

const N = G.mapSize;
const half = THREE.DataUtils.toHalfFloat;
const wrap = (i) => ((i % N) + N) % N;

/** `blades` two-segment blades: position.x across (-1..1), position.y along (0..1), aBlade = random per blade. */
function tuft(blades) {
  const pos = [], rnd = [], idx = [];
  for (let b = 0; b < blades; b++) {
    const o = pos.length / 3, r = [(b + 0.5) / blades, fract1(b * 0.618 + 0.21), fract1(b * 0.414 + 0.63), fract1(b * 0.271 + 0.4)];
    for (const [x, y] of [[-1, 0], [1, 0], [-0.72, 0.52], [0.72, 0.52], [0, 1]]) { pos.push(x, y, 0); rnd.push(...r); }
    idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3, o + 2, o + 3, o + 4);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('aBlade', new THREE.Float32BufferAttribute(rnd, 4));
  g.setIndex(idx);
  return g;
}
const fract1 = (v) => v - Math.floor(v);

export class GrassField {
  /** `allowed(x, z)`: true where flora may stand (flora.js); `colors`: a terrain-like object with colorAt. */
  constructor(scene, terrain, colors, allowed) {
    Object.assign(this, { scene, terrain, colors, allowed });
    this.group = new THREE.Group();
    this.group.name = 'grass-field';
    scene.add(this.group);
    this.ground = new THREE.DataTexture(new Uint16Array(N * N * 4), N, N, THREE.RGBAFormat, THREE.HalfFloatType);
    this.tint = new THREE.DataTexture(new Uint8Array(N * N * 4), N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.tint.colorSpace = THREE.SRGBColorSpace;
    for (const t of [this.ground, this.tint]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; }
    this.uTime = uniform(0);
    this.uEye = uniform(new THREE.Vector3());
    this.origin = null;      // world texel of the window's low corner
    this.setDetail();
  }

  setDetail(preset = getQuality()) {
    const rings = preset.grassRings ?? [];
    const key = JSON.stringify(rings);
    if (key === this.key) return;
    this.key = key;
    this.clearMeshes();
    for (const [radius, count, blades, wide] of rings) {
      const geo = tuft(blades);
      geo.instanceCount = count;
      const mesh = new THREE.Mesh(geo, this.material(radius, wide));
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  material(radius, wide) {
    const W = radius * 2, W2 = G.wind;
    const mat = new MeshStandardNodeMaterial({ roughness: 0.78, metalness: 0, side: THREE.DoubleSide });
    const a = attribute('aBlade', 'vec4'), px = attribute('position', 'vec3').x, t = attribute('position', 'vec3').y;
    const id = float(instanceIndex).add(0.5);
    const r = vec2(fract(id.mul(0.7548776662)), fract(id.mul(0.5698402910)));   // R2 sequence: even cover, no clumps
    const eye = this.uEye.xz;
    const at = r.mul(W).add(floor(eye.sub(r.mul(W)).div(W).add(0.5)).mul(W)).toVar();
    const seed = fract(sin(dot(floor(at.mul(16.0)), vec2(12.9898, 78.233))).mul(43758.5453)).toVar();

    // The blade's foot.
    const ang = a.x.add(seed).mul(6.2832);
    const out = vec2(cos(ang), sin(ang));
    const foot = at.add(out.mul(a.y.mul(G.tuftRadius * wide))).toVar();
    const map = texture(this.ground, foot.add(0.5).div(N), 0).toVar();       // height, dh/dx, dh/dz, growth
    const { nPatch, nMid, bare } = bareEarth(foot, map.w.lessThan(-0.5).select(1.0, 0.0));
    const dist = foot.sub(eye).length();
    const slopeS = float(1.0).sub(float(1.0).div(vec2(map.y, map.z).length().pow(2.0).add(1.0).sqrt()));
    const earth = smoothstep(TERRAIN_LOOK.dirtSlope[0], TERRAIN_LOOK.dirtSlope[1], slopeS.add(nMid.sub(0.5).add(nPatch.sub(0.5)).mul(TERRAIN_LOOK.noiseWarp)));
    const grow = clamp(map.w, 0.0, 1.0).mul(float(1.0).sub(max(earth, smoothstep(0.25, 0.7, bare)))).mul(smoothstep(radius, radius * G.fade, dist));
    const len = mix(G.height[0], G.height[1], a.z.mul(0.6).add(seed.mul(0.4))).mul(mix(1.0 - G.clump * 0.5, 1.0 + G.clump * 0.5, nMid)).mul(mix(G.tussock.height[0], G.tussock.height[1], smoothstep(0.25, 0.75, groundNoise(foot.mul(G.tussock.scale))))).mul(smoothstep(0.08, 0.5, grow)).toVar();

    // Shape: lean outwards, bend with the wind and away from the eye.
    const gust = groundNoise(foot.mul(W2.scale).sub(vec2(this.uTime.mul(W2.speed * 0.42), this.uTime.mul(W2.speed * 0.2))));
    const flutter = sin(this.uTime.mul(5.0 * W2.speed).add(a.w.mul(20.0)).add(foot.x)).mul(W2.flutter);
    const wind = normalize(vec2(0.85, 0.5)).mul(smoothstep(0.25, 0.85, gust).mul(W2.gust).add(flutter));
    const away = foot.sub(eye);
    const push = away.div(max(away.length(), 0.05)).mul(smoothstep(G.push.radius, 0.2, away.length()).mul(G.push.amount));
    const combed = vec2(groundNoise(foot.mul(G.comb.scale)), groundNoise(foot.mul(G.comb.scale).add(31.7))).sub(0.5).mul(G.comb.amount * 2);   // rain and wind lay patches one way or another
    const bend = out.mul(a.w.mul(G.lean)).add(combed).add(wind).add(push);
    const curve = t.mul(t);
    const side = vec2(sin(ang).negate(), cos(ang));
    const w = max(float(G.width * Math.min(wide, 1.3)), dist.mul(G.widthPerMetre)).mul(a.y.mul(0.8).add(0.6)).mul(float(1.0).sub(t.mul(t).mul(0.45)));
    const drop = float(1.0).sub(bend.length().mul(0.28).mul(curve));
    const xz = foot.add(side.mul(px).mul(w).mul(len.greaterThan(0.02).select(1.0, 0.0))).add(bend.mul(curve).mul(len));
    mat.positionNode = vec3(xz.x, map.x.sub(0.03).add(t.mul(len).mul(drop)), xz.y);

    // Lit mostly like the ground it grows from, with a little shape across the blade.
    const up = normalize(vec3(map.y.negate(), 1.0, map.z.negate())).add(vec3(out.x, 0.0, out.y).mul(0.32)).add(vec3(side.x, 0.0, side.y).mul(px.mul(0.35)));
    const vN = varying(up), vT = varying(t), vVar = varying(a.z.mul(0.55).add(seed.mul(0.45))), straw = varying(smoothstep(1.0 - G.straw.share, 1.02 - G.straw.share, fract(a.x.mul(7.31).add(seed.mul(3.7)))));
    const tint = texture(this.tint, foot.add(0.5).div(N), 0), vCol = varying(tint.rgb), vShade = varying(tint.a);
    const vDry = varying(smoothstep(0.45, 0.85, nPatch.mul(0.5).add(groundNoise(foot.mul(TERRAIN_LOOK.macroScale)).mul(0.5))));
    mat.normalNode = normalize(cameraViewMatrix.mul(vec4(normalize(vN), 0.0)).xyz);
    const grade = TERRAIN_LOOK.grade;
    const green = vCol.mul(mix(vec3(...grade.grass), vec3(...grade.dry), vDry)).mul(mix(vec3(0.86, 0.96, 0.8), vec3(1.2, 1.08, 0.86), vVar)), base = mix(green, vec3(...G.straw.color).mul(dot(green, vec3(0.3, 0.6, 0.1))), straw);
    const far = Math.min(1, Math.max(0, (wide - 1) * 0.5));
    const calm = mix(base, vec3(...GROUND_LOOK.shade.tint).mul(dot(base, vec3(0.3, 0.6, 0.1))), vShade.mul(GROUND_LOOK.shade.mix));   // no emerald under trees
    const col = calm.mul(mix(mix(G.root, G.farRoot, far), mix(G.tip, G.farTip, far), vT.mul(vT).mul(0.6).add(vT.mul(0.4))));
    mat.colorNode = col;
    const view = normalize(positionWorld.sub(cameraPosition));
    const sun = new THREE.Color(LOOK.sun.color);
    mat.emissiveNode = col.mul(vec3(sun.r, sun.g, sun.b)).mul(pow(max(dot(view, vec3(SUN_DIR.x, SUN_DIR.y, SUN_DIR.z)), 0.0), 3.0)).mul(vT).mul(G.glow).add(col.mul(vec3(...GROUND_LOOK.bounce)).mul(vShade));
    return mat;
  }

  /** Writes one ground texel (world metre x, z). */
  sample(x, z) {
    const t = this.terrain, i = (wrap(z) * N + wrap(x)) * 4, g = this.ground.image.data, c = this.tint.image.data;
    const h = t.heightAt(x, z), dx = t.heightAt(x + 0.7, z) - h, dz = t.heightAt(x, z + 0.7) - h;
    const gx = dx / 0.7, gz = dz / 0.7, steep = Math.hypot(gx, gz);
    const [s0, s1] = G.maxSlope;
    const grow = steep > s1 || !this.allowed(x, z) ? 0 : Math.min(1, (s1 - steep) / (s1 - s0)) * (1 - G.shaded * (this.canopy?.(x, z) ?? 0));
    g[i] = half(h); g[i + 1] = half(gx); g[i + 2] = half(gz); g[i + 3] = half(grow);
    const col = this.col ||= [0, 0, 0];
    this.colors.colorAt(x, z, h, Math.min(1, steep / 2), col);
    c[i] = col[0] * 255; c[i + 1] = col[1] * 255; c[i + 2] = col[2] * 255; c[i + 3] = (this.canopy?.(x, z) ?? 0) * 255;
  }

  update(pos, time, commander) {
    this.group.visible = !commander && this.group.children.length > 0;
    if (!this.group.visible) return;
    this.uTime.value = time;
    this.uEye.value.copy(pos);
    const ox = Math.floor(pos.x) - N / 2, oz = Math.floor(pos.z) - N / 2, o = this.origin;
    if (o && Math.abs(ox - o.x) < G.moveStep && Math.abs(oz - o.z) < G.moveStep) return;
    const fresh = !o || Math.abs(ox - o.x) >= N || Math.abs(oz - o.z) >= N;
    for (let z = oz; z < oz + N; z++) {
      const rowKnown = !fresh && z >= o.z && z < o.z + N;
      for (let x = ox; x < ox + N; x++) {
        if (rowKnown && x >= o.x && x < o.x + N) { x = Math.min(o.x + N, ox + N) - 1; continue; }
        this.sample(x, z);
      }
    }
    this.origin = { x: ox, z: oz };
    this.ground.needsUpdate = this.tint.needsUpdate = true;
  }

  clearMeshes() {
    for (const m of [...this.group.children]) { this.group.remove(m); m.geometry.dispose(); m.material.dispose(); }
  }

  dispose() { this.clearMeshes(); this.group.removeFromParent(); this.ground.dispose(); this.tint.dispose(); }
}
