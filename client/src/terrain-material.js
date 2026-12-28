// Terrain material: photoscanned layers (grass, stony earth, stratified cliff) blended by their own height maps, so
// stones poke through grass and moss sits on rock ledges. Each layer mixes a near and a rotated far scale to hide tiling;
// cliffs are projected from the side so the strata run level around the whole map. The albedo scans are colour-neutral
// (tools/textures/build-scan-textures.py), so the biome palette still decides the hue. Normals come from the shared height
// function; fog of war stays intact.

import * as THREE from 'three';
import { MeshLambertNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import {
  Fn, uniform, attribute, texture, positionWorld, positionView, normalWorld, normalView,
  cameraViewMatrix, normalLocal, positionLocal, varying, vertexColor, floor, fract, mix, smoothstep, clamp, abs,
  pow, max, dot, normalize, vec2, vec3, vec4, float, If,
} from 'three/tsl';
import { GRASSLAND_PALETTE } from '../../shared/terrain.js';
import { VISION_UI } from './vision-ui-data.js';
import { GROUND_LOOK as GL, GROUND_MAP } from './ground-data.js';

const FOG_LOOK = VISION_UI.fog;

/** Blend & PBR texture tunables (data). Slopes are 1 - normal.y: 0 flat, ~0.3 = 45 degrees. */
export const TERRAIN_LOOK = Object.freeze({
  dirtSlope: [0.1, 0.27],    // grass gives way to stony earth between these slopes
  rockSlope: [0.2, 0.36],     // earth gives way to cliff
  rockHeightBlend: 8,         // m over which hill crests fade to bare stony ground above GRASSLAND_PALETTE.rockHeight
  crestDirt: 0.42,            // how bare those crests get
  noiseWarp: 0.09,            // slope jitter from noise so the edges between layers are not contour lines
  patchDirt: 0.24,           // bare earth patches on level ground (share of the noise range)
  grassVariation: 0.34,       // brightness patchiness of grass
  detailScale: 1.7,           // 1/m of the procedural micro-detail noise
  rockPatch: 0.6, rockStreak: 0.3,   // cliff: strength of the large light and dark patches and of the run-off streaks
  rockTint: 0.92,             // rock brightness
  macroScale: 0.012,          // 1/m of the large-scale tint noise
  albedoGain: 4.59,           // 1 / mean linear value of the neutral albedo scans (0.5 ^ 2.2)
  grassTexScale: 0.3,         // 1/m of the grass scan (~3.3 m)
  dirtTexScale: 0.24,         // 1/m of the earth scan (~4.2 m)
  rockTexScale: 0.085,        // 1/m of the cliff scan (~12 m)
  farScale: 0.21,             // scale of the far sample of each layer, relative to the near one
  farRange: [10, 70],         // m over which the far sample takes over
  farMix: 0.72,
  heightBlend: 0.55,          // how strongly the layers' height maps shape the seams
  ledgeMoss: 0.75,            // grass on upward-facing cliff ledges
  grade: Object.freeze({ grass: [0.93, 0.81, 0.76], dry: [1.12, 0.96, 0.78], earth: [0.6, 0.74, 0.86], rockWarm: [1.12, 1.0, 0.86], rockCool: [0.84, 0.92, 1.02] }),
  normalStrength: 1.15,       // normal perturbation strength at uDetail = 1
  steppeDirtShift: 0.04,      // Dry Steppe exposes earth on gentler slopes
  hillRockShift: 0.05,        // Rolling Foothills exposes rock earlier
  // The 'lite' shader (Low preset): grass and dirt are one planar sample each, rock is untextured, roughness is
  // per layer, and there are no detail normals. About 2 texture samples and 2 noise lookups a pixel.
  lite: Object.freeze({
    grassTint: [0.68, 1.0, 0.44],  // no grass field on Low, so the ground itself carries the green
    roughness: [0.95, 0.9, 0.82], // grass, dirt, rock
    rockVariation: 0.4,           // brightness patchiness of untextured rock (from the macro and mid noise)
  }),
});

/** Terrain shader variants a quality preset can pick (preset field terrainShader). */
export const TERRAIN_SHADERS = Object.freeze(['lite', 'full']);

export const TERRAIN_TEXTURES = Object.freeze({
  grassAlbedo: '/textures/grass_albedo.webp',
  grassNormal: '/textures/grass_normal.webp',
  dirtAlbedo: '/textures/dirt_albedo.webp',
  dirtNormal: '/textures/dirt_normal.webp',
  rockAlbedo: '/textures/rock_albedo.webp',
  rockNormal: '/textures/rock_normal.webp',
  roughness: '/textures/terrain_roughness.webp',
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
    tex.anisotropy = 8;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.colorSpace = colorSpace;
    return tex;
  };

  cachedTextures = {
    grassAlbedo: loadTex(TERRAIN_TEXTURES.grassAlbedo, THREE.SRGBColorSpace, [128, 128, 128, 255]),
    grassNormal: loadTex(TERRAIN_TEXTURES.grassNormal, THREE.NoColorSpace, [128, 128, 128, 255]),
    dirtAlbedo: loadTex(TERRAIN_TEXTURES.dirtAlbedo, THREE.SRGBColorSpace, [128, 128, 128, 255]),
    dirtNormal: loadTex(TERRAIN_TEXTURES.dirtNormal, THREE.NoColorSpace, [128, 128, 128, 255]),
    rockAlbedo: loadTex(TERRAIN_TEXTURES.rockAlbedo, THREE.SRGBColorSpace, [128, 128, 128, 255]),
    rockNormal: loadTex(TERRAIN_TEXTURES.rockNormal, THREE.NoColorSpace, [128, 128, 128, 255]),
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

export const groundNoise = sfNoise;

/** The noise behind the bare-earth patches at ground position `wp`; the grass field uses the same one (0 grass .. 1 bare). */
export function bareEarth(wp, dryness) {
  const L = TERRAIN_LOOK;
  const nPatch = sfNoise(wp.mul(0.075).add(9.0)).toVar();
  const nMid = sfNoise(wp.mul(0.35)).toVar();
  const bare = smoothstep(1.0 - L.patchDirt, 1.0 - L.patchDirt * 0.35, nPatch.mul(0.7).add(nMid.mul(0.3)).add(dryness.mul(0.12)));
  return { nPatch, nMid, bare };
}

/** Two scales of one map: the near one, and a larger rotated copy that takes over with distance (no visible tiling). */
const layer = (tex, uvN, far) => {
  const L = TERRAIN_LOOK;
  const uvF = vec2(uvN.x.mul(0.8).sub(uvN.y.mul(0.6)), uvN.x.mul(0.6).add(uvN.y.mul(0.8))).mul(L.farScale).add(0.37);
  return mix(texture(tex, uvN), texture(tex, uvF), far);
};
const slopeOf = (t) => t.xy.mul(2.0).sub(1.0);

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

  const noMap = makeSolidTexture(0, 0, 0, 0, THREE.NoColorSpace);
  const mapNode = texture(noMap);        // ground-map.js; a zero alpha says it is not there yet
  /** Canopy, far shade and wetness at a ground point. */
  const mapAt = (wPos) => {
    const m = mapNode.sample(wPos.xz.div(GROUND_MAP.reach * 2).add(0.5)).toVar();
    const above = wPos.y.sub(m.b);
    return {
      canopy: m.r, on: m.a,
      shade: mix(1.0, GL.farShade, m.g.mul(smoothstep(GL.farShadeRange[0], GL.farShadeRange[1], positionView.length()))),
      wet: smoothstep(GL.wet.rise[1], GL.wet.rise[0], above).mul(m.a),
      under: smoothstep(0.0, -0.1, above).mul(m.a), above,
    };
  };

  const uniforms = {
    uGroundMap: { get value() { return mapNode.value; }, set value(v) { mapNode.value = v || noMap; } },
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

  // One expression graph feeds colour, roughness and normal, so each texture is read once per pixel.
  const surface = (() => {
    const G = L.grade;
    const vBiome = attribute('biome', 'vec3');
    const wPos = positionWorld, wp = wPos.xz;
    const wNrm = normalize(normalWorld).toVar();
    const nMacro = sfNoise(wp.mul(L.macroScale)).toVar();
    const { nPatch, nMid, bare } = bareEarth(wp, vBiome.x);
    const nFine = sfNoise(wp.mul(L.detailScale)).toVar();
    const far = smoothstep(L.farRange[0], L.farRange[1], positionView.length()).mul(L.farMix).toVar();

    // Layer masks before height blending.
    const s = float(1.0).sub(clamp(wNrm.y, 0.0, 1.0)).add(nMid.sub(0.5).add(nPatch.sub(0.5)).mul(L.noiseWarp)).toVar();
    const crest = smoothstep(uRockHeight, uRockHeight.add(L.rockHeightBlend), wPos.y.add(nPatch.sub(0.5).mul(14.0))).mul(L.crestDirt);
    const dirtM = max(max(smoothstep(float(L.dirtSlope[0]).sub(vBiome.x.mul(L.steppeDirtShift)), float(L.dirtSlope[1]).sub(vBiome.x.mul(L.steppeDirtShift * 0.5)), s), crest), bare);
    const rockM = smoothstep(float(L.rockSlope[0]).sub(vBiome.z.mul(L.hillRockShift)), float(L.rockSlope[1]).sub(vBiome.z.mul(L.hillRockShift * 0.5)), s);

    // Cliffs: side projections, bent a little so the strata are not ruler-straight.
    const bend = nPatch.sub(0.5).mul(3.2).add(nMacro.mul(5.0));
    const rUvX = vec2(wPos.z, wPos.y.add(bend)).mul(L.rockTexScale), rUvZ = vec2(wPos.x, wPos.y.add(bend)).mul(L.rockTexScale);
    const side = pow(abs(wNrm.xz).add(1e-4), vec2(4.0));
    const wx = side.x.div(side.x.add(side.y)).toVar();
    const farR = far.mul(0.55);

    const gUv = wp.mul(L.grassTexScale).add(vec2(nMacro, nMid).mul(0.12)), dUv = wp.mul(L.dirtTexScale).add(vec2(nMid, nMacro).mul(0.08));
    const gN = layer(tex.grassNormal, gUv, far).toVar(), dN = layer(tex.dirtNormal, dUv, far).toVar();
    const rNx = layer(tex.rockNormal, rUvX, farR).toVar(), rNz = layer(tex.rockNormal, rUvZ, farR).toVar();
    const rH = mix(rNz.b, rNx.b, wx);

    // Height blending: near a seam the taller surface wins.
    const seam = (m, up, low) => { const k = m.add(up.sub(low).mul(L.heightBlend).mul(m.mul(float(1.0).sub(m)).mul(4.0))); return smoothstep(0.32, 0.68, k); };
    const dirtK = seam(dirtM, dN.b, gN.b).toVar();
    const rockK = seam(rockM, rH, dN.b).toVar();

    // World-space slope of each layer's detail (UDN blend: added to the geometric normal).
    const gS = slopeOf(gN), dS = slopeOf(dN), rxS = slopeOf(rNx), rzS = slopeOf(rNz);
    const gP = vec3(gS.x, 0.0, gS.y).mul(0.8), dP = vec3(dS.x, 0.0, dS.y);
    const rP = mix(vec3(rzS.x, rzS.y, 0.0), vec3(0.0, rxS.y, rxS.x), wx).mul(1.35);
    const ledge = smoothstep(0.18, 0.62, wNrm.y.add(rP.y.mul(0.75)).add(nMid.sub(0.5).mul(0.35))).mul(rockK).mul(L.ledgeMoss).toVar();
    const bump = mix(mix(gP, dP, max(dirtK, mapAt(wPos).under)), rP, rockK.mul(float(1.0).sub(ledge.mul(0.5)))).mul(float(1.0).sub(mapAt(wPos).under.mul(0.85)).mul(float(1.0).sub(mapAt(wPos).wet.mul(0.6)))).toVar();

    // Colour.
    const gain = L.albedoGain;
    const dry = smoothstep(0.45, 0.85, nPatch.mul(0.5).add(nMacro.mul(0.5)).add(vBiome.x.mul(0.2)));
    const grass = vertexColor().rgb.mul(mix(vec3(...G.grass), vec3(...G.dry), dry)).mul(layer(tex.grassAlbedo, gUv, far).rgb.mul(gain))
      .mul(float(1.0 - L.grassVariation * 0.5).add(nMid.mul(0.6).add(nFine.mul(0.4)).mul(L.grassVariation)))
      .mul(mix(GL.sward, 1.0, smoothstep(3.0, 26.0, positionView.length()))).toVar();
    const dirt = uDirt.mul(vec3(...G.earth)).mul(layer(tex.dirtAlbedo, dUv, far).rgb.mul(gain)).mul(float(0.7).add(nPatch.mul(0.4)));
    const rockTex = mix(layer(tex.rockAlbedo, rUvZ, farR).rgb, layer(tex.rockAlbedo, rUvX, farR).rgb, wx).mul(gain);
    const rock = uRock.mul(rockTex).mul(mix(vec3(...G.rockWarm), vec3(...G.rockCool), smoothstep(0.3, 0.7, nMacro))).mul(float(0.62).add(rH.mul(0.5)))
      // Big weathered patches, and dark streaks where water runs down the face.
      .mul(groundNoise(vec2(wPos.x.add(wPos.z).mul(0.045), wPos.y.mul(0.07))).mul(L.rockPatch).add(1.0 - L.rockPatch * 0.5))
      .mul(float(1.0).sub(smoothstep(0.55, 0.8, groundNoise(vec2(wPos.x.sub(wPos.z).mul(0.23).add(groundNoise(wPos.xz.mul(0.09).add(wPos.y.mul(0.12))).mul(2.2)), wPos.y.mul(0.05)))).mul(L.rockStreak)));
    // Under trees the grass gives way to old leaves; banks are wet, the bed of a pond is mud.
    const map = mapAt(wPos);
    const litterK = smoothstep(0.25, 0.85, map.canopy.add(nMid.sub(0.5).mul(0.5)).add(dN.b.sub(0.5).mul(0.35))).mul(GL.litterMix).mul(mix(1.0, GL.litterFar.keep, smoothstep(GL.litterFar.range[0], GL.litterFar.range[1], positionView.length()))).toVar();
    const dirtTex = layer(tex.dirtAlbedo, dUv, far).rgb.mul(gain);
    const litter = vec3(...GL.litter).mul(dirtTex.mul(0.7).add(0.3)).mul(float(0.75).add(nFine.mul(0.5)));
    const soil = mix(mix(mix(grass, vec3(...GL.shade.tint).mul(dot(grass, vec3(0.3, 0.6, 0.1))), map.canopy.mul(GL.shade.mix)), litter, litterK), dirt, dirtK);
    const mud = vec3(...GL.mud).mul(dirtTex.mul(0.6).add(0.4));
    // Above the waterline a ragged strip of sand and silt that no grass holds.
    const ragged = nMid.sub(0.5).add(nFine.sub(0.5).mul(0.6)).add(dN.b.sub(0.5).mul(0.35)).mul(GL.shore.ragged);
    const shoreK = smoothstep(GL.shore.rise[1], GL.shore.rise[0], map.above.add(ragged)).mul(map.on);
    const sand = vec3(...GL.shore.color).mul(dirtTex.mul(0.75).add(0.25)).mul(float(0.8).add(nFine.mul(0.4)));
    const col = mix(mix(mix(soil, sand, shoreK), mud, map.under), rock, rockK);
    const color = mix(col, grass.mul(0.8), ledge).mul(map.shade).mul(float(1.0).sub(map.wet.mul(1 - GL.wet.dark)));

    const rGrass = layer(tex.roughness, gUv, far).r, rDirt = layer(tex.roughness, dUv, far).g;
    const rRock = mix(texture(tex.roughness, rUvZ).b, texture(tex.roughness, rUvX).b, wx);
    const rough = clamp(mix(mix(rGrass, rDirt.mul(0.4).add(0.52), dirtK), rRock, rockK).mul(float(1.0).sub(map.wet.mul(1 - GL.wet.gloss))), 0.2, 1.0).max(map.under);   // the glitter belongs to the water, not to its bed
    return { wp, color, rough, bump, canopy: map.canopy };
  })();

  const full = {};
  full.colorNode = Fn(() => {
    const col = surface.color.toVar();
    applyFog(col, surface.wp);
    return vec4(col, 1.0);
  })();
  // Sun-lit leaves overhead give the shade below them a warm green light.
  full.emissiveNode = surface.color.mul(vec3(...GL.bounce)).mul(surface.canopy);
  full.roughnessNode = surface.rough;
  full.normalNode = normalize(normalView.add(cameraViewMatrix.mul(vec4(surface.bump, 0.0)).xyz.mul(uDetail.mul(L.normalStrength))));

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
      smoothstep(uRockHeight, uRockHeight.add(L.rockHeightBlend), wPos.y.add(nMid.sub(0.5).mul(5.0))).mul(0.5),
    );
    return { wp, nMacro, nMid, dirtK, rockK };
  };
  const lite = { normalNode: null };
  lite.colorNode = Fn(() => {
    const { wp, nMacro, nMid, dirtK, rockK } = liteBlend();
    const grass = vertexColor().rgb.mul(texture(tex.grassAlbedo, wp.mul(L.grassTexScale)).rgb.mul(L.albedoGain)).mul(vec3(...L.grade.grass)).mul(vec3(...L.lite.grassTint))
      .mul(float(1.0 - L.grassVariation * 0.5).add(nMid.mul(L.grassVariation)));
    const dirt = uDirt.mul(vec3(...L.grade.earth)).mul(texture(tex.dirtAlbedo, wp.mul(L.dirtTexScale)).rgb.mul(L.albedoGain)).mul(float(0.85).add(nMid.mul(0.3)));
    const rv = L.lite.rockVariation;
    const rock = uRock.mul(float(1.0 - rv * 0.5).add(nMacro.mul(0.5).add(nMid.mul(0.5)).mul(rv)));
    const map = mapAt(positionWorld);
    const col = mix(mix(mix(mix(grass, vec3(...GL.litter), map.canopy.mul(GL.litterMix * 0.5)), dirt, dirtK), vec3(...GL.mud), map.under), rock, rockK)
      .mul(map.shade).mul(float(1.0).sub(map.wet.mul(1 - GL.wet.dark))).toVar();
    applyFog(col, wp);
    return vec4(col, 1.0);
  })();
  lite.roughnessNode = Fn(() => {
    const [rg, rd, rr] = L.lite.roughness, steep = float(1.0).sub(clamp(normalize(normalWorld).y, 0.0, 1.0));   // from the slope alone: no second round of noise
    return mix(mix(float(rg), float(rd), smoothstep(L.dirtSlope[0], L.dirtSlope[1], steep)), float(rr), smoothstep(L.rockSlope[0], L.rockSlope[1], steep));
  })();

  // The land beyond the loaded chunks with 'lite': the same colours without the noise and textures nobody can see from there, worked
  // out per vertex, so that a pixel costs next to nothing.
  const far = new MeshLambertNodeMaterial();
  const farColor = Fn(() => {
    const vBiome = attribute('biome', 'vec3'), s = float(1.0).sub(normalLocal.y), m = mapNode.sample(positionLocal.xz.div(GROUND_MAP.reach * 2).add(0.5)).level(0);
    const dirtK = smoothstep(float(L.dirtSlope[0]).sub(vBiome.x.mul(L.steppeDirtShift)), float(L.dirtSlope[1]).sub(vBiome.x.mul(L.steppeDirtShift * 0.5)), s);
    const rockK = max(smoothstep(L.rockSlope[0], L.rockSlope[1], s), smoothstep(uRockHeight, uRockHeight.add(L.rockHeightBlend), positionLocal.y).mul(0.5));
    const grass = attribute('color', 'vec3').mul(vec3(...L.grade.grass)).mul(vec3(...L.lite.grassTint));
    return mix(mix(mix(grass, vec3(...GL.litter), m.r.mul(GL.litterMix * 0.5)), uDirt.mul(vec3(...L.grade.earth)), dirtK), uRock, rockK).mul(mix(1.0, GL.farShade, m.g));
  });
  const farShaded = varying(farColor());
  far.colorNode = Fn(() => { const col = farShaded.toVar(); applyFog(col, positionWorld.xz); return vec4(col, 1.0); })();
  mat.addEventListener('dispose', () => far.dispose());

  mat.userData.shaders = { full, lite };
  mat.userData.far = far;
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

/** The material for land beyond the loaded chunks: a cheap one with the 'lite' shader, else the terrain material itself. */
export function farGroundMaterial(mat) { return mat.userData.shader === 'lite' ? mat.userData.far : mat; }

/** Gives the terrain material the arena's canopy and water map (GroundMap.texture). */
export function setGroundMap(mat, tex) { mat.userData.uniforms.uGroundMap.value = tex; }

/**
 * Applies the preset's detail strength and shader variant ('lite' | 'full', the preset's terrainShader) to a terrain
 * material. Switching the variant recompiles the material once; the same variant again changes nothing.
 */
export function setTerrainDetail(mat, detail, shader = mat.userData.shader) {
  mat.userData.uniforms.uDetail.value = detail;
  const name = TERRAIN_SHADERS.includes(shader) ? shader : 'full';
  if (name !== mat.userData.shader) useShader(mat, name);
}
