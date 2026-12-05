// Terrain look (V.2a): chunk geometry with smooth analytic normals and skirts, a colour per region,
// and the material that blends rock, dust and frost by slope and height with a procedural detail
// normal. Geometry and colour are pure functions of the shared Terrain, so they are testable and
// identical for every player. Which shader features run is the preset's `terrainDetail`.

import * as THREE from 'three';
import { SEA_LEVEL } from '../../shared/constants.js';
import { smoothstep } from '../../shared/terrain.js';

/** Colours and shader constants (data, not logic). All colours are sRGB hex. */
export const TERRAIN_LOOK = Object.freeze({
  // Region palettes: [low/shade colour, high/lit colour], blended by the terrain's tint noise.
  wastes: Object.freeze({ a: '#8c4629', b: '#c4733f' }),     // Rust Wastes: canyon rust sand
  plains: Object.freeze({ a: '#67897f', b: '#9890b2' }),     // Verdigris Flats: teal moss into violet mineral
  high: Object.freeze({ a: '#2f2b38', b: '#4a4356' }),       // Shardspine: dark basalt
  frost: '#cfe4ee',                                          // frosted peaks
  rock: Object.freeze({ a: '#4a3f50', b: '#7c6d86' }),       // cliff strata, dark and light bands
  shore: '#23403c',                                          // wet ground at the acid sea
  frostFrom: 40, frostTo: 62,                                // m: height range of the frost line
  rockFrom: 0.42, rockTo: 0.72,                              // slope range (0 flat .. 1 cliff) where vertex colour turns to rock
  shoreFrom: SEA_LEVEL + 1.5, shoreTo: SEA_LEVEL - 0.5,
  skirt: 2.5,                                                // m: chunk edge skirts hide cracks between detail levels
  // fragment shader
  detail: Object.freeze({ mottle: 0.34, strata: 0.9, rockStart: 0.3, rockEnd: 0.62, bump: 0.55, strataFreq: 2.3 }),
});

const _c = {};
const col = (hex) => (_c[hex] ||= new THREE.Color(hex)); // Color converts hex (sRGB) to the linear working space itself
const smooth = smoothstep;

/**
 * Linear-RGB colour of the ground at a point: written to out[0..2]. Region (biome) palettes, frost
 * above the frost line, cliff rock on steep slopes, wet shore; faction city ground comes from the
 * shared Terrain.colorAt (sRGB) so cities keep their poured-stone / ash look.
 */
export function terrainColor(t, x, z, h, slope, out) {
  const w = t.weights(x, z);
  const tint = t.nTint(x * 0.02, z * 0.02) * 0.5 + 0.5;
  const L = TERRAIN_LOOK;
  const wa = col(L.wastes.a), wb = col(L.wastes.b), pa = col(L.plains.a), pb = col(L.plains.b), ha = col(L.high.a), hb = col(L.high.b);
  let r = (wa.r + (wb.r - wa.r) * tint) * w.wastes + (pa.r + (pb.r - pa.r) * tint) * w.plains + (ha.r + (hb.r - ha.r) * tint) * w.high;
  let g = (wa.g + (wb.g - wa.g) * tint) * w.wastes + (pa.g + (pb.g - pa.g) * tint) * w.plains + (ha.g + (hb.g - ha.g) * tint) * w.high;
  let b = (wa.b + (wb.b - wa.b) * tint) * w.wastes + (pa.b + (pb.b - pa.b) * tint) * w.plains + (ha.b + (hb.b - ha.b) * tint) * w.high;

  const frost = smooth(L.frostFrom, L.frostTo, h) * w.high;
  const fc = col(L.frost);
  r += (fc.r - r) * frost; g += (fc.g - g) * frost; b += (fc.b - b) * frost;

  const rock = smooth(L.rockFrom, L.rockTo, slope) * (1 - frost * 0.7);
  const rc = col(L.rock.a), rd = col(L.rock.b);
  const rk = tint * 0.5;
  r += (rc.r + (rd.r - rc.r) * rk - r) * rock; g += (rc.g + (rd.g - rc.g) * rk - g) * rock; b += (rc.b + (rd.b - rc.b) * rk - b) * rock;

  const shore = smooth(L.shoreFrom, L.shoreTo, h);
  const sc = col(L.shore);
  r += (sc.r - r) * shore; g += (sc.g - g) * shore; b += (sc.b - b) * shore;

  const ci = t.cityInfluence(x, z);
  if (ci && ci.city.faction && ci.t > 0) {
    const cc = [0, 0, 0];
    t.colorAt(x, z, h, slope, cc);
    const k = Math.min(1, ci.t * 1.4);
    r += (cc[0] ** 2.2 - r) * k; g += (cc[1] ** 2.2 - g) * k; b += (cc[2] ** 2.2 - b) * k;
  }
  out[0] = r; out[1] = g; out[2] = b;
  return out;
}

/**
 * Arrays for one terrain chunk: a (segments+1)^2 vertex grid with the heights from the Terrain,
 * normals from central differences on a grid that extends one cell past the chunk (so normals are
 * seamless between chunks of the same detail), per-vertex region colours, and optional skirts.
 * Returns { positions, normals, colors, indices, vertexCount } (typed arrays).
 */
export function chunkArrays(t, x0, z0, size, segments, { skirt = TERRAIN_LOOK.skirt } = {}) {
  const n = segments + 1, step = size / segments;
  const m = n + 2; // height grid with a border cell
  const hs = new Float32Array(m * m);
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) hs[j * m + i] = t.heightAt(x0 + (i - 1) * step, z0 + (j - 1) * step);

  const edge = skirt > 0 ? 4 * n : 0;
  const total = n * n + edge;
  const positions = new Float32Array(total * 3), normals = new Float32Array(total * 3), colors = new Float32Array(total * 3);
  const c = [0, 0, 0];
  const inv2 = 1 / (2 * step);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const gi = (j + 1) * m + (i + 1);
      const gx = (hs[gi + 1] - hs[gi - 1]) * inv2, gz = (hs[gi + m] - hs[gi - m]) * inv2;
      const il = 1 / Math.hypot(gx, 1, gz);
      const k = (j * n + i) * 3, x = x0 + i * step, z = z0 + j * step, h = hs[gi];
      positions[k] = x; positions[k + 1] = h; positions[k + 2] = z;
      normals[k] = -gx * il; normals[k + 1] = il; normals[k + 2] = -gz * il;
      terrainColor(t, x, z, h, Math.min(1, Math.hypot(gx, gz) / 2), c);
      colors[k] = c[0]; colors[k + 1] = c[1]; colors[k + 2] = c[2];
    }
  }

  const quads = segments * segments * 6, skirtQuads = skirt > 0 ? 4 * segments * 6 : 0;
  const indices = new Uint32Array(quads + skirtQuads);
  let q = 0;
  for (let j = 0; j < segments; j++) {
    for (let i = 0; i < segments; i++) {
      const a = j * n + i, b = a + 1, cc = a + n, d = cc + 1;
      indices[q++] = a; indices[q++] = cc; indices[q++] = b;
      indices[q++] = b; indices[q++] = cc; indices[q++] = d;
    }
  }
  if (skirt > 0) {
    // Four edge strips hanging below the rim; wound so they face outwards.
    const base = n * n;
    const rim = [
      (i) => i,                       // z = z0 edge (north)
      (i) => (n - 1) * n + i,         // z = z1 edge (south)
      (i) => i * n,                   // x = x0 edge (west)
      (i) => i * n + (n - 1),         // x = x1 edge (east)
    ];
    for (let e = 0; e < 4; e++) {
      for (let i = 0; i < n; i++) {
        const src = rim[e](i), dst = base + e * n + i;
        positions[dst * 3] = positions[src * 3]; positions[dst * 3 + 1] = positions[src * 3 + 1] - skirt; positions[dst * 3 + 2] = positions[src * 3 + 2];
        normals[dst * 3] = normals[src * 3]; normals[dst * 3 + 1] = normals[src * 3 + 1]; normals[dst * 3 + 2] = normals[src * 3 + 2];
        colors[dst * 3] = colors[src * 3]; colors[dst * 3 + 1] = colors[src * 3 + 1]; colors[dst * 3 + 2] = colors[src * 3 + 2];
      }
      for (let i = 0; i < segments; i++) {
        const a = rim[e](i), b = rim[e](i + 1), a2 = base + e * n + i, b2 = base + e * n + i + 1;
        // North/east edges wind one way, south/west the other (outward-facing).
        if (e === 0 || e === 3) { indices[q++] = a; indices[q++] = b; indices[q++] = a2; indices[q++] = b; indices[q++] = b2; indices[q++] = a2; }
        else { indices[q++] = a; indices[q++] = a2; indices[q++] = b; indices[q++] = b; indices[q++] = a2; indices[q++] = b2; }
      }
    }
  }
  return { positions, normals, colors, indices, vertexCount: total };
}

// ---------------------------------------------------------------- material

const NOISE_GLSL = /* glsl */ `
  float tHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float tNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(tHash(i), tHash(i + vec2(1.0, 0.0)), f.x), mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float tFbm(vec2 p) { return tNoise(p) * 0.6 + tNoise(p * 2.13 + 7.1) * 0.4; }
`;

/**
 * The shared ground material. `detail` is the preset's terrainDetail: 'flat' is plain vertex colour
 * with smooth normals; 'blend' adds mottling and slope/height rock strata in the fragment shader;
 * 'full' adds a detail normal. Call again (or use setDetail on the result) when the preset changes.
 */
export function createTerrainMaterial(detail = 'blend') {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  mat.userData.terrainDetail = detail;
  applyTerrainDetail(mat, detail);
  return mat;
}

export function applyTerrainDetail(mat, detail) {
  mat.userData.terrainDetail = detail;
  const L = TERRAIN_LOOK.detail;
  const rockA = col(TERRAIN_LOOK.rock.a), rockB = col(TERRAIN_LOOK.rock.b);
  mat.onBeforeCompile = (shader) => {
    if (detail === 'flat') return;
    shader.uniforms.uRockA = { value: rockA };
    shader.uniforms.uRockB = { value: rockB };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTPos;\nvarying vec3 vTNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTPos = position;\nvTNrm = normal;');
    const full = detail === 'full';
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vTPos;\nvarying vec3 vTNrm;\nuniform vec3 uRockA;\nuniform vec3 uRockB;\n${NOISE_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 tp = vTPos.xz;
          float ny = clamp(normalize(vTNrm).y, 0.0, 1.0);
          float sl = 1.0 - ny;
          float n1 = tNoise(tp * 0.09), n2 = tNoise(tp * 0.8), n3 = tNoise(tp * 4.1);
          float mot = (n1 - 0.5) * ${L.mottle.toFixed(3)} + (n2 - 0.5) * ${(L.mottle * 0.6).toFixed(3)} + (n3 - 0.5) * ${(L.mottle * 0.35).toFixed(3)};
          diffuseColor.rgb *= 1.0 + mot;
          float band = sin(vTPos.y * ${L.strataFreq.toFixed(2)} + n2 * 2.5) * 0.5 + 0.5;
          float rk = smoothstep(${L.rockStart.toFixed(2)}, ${L.rockEnd.toFixed(2)}, sl + (n2 - 0.5) * 0.12);
          vec3 rockCol = mix(uRockA, uRockB, band * 0.7 + n3 * 0.3);
          diffuseColor.rgb = mix(diffuseColor.rgb, rockCol, rk * ${L.strata.toFixed(2)});
        }`);
    if (full) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec2 bp = vTPos.xz * 1.7;
          float b0 = tFbm(bp), bx = tFbm(bp + vec2(0.35, 0.0)), bz = tFbm(bp + vec2(0.0, 0.35));
          vec3 dn = vec3(b0 - bx, 0.0, b0 - bz) * ${L.bump.toFixed(2)} * 2.0;
          normal = normalize(normal + (viewMatrix * vec4(dn, 0.0)).xyz);
        }`);
    }
  };
  mat.customProgramCacheKey = () => `terrain-${detail}`;
  mat.needsUpdate = true;
}
