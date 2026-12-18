// Terrain material (V.4): splatted PBR textures (albedo, normal, packed roughness) per
// biome with triplanar mapping on slopes, anti-tiling UV warp, and quality-scaled detail
// normals. Normals come from the shared height function; fog of war stays intact.

import * as THREE from 'three';
import { GRASSLAND_PALETTE } from '../../shared/terrain.js';
import { VISION_UI } from './vision-ui-data.js';

const FOG_LOOK = VISION_UI.fog;

/** Blend & PBR texture tunables (data). Slopes are 1 - normal.y: 0 flat, ~0.3 = 45 degrees. */
export const TERRAIN_LOOK = Object.freeze({
  dirtSlope: [0.12, 0.26],    // grass gives way to dirt between these slopes
  rockSlope: [0.28, 0.42],    // dirt gives way to rock
  rockHeightBlend: 8,         // m over which hill crests fade to rock above GRASSLAND_PALETTE.rockHeight
  noiseWarp: 0.05,            // slope jitter from noise so the edges between layers are not contour lines
  grassVariation: 0.24,       // brightness patchiness of grass
  detailScale: 1.7,           // 1/m of the procedural micro-detail normal noise
  rockTint: 0.85,             // rock brightness
  macroScale: 0.012,          // 1/m of the large-scale tint noise
  grassTexScale: 0.14,        // 1/m of grass PBR tile (~7.1 m)
  dirtTexScale: 0.16,         // 1/m of dirt PBR tile (~6.25 m)
  rockTexScale: 0.11,         // 1/m of rock PBR tile (~9.1 m)
  normalStrength: 1.15,       // tangent/triplanar normal perturbation strength at uDetail = 1
  steppeDirtShift: 0.04,      // Dry Steppe exposes dirt on gentler slopes
  hillRockShift: 0.05,        // Rolling Foothills exposes rock earlier
});

export const TERRAIN_TEXTURES = Object.freeze({
  grassAlbedo: '/textures/grass_albedo.png',
  grassNormal: '/textures/grass_normal.png',
  dirtAlbedo: '/textures/dirt_albedo.png',
  dirtNormal: '/textures/dirt_normal.png',
  rockAlbedo: '/textures/rock_albedo.png',
  rockNormal: '/textures/rock_normal.png',
  roughness: '/textures/terrain_roughness.png',
});

const lin = (c) => c.map((v) => v ** 2.2);
const toVec3 = (c) => new THREE.Vector3(...lin(c));

/** Pure config helper for unit tests and quality scaling. */
export function terrainShaderConfig(detail = 1) {
  const d = Math.max(0, Math.min(1, Number.isFinite(detail) ? detail : 1));
  return {
    detail: d,
    useDetailNormals: d > 0.001,
    normalStrength: TERRAIN_LOOK.normalStrength * d,
    triplanarPower: 4.0,
  };
}

function makeSolidTexture(r, g, b, a, colorSpace) {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = colorSpace;
  tex.needsUpdate = true;
  return tex;
}

let cachedTextures = null;

/** Loads and caches the 7 PBR terrain textures (falls back to 1x1 neutral textures in Node or while loading). */
export function loadTerrainTextures() {
  if (cachedTextures) return cachedTextures;

  const isBrowser = typeof document !== 'undefined';
  const loader = isBrowser ? new THREE.TextureLoader() : null;

  const loadTex = (url, colorSpace, fallbackRgba) => {
    if (!loader) return makeSolidTexture(...fallbackRgba, colorSpace);
    const tex = loader.load(url);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.colorSpace = colorSpace;
    return tex;
  };

  cachedTextures = {
    grassAlbedo: loadTex(TERRAIN_TEXTURES.grassAlbedo, THREE.SRGBColorSpace, [220, 225, 215, 255]),
    grassNormal: loadTex(TERRAIN_TEXTURES.grassNormal, THREE.NoColorSpace, [128, 128, 255, 255]),
    dirtAlbedo: loadTex(TERRAIN_TEXTURES.dirtAlbedo, THREE.SRGBColorSpace, [215, 205, 195, 255]),
    dirtNormal: loadTex(TERRAIN_TEXTURES.dirtNormal, THREE.NoColorSpace, [128, 128, 255, 255]),
    rockAlbedo: loadTex(TERRAIN_TEXTURES.rockAlbedo, THREE.SRGBColorSpace, [205, 205, 205, 255]),
    rockNormal: loadTex(TERRAIN_TEXTURES.rockNormal, THREE.NoColorSpace, [128, 128, 255, 255]),
    roughness: loadTex(TERRAIN_TEXTURES.roughness, THREE.NoColorSpace, [235, 230, 205, 255]),
  };
  return cachedTextures;
}

/**
 * One shared material for every terrain chunk. `detail` (0..1, the preset's terrainDetail) scales
 * the normal perturbation; 0 skips it. Call setTerrainDetail() when the preset changes.
 */
export function createTerrainMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  const L = TERRAIN_LOOK;
  const tex = loadTerrainTextures();
  const uniforms = {
    uDirt: { value: toVec3(GRASSLAND_PALETTE.dirt) },
    uRock: { value: toVec3(GRASSLAND_PALETTE.rock).multiplyScalar(L.rockTint) },
    uRockHeight: { value: GRASSLAND_PALETTE.rockHeight },
    uDetail: { value: 1 },
    uGrassAlbedo: { value: tex.grassAlbedo },
    uGrassNormal: { value: tex.grassNormal },
    uDirtAlbedo: { value: tex.dirtAlbedo },
    uDirtNormal: { value: tex.dirtNormal },
    uRockAlbedo: { value: tex.rockAlbedo },
    uRockNormal: { value: tex.rockNormal },
    uRoughTex: { value: tex.roughness },
    // The commander's fog of war (B.2, systems/vision.js): a texture whose alpha is the fog over the whole map square.
    uFogTex: { value: null }, uFogR: { value: 600 }, uFogA: { value: 0.6 }, uFogOn: { value: 0 },
    uFogK: { value: FOG_LOOK.terrainDarken }, uFogTint: { value: new THREE.Vector3(...FOG_LOOK.terrainTint) }, uFogDesat: { value: FOG_LOOK.terrainDesat },
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 biome;\nvarying vec3 vWPos;\nvarying vec3 vWNrm;\nvarying vec3 vBiome;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vWNrm = normalize(mat3(modelMatrix) * objectNormal);
        vBiome = biome;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos;
        varying vec3 vWNrm;
        varying vec3 vBiome;
        uniform vec3 uDirt, uRock;
        uniform float uRockHeight, uDetail, uFogR, uFogA, uFogOn, uFogK, uFogDesat;
        uniform vec3 uFogTint;
        uniform sampler2D uFogTex;
        uniform sampler2D uGrassAlbedo, uGrassNormal, uDirtAlbedo, uDirtNormal, uRockAlbedo, uRockNormal, uRoughTex;
        float sfHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float sfNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(sfHash(i), sfHash(i + vec2(1, 0)), f.x), mix(sfHash(i + vec2(0, 1)), sfHash(i + vec2(1, 1)), f.x), f.y);
        }
        vec4 sfTriplanar(sampler2D t, vec3 wp, vec3 w, float scale) {
          vec4 sx = texture2D(t, wp.zy * scale);
          vec4 sy = texture2D(t, wp.xz * scale);
          vec4 sz = texture2D(t, wp.xy * scale);
          return sx * w.x + sy * w.y + sz * w.z;
        }
        vec3 sfTriplanarNormal(sampler2D t, vec3 wp, vec3 nrm, vec3 w, float scale) {
          vec3 sx = texture2D(t, wp.zy * scale).xyz * 2.0 - 1.0;
          vec3 sy = texture2D(t, wp.xz * scale).xyz * 2.0 - 1.0;
          vec3 sz = texture2D(t, wp.xy * scale).xyz * 2.0 - 1.0;
          vec3 wx = vec3(sx.z * sign(nrm.x), sx.y, -sx.x);
          vec3 wy = vec3(sy.x, sy.z * sign(nrm.y), -sy.y);
          vec3 wz = vec3(sz.x, sz.y, sz.z * sign(nrm.z));
          return wx * w.x + wy * w.y + wz * w.z;
        }
        float sfSlope, sfDirtK, sfRockK, sfRoughness;
        vec3 sfTriW, sfWarpUv;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec2 wp = vWPos.xz;
          vec3 wNrm = normalize(vWNrm);
          sfTriW = pow(abs(wNrm), vec3(4.0));
          sfTriW /= max(sfTriW.x + sfTriW.y + sfTriW.z, 1e-5);

          float nMacro = sfNoise(wp * ${L.macroScale.toFixed(4)});
          float nMid = sfNoise(wp * 0.35);
          float nFine = sfNoise(wp * ${L.detailScale.toFixed(3)});
          sfWarpUv = vec3(nMacro - 0.5, nMid - 0.5, 0.0) * 0.08;

          sfSlope = 1.0 - clamp(wNrm.y, 0.0, 1.0);
          float s = sfSlope + (nMid - 0.5) * ${L.noiseWarp.toFixed(3)};

          // Biome-aware slope thresholds (vBiome: x=wastes/steppe, y=plains/meadows, z=high/foothills)
          float dirtLo = ${L.dirtSlope[0].toFixed(3)} - vBiome.x * ${L.steppeDirtShift.toFixed(3)};
          float dirtHi = ${L.dirtSlope[1].toFixed(3)} - vBiome.x * ${(L.steppeDirtShift * 0.5).toFixed(3)};
          float rockLo = ${L.rockSlope[0].toFixed(3)} - vBiome.z * ${L.hillRockShift.toFixed(3)};
          float rockHi = ${L.rockSlope[1].toFixed(3)} - vBiome.z * ${(L.hillRockShift * 0.5).toFixed(3)};

          sfDirtK = smoothstep(dirtLo, dirtHi, s);
          sfRockK = smoothstep(rockLo, rockHi, s);
          sfRockK = max(sfRockK, smoothstep(uRockHeight, uRockHeight + ${L.rockHeightBlend.toFixed(1)}, vWPos.y + (nMid - 0.5) * 5.0) * 0.8);

          vec2 grassUv = wp * ${L.grassTexScale.toFixed(3)} + sfWarpUv.xy;
          vec3 grassTex = texture2D(uGrassAlbedo, grassUv).rgb;
          vec3 dirtTex = sfTriplanar(uDirtAlbedo, vWPos + sfWarpUv, sfTriW, ${L.dirtTexScale.toFixed(3)}).rgb;
          vec3 rockTex = sfTriplanar(uRockAlbedo, vWPos, sfTriW, ${L.rockTexScale.toFixed(3)}).rgb;

          vec3 grass = diffuseColor.rgb * grassTex * (1.0 - ${L.grassVariation.toFixed(2)} * 0.5 + ${L.grassVariation.toFixed(2)} * (nMid * 0.6 + nFine * 0.4));
          vec3 dirt = uDirt * dirtTex * (0.85 + 0.3 * nMid);
          vec3 rock = uRock * rockTex * (0.82 + 0.34 * nMacro);

          vec3 col = mix(grass, dirt, sfDirtK);
          col = mix(col, rock, sfRockK);
          diffuseColor.rgb = col;

          // Packed PBR roughness (R=grass, G=dirt, B=rock)
          float rGrass = texture2D(uRoughTex, grassUv).r + vBiome.x * 0.04;
          float rDirt = sfTriplanar(uRoughTex, vWPos + sfWarpUv, sfTriW, ${L.dirtTexScale.toFixed(3)}).g;
          float rRock = sfTriplanar(uRoughTex, vWPos, sfTriW, ${L.rockTexScale.toFixed(3)}).b;
          sfRoughness = mix(mix(rGrass, rDirt, sfDirtK), rRock, sfRockK);

          if (uFogOn > 0.5) {
            float fa = clamp(texture2D(uFogTex, wp * (0.5 / uFogR) + 0.5).a / uFogA, 0.0, 1.0);
            float lum = dot(col, vec3(0.299, 0.587, 0.114));
            diffuseColor.rgb = mix(col, mix(col, vec3(lum), uFogDesat) * uFogTint * uFogK, fa);
          }
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(sfRoughness, 0.35, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (uDetail > 0.001) {
          vec3 wNrm = normalize(vWNrm);
          vec2 grassUv = vWPos.xz * ${L.grassTexScale.toFixed(3)} + sfWarpUv.xy;
          vec3 gn = texture2D(uGrassNormal, grassUv).xyz * 2.0 - 1.0;
          vec3 wGrass = vec3(gn.x, gn.z, -gn.y);
          vec3 wDirt = sfTriplanarNormal(uDirtNormal, vWPos + sfWarpUv, wNrm, sfTriW, ${L.dirtTexScale.toFixed(3)});
          vec3 wRock = sfTriplanarNormal(uRockNormal, vWPos, wNrm, sfTriW, ${L.rockTexScale.toFixed(3)});
          vec3 wPerturb = mix(mix(wGrass, wDirt, sfDirtK), wRock, sfRockK);
          // Subtract flat base normal so only the surface perturbation is added onto the interpolated terrain normal
          vec3 wDelta = wPerturb - wNrm;
          vec3 vDelta = (viewMatrix * vec4(wDelta, 0.0)).xyz;
          normal = normalize(normal + vDelta * (uDetail * ${L.normalStrength.toFixed(2)} * 0.45));
        }`);
  };
  return mat;
}

/** Applies the preset's detail strength to a terrain material. */
export function setTerrainDetail(mat, detail) {
  mat.userData.uniforms.uDetail.value = detail;
}
