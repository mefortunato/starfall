// Terrain material (V.4): splatted PBR textures (albedo, normal, packed roughness) per
// biome with triplanar mapping on slopes, anti-tiling UV warp, and quality-scaled detail
// normals. Normals come from the shared height function; fog of war stays intact.

import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import {
  Fn, uniform, attribute, texture, positionWorld, normalWorld, normalView,
  cameraViewMatrix, vertexColor, floor, fract, mix, smoothstep, clamp, abs,
  pow, max, dot, sign, normalize, vec2, vec3, vec4, float, If,
} from 'three/tsl';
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
  // The 'lite' shader (Low preset): grass and dirt are one planar sample each, rock is untextured, roughness is
  // per layer, and there are no detail normals. About 2 texture samples and 2 noise lookups a pixel instead of ~14 and 3x3.
  lite: Object.freeze({
    roughness: [0.95, 0.9, 0.82], // grass, dirt, rock
    rockVariation: 0.4,           // brightness patchiness of untextured rock (from the macro and mid noise)
  }),
});

/** Terrain shader variants a quality preset can pick (preset field terrainShader). */
export const TERRAIN_SHADERS = Object.freeze(['lite', 'full']);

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

const sfHash = Fn(([p]) => {
  const p2 = fract(p.mul(vec2(123.34, 456.21))).toVar();
  p2.addAssign(dot(p2, p2.add(45.32)));
  return fract(p2.x.mul(p2.y));
});

const sfNoise = Fn(([p]) => {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(float(3.0).sub(f.mul(2.0)));
  return mix(
    mix(sfHash(i), sfHash(i.add(vec2(1, 0))), u.x),
    mix(sfHash(i.add(vec2(0, 1))), sfHash(i.add(vec2(1, 1))), u.x),
    u.y,
  );
});

const sfTriplanar = (tex, wp, w, scale) => {
  const sx = texture(tex, wp.zy.mul(scale));
  const sy = texture(tex, wp.xz.mul(scale));
  const sz = texture(tex, wp.xy.mul(scale));
  return sx.mul(w.x).add(sy.mul(w.y)).add(sz.mul(w.z));
};

const sfTriplanarNormal = (tex, wp, nrm, w, scale) => {
  const sx = texture(tex, wp.zy.mul(scale)).xyz.mul(2.0).sub(1.0);
  const sy = texture(tex, wp.xz.mul(scale)).xyz.mul(2.0).sub(1.0);
  const sz = texture(tex, wp.xy.mul(scale)).xyz.mul(2.0).sub(1.0);
  const wx = vec3(sx.z.mul(sign(nrm.x)), sx.y, sx.x.negate());
  const wy = vec3(sy.x, sy.z.mul(sign(nrm.y)), sy.y.negate());
  const wz = vec3(sz.x, sz.y, sz.z.mul(sign(nrm.z)));
  return wx.mul(w.x).add(wy.mul(w.y)).add(wz.mul(w.z));
};

/**
 * One shared material for every terrain chunk. `detail` (0..1, the preset's terrainDetail) scales
 * the normal perturbation; 0 skips it. The preset's terrainShader picks the 'full' node graph or the cheap 'lite' one
 * (both are built here; switching recompiles). Call setTerrainDetail() when the preset changes.
 */
export function createTerrainMaterial() {
  // vertexColors stays off: colorNode reads vertexColor() for the grass layer itself; with it on, NodeMaterial would also
  // multiply the vertex colour into dirt, rock and the fog tint (the GLSL version overwrote diffuseColor).
  const mat = new MeshStandardNodeMaterial({ vertexColors: false, roughness: 0.92, metalness: 0 });
  const L = TERRAIN_LOOK;
  const tex = loadTerrainTextures();

  const uDirt = uniform(toVec3(GRASSLAND_PALETTE.dirt));
  const uRock = uniform(toVec3(GRASSLAND_PALETTE.rock).multiplyScalar(L.rockTint));
  const uRockHeight = uniform(GRASSLAND_PALETTE.rockHeight);
  const uDetail = uniform(1);
  const uFogR = uniform(600);
  const uFogA = uniform(0.6);
  const uFogOn = uniform(0);
  const uFogK = uniform(FOG_LOOK.terrainDarken);
  const uFogTint = uniform(new THREE.Vector3(...FOG_LOOK.terrainTint));
  const uFogDesat = uniform(FOG_LOOK.terrainDesat);
  const fogFallbackTex = makeSolidTexture(0, 0, 0, 0, THREE.NoColorSpace);
  const fogTexNode = texture(fogFallbackTex);

  const uniforms = {
    uDirt,
    uRock,
    uRockHeight,
    uDetail,
    uGrassAlbedo: { value: tex.grassAlbedo },
    uGrassNormal: { value: tex.grassNormal },
    uDirtAlbedo: { value: tex.dirtAlbedo },
    uDirtNormal: { value: tex.dirtNormal },
    uRockAlbedo: { value: tex.rockAlbedo },
    uRockNormal: { value: tex.rockNormal },
    uRoughTex: { value: tex.roughness },
    uFogTex: {
      get value() { return fogTexNode.value === fogFallbackTex ? null : fogTexNode.value; },
      set value(v) { fogTexNode.value = v || fogFallbackTex; },
    },
    uFogR,
    uFogA,
    uFogOn,
    uFogK,
    uFogTint,
    uFogDesat,
  };
  mat.userData.uniforms = uniforms;

  const computeSurface = () => {
    const vBiome = attribute('biome', 'vec3');
    const wPos = positionWorld;
    const wp = wPos.xz;
    const wNrm = normalize(normalWorld);
    const triRaw = pow(abs(wNrm), vec3(4.0));
    const triW = triRaw.div(max(triRaw.x.add(triRaw.y).add(triRaw.z), 1e-5));

    const nMacro = sfNoise(wp.mul(L.macroScale));
    const nMid = sfNoise(wp.mul(0.35));
    const nFine = sfNoise(wp.mul(L.detailScale));
    const warpUv = vec3(nMacro.sub(0.5), nMid.sub(0.5), 0.0).mul(0.08);

    const slope = float(1.0).sub(clamp(wNrm.y, 0.0, 1.0));
    const s = slope.add(nMid.sub(0.5).mul(L.noiseWarp));

    const dirtLo = float(L.dirtSlope[0]).sub(vBiome.x.mul(L.steppeDirtShift));
    const dirtHi = float(L.dirtSlope[1]).sub(vBiome.x.mul(L.steppeDirtShift * 0.5));
    const rockLo = float(L.rockSlope[0]).sub(vBiome.z.mul(L.hillRockShift));
    const rockHi = float(L.rockSlope[1]).sub(vBiome.z.mul(L.hillRockShift * 0.5));

    const dirtK = smoothstep(dirtLo, dirtHi, s);
    const rockK = max(
      smoothstep(rockLo, rockHi, s),
      smoothstep(uRockHeight, uRockHeight.add(L.rockHeightBlend), wPos.y.add(nMid.sub(0.5).mul(5.0))).mul(0.8),
    );
    const grassUv = wp.mul(L.grassTexScale).add(warpUv.xy);
    return { vBiome, wPos, wp, wNrm, triW, nMacro, nMid, nFine, warpUv, dirtK, rockK, grassUv };
  };

  /** Darkens and desaturates `col` (a var) under the fog-of-war texture at ground position `wp`. */
  const applyFog = (col, wp) => {
    If(uFogOn.greaterThan(0.5), () => {
      const fogUv = wp.mul(float(0.5).div(uFogR)).add(0.5);
      const fa = clamp(fogTexNode.sample(fogUv).a.div(uFogA), 0.0, 1.0);
      const lum = dot(col, vec3(0.299, 0.587, 0.114));
      const fogged = mix(col, vec3(lum), uFogDesat).mul(uFogTint).mul(uFogK);
      col.assign(mix(col, fogged, fa));
    });
  };

  const full = {};
  full.colorNode = Fn(() => {
    const { vBiome, wPos, wp, triW, nMacro, nMid, nFine, warpUv, dirtK, rockK, grassUv } = computeSurface();
    const grassTex = texture(tex.grassAlbedo, grassUv).rgb;
    const dirtTex = sfTriplanar(tex.dirtAlbedo, wPos.add(warpUv), triW, L.dirtTexScale).rgb;
    const rockTex = sfTriplanar(tex.rockAlbedo, wPos, triW, L.rockTexScale).rgb;

    const grass = vertexColor().rgb.mul(grassTex).mul(
      float(1.0 - L.grassVariation * 0.5).add(nMid.mul(0.6).add(nFine.mul(0.4)).mul(L.grassVariation)),
    );
    const dirt = uDirt.mul(dirtTex).mul(float(0.85).add(nMid.mul(0.3)));
    const rock = uRock.mul(rockTex).mul(float(0.82).add(nMacro.mul(0.34)));

    const col = mix(mix(grass, dirt, dirtK), rock, rockK).toVar();
    applyFog(col, wp);
    return vec4(col, 1.0);
  })();

  full.roughnessNode = Fn(() => {
    const { vBiome, wPos, triW, warpUv, dirtK, rockK, grassUv } = computeSurface();
    const rGrass = texture(tex.roughness, grassUv).r.add(vBiome.x.mul(0.04));
    const rDirt = sfTriplanar(tex.roughness, wPos.add(warpUv), triW, L.dirtTexScale).g;
    const rRock = sfTriplanar(tex.roughness, wPos, triW, L.rockTexScale).b;
    return clamp(mix(mix(rGrass, rDirt, dirtK), rRock, rockK), 0.35, 1.0);
  })();

  full.normalNode = Fn(() => {
    const nrm = normalView.toVar();
    If(uDetail.greaterThan(0.001), () => {
      const { wPos, wNrm, triW, warpUv, dirtK, rockK, grassUv } = computeSurface();
      const gn = texture(tex.grassNormal, grassUv).xyz.mul(2.0).sub(1.0);
      const wGrass = vec3(gn.x, gn.z, gn.y.negate());
      const wDirt = sfTriplanarNormal(tex.dirtNormal, wPos.add(warpUv), wNrm, triW, L.dirtTexScale);
      const wRock = sfTriplanarNormal(tex.rockNormal, wPos, wNrm, triW, L.rockTexScale);
      const wPerturb = mix(mix(wGrass, wDirt, dirtK), wRock, rockK);
      const wDelta = wPerturb.sub(wNrm);
      const vDelta = cameraViewMatrix.mul(vec4(wDelta, 0.0)).xyz;
      nrm.assign(normalize(nrm.add(vDelta.mul(uDetail.mul(L.normalStrength * 0.45)))));
    });
    return nrm;
  })();

  // ---- 'lite' (Low preset): the same layer layout and fog, a fraction of the cost.
  const liteBlend = () => {
    const vBiome = attribute('biome', 'vec3');
    const wPos = positionWorld;
    const wp = wPos.xz;
    const nMacro = sfNoise(wp.mul(L.macroScale));
    const nMid = sfNoise(wp.mul(0.35));
    const s = float(1.0).sub(clamp(normalize(normalWorld).y, 0.0, 1.0)).add(nMid.sub(0.5).mul(L.noiseWarp));
    const dirtK = smoothstep(
      float(L.dirtSlope[0]).sub(vBiome.x.mul(L.steppeDirtShift)), float(L.dirtSlope[1]).sub(vBiome.x.mul(L.steppeDirtShift * 0.5)), s);
    const rockK = max(
      smoothstep(float(L.rockSlope[0]).sub(vBiome.z.mul(L.hillRockShift)), float(L.rockSlope[1]).sub(vBiome.z.mul(L.hillRockShift * 0.5)), s),
      smoothstep(uRockHeight, uRockHeight.add(L.rockHeightBlend), wPos.y.add(nMid.sub(0.5).mul(5.0))).mul(0.8),
    );
    return { wp, nMacro, nMid, dirtK, rockK };
  };
  const lite = { normalNode: null };
  lite.colorNode = Fn(() => {
    const { wp, nMacro, nMid, dirtK, rockK } = liteBlend();
    const grass = vertexColor().rgb.mul(texture(tex.grassAlbedo, wp.mul(L.grassTexScale)).rgb)
      .mul(float(1.0 - L.grassVariation * 0.5).add(nMid.mul(L.grassVariation)));
    const dirt = uDirt.mul(texture(tex.dirtAlbedo, wp.mul(L.dirtTexScale)).rgb).mul(float(0.85).add(nMid.mul(0.3)));
    const rv = L.lite.rockVariation;
    const rock = uRock.mul(float(1.0 - rv * 0.5).add(nMacro.mul(0.5).add(nMid.mul(0.5)).mul(rv)));
    const col = mix(mix(grass, dirt, dirtK), rock, rockK).toVar();
    applyFog(col, wp);
    return vec4(col, 1.0);
  })();
  lite.roughnessNode = Fn(() => {
    const { dirtK, rockK } = liteBlend();
    const [rg, rd, rr] = L.lite.roughness;
    return mix(mix(float(rg), float(rd), dirtK), float(rr), rockK);
  })();

  mat.userData.shaders = { full, lite };
  useShader(mat, 'full');
  return mat;
}

function useShader(mat, name) {
  const nodes = mat.userData.shaders[name];
  mat.colorNode = nodes.colorNode;
  mat.roughnessNode = nodes.roughnessNode;
  mat.normalNode = nodes.normalNode;
  mat.userData.shader = name;
  mat.needsUpdate = true;
}

/**
 * Applies the preset's detail strength and shader variant ('lite' | 'full', the preset's terrainShader) to a terrain
 * material. Switching the variant recompiles the material once; the same variant again changes nothing.
 */
export function setTerrainDetail(mat, detail, shader = mat.userData.shader) {
  mat.userData.uniforms.uDetail.value = detail;
  const name = TERRAIN_SHADERS.includes(shader) ? shader : 'full';
  if (name !== mat.userData.shader) useShader(mat, name);
}
