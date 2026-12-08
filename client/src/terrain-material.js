// Terrain material (V.2c): the vertex colour is the grass layer; the shader blends dirt and rock
// by slope and height with procedural noise and perturbs the normal with a detail gradient
// (no image assets, no stair-stepping: normals come from the shared height function).

import * as THREE from 'three';
import { GRASSLAND_PALETTE } from '../../shared/terrain.js';
import { VISION_UI } from './vision-ui-data.js';

const FOG_LOOK = VISION_UI.fog;

/** Blend tunables (data). Slopes are 1 - normal.y: 0 flat, ~0.3 = 45 degrees. */
export const TERRAIN_LOOK = Object.freeze({
  dirtSlope: [0.12, 0.26],    // grass gives way to dirt between these slopes
  rockSlope: [0.28, 0.42],     // dirt gives way to rock
  rockHeightBlend: 8,         // m over which hill crests fade to rock above GRASSLAND_PALETTE.rockHeight
  noiseWarp: 0.05,            // slope jitter from noise so the edges between layers are not contour lines
  grassVariation: 0.28,       // brightness patchiness of grass
  detailScale: 1.7,           // 1/m of the detail normal noise
  rockTint: 0.85,             // rock brightness
  macroScale: 0.012,          // 1/m of the large-scale tint noise
});

const lin = (c) => c.map((v) => v ** 2.2);
const toVec3 = (c) => new THREE.Vector3(...lin(c));

/**
 * One shared material for every terrain chunk. `detail` (0..1, the preset's terrainDetail) scales
 * the normal perturbation; 0 skips it. Call setDetail() when the preset changes.
 */
export function createTerrainMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  const L = TERRAIN_LOOK;
  const uniforms = {
    uDirt: { value: toVec3(GRASSLAND_PALETTE.dirt) },
    uRock: { value: toVec3(GRASSLAND_PALETTE.rock).multiplyScalar(L.rockTint) },
    uRockHeight: { value: GRASSLAND_PALETTE.rockHeight },
    uDetail: { value: 1 },
    // The commander's fog of war (B.2, systems/vision.js): a texture whose alpha is the fog over the whole map square.
    uFogTex: { value: null }, uFogR: { value: 600 }, uFogA: { value: 0.6 }, uFogOn: { value: 0 },
    uFogK: { value: FOG_LOOK.terrainDarken }, uFogTint: { value: new THREE.Vector3(...FOG_LOOK.terrainTint) }, uFogDesat: { value: FOG_LOOK.terrainDesat },
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vWNrm = normalize(mat3(modelMatrix) * objectNormal);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos;
        varying vec3 vWNrm;
        uniform vec3 uDirt, uRock;
        uniform float uRockHeight, uDetail, uFogR, uFogA, uFogOn, uFogK, uFogDesat;
        uniform vec3 uFogTint;
        uniform sampler2D uFogTex;
        float sfHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float sfNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(sfHash(i), sfHash(i + vec2(1, 0)), f.x), mix(sfHash(i + vec2(0, 1)), sfHash(i + vec2(1, 1)), f.x), f.y);
        }
        float sfSlope;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 wp = vWPos.xz;
          float nMacro = sfNoise(wp * ${L.macroScale.toFixed(4)});
          float nMid = sfNoise(wp * 0.35);
          float nFine = sfNoise(wp * ${L.detailScale.toFixed(3)});
          float nGrain = sfNoise(wp * 7.0);
          sfSlope = 1.0 - clamp(normalize(vWNrm).y, 0.0, 1.0);
          float s = sfSlope + (nMid - 0.5) * ${L.noiseWarp.toFixed(3)};
          vec3 grass = diffuseColor.rgb * (1.0 - ${L.grassVariation.toFixed(2)} * 0.5 + ${L.grassVariation.toFixed(2)} * (nMid * 0.6 + nFine * 0.4)) * (0.94 + 0.12 * nGrain);
          vec3 dirt = uDirt * (0.75 + 0.5 * nMid) * (0.92 + 0.16 * nGrain);
          vec3 rock = uRock * (0.7 + 0.5 * nMacro + 0.35 * nFine);
          float dirtK = smoothstep(${L.dirtSlope[0].toFixed(3)}, ${L.dirtSlope[1].toFixed(3)}, s);
          float rockK = smoothstep(${L.rockSlope[0].toFixed(3)}, ${L.rockSlope[1].toFixed(3)}, s);
          rockK = max(rockK, smoothstep(uRockHeight, uRockHeight + ${L.rockHeightBlend.toFixed(1)}, vWPos.y + (nMid - 0.5) * 5.0) * 0.8);
          // City ground (stone, ash) is baked into the vertex colour: keep it where the land is flat.
          vec3 col = mix(grass, dirt, dirtK);
          col = mix(col, rock, rockK);
          diffuseColor.rgb = col;
          if (uFogOn > 0.5) {
            float fa = clamp(texture2D(uFogTex, wp * (0.5 / uFogR) + 0.5).a / uFogA, 0.0, 1.0);
            float lum = dot(col, vec3(0.299, 0.587, 0.114));
            diffuseColor.rgb = mix(col, mix(col, vec3(lum), uFogDesat) * uFogTint * uFogK, fa);
          }
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (uDetail > 0.001) {
          vec2 q = vWPos.xz * ${L.detailScale.toFixed(3)};
          float e = 0.15;
          float c0 = sfNoise(q) + 0.5 * sfNoise(q * 2.7);
          float dx = (sfNoise(q + vec2(e, 0.0)) + 0.5 * sfNoise((q + vec2(e, 0.0)) * 2.7)) - c0;
          float dz = (sfNoise(q + vec2(0.0, e)) + 0.5 * sfNoise((q + vec2(0.0, e)) * 2.7)) - c0;
          vec3 g = (viewMatrix * vec4(dx, 0.0, dz, 0.0)).xyz;
          normal = normalize(normal - g * (uDetail * (0.6 + 2.2 * sfSlope)));
        }`);
  };
  return mat;
}

/** Applies the preset's detail strength to a terrain material. */
export function setTerrainDetail(mat, detail) {
  mat.userData.uniforms.uDetail.value = detail;
}
