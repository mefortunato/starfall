// Shared procedural trim, wear, and PBR surface textures for structure and city materials (V.2e-a + V.5).
//
// applyTrim(material, 'style') patches a MeshStandardMaterial with onBeforeCompile so its surface gets, in
// model-local space (no UVs needed): panel seams on a tiling grid chosen by the face's dominant axis, a tone
// shift per panel, patched panels and rust streaks (Unbound), dirt toward the base, edge highlights on box
// edges and chamfer facets, plus triplanar PBR normal relief, roughness variation, and micro-grain from
// tileable textures. Emissive materials are never patched, so accent trim keeps its colour.
//
// One uniform, uTrim, is shared by every patched material and follows PRESETS.trimDetail: 0 skips the whole
// block, below TRIM_TUNING.noiseAt the shader skips noise and PBR texture lookups. Styles live in structure-trim-data.js.

import * as THREE from 'three';
import { getQuality, onQualityChange } from './quality.js';
import { STRUCTURE_TEXTURES, TRIM_STYLES, TRIM_TUNING } from './structure-trim-data.js';

/** The uniform every patched material shares (also readable by tests and tools). */
export const trimUniforms = { uTrim: { value: getQuality().trimDetail ?? 0 } };
onQualityChange((p) => { trimUniforms.uTrim.value = p.trimDetail ?? 0; });

function makeSolidTexture(r, g, b, a) {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

let cachedTextures = null;

/** Loads and caches the 4 PBR structure textures (falls back to 1x1 neutral textures in Node or while loading). */
export function loadStructureTextures() {
  if (cachedTextures) return cachedTextures;
  const isBrowser = typeof document !== 'undefined';
  const loader = isBrowser ? new THREE.TextureLoader() : null;

  const loadTex = (url, fallbackRgba) => {
    if (!loader) return makeSolidTexture(...fallbackRgba);
    const tex = loader.load(url);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.colorSpace = THREE.NoColorSpace;
    return tex;
  };

  cachedTextures = {
    aurexNormal: loadTex(STRUCTURE_TEXTURES.aurexNormal, [128, 128, 255, 255]),
    aurexRough: loadTex(STRUCTURE_TEXTURES.aurexRough, [160, 225, 0, 255]),
    unboundNormal: loadTex(STRUCTURE_TEXTURES.unboundNormal, [128, 128, 255, 255]),
    unboundRough: loadTex(STRUCTURE_TEXTURES.unboundRough, [185, 215, 128, 255]),
  };
  return cachedTextures;
}

/** Pure config helper for unit tests and shader setup. */
export function structurePbrConfig(styleName, trimDetail = 1) {
  const style = TRIM_STYLES[styleName];
  if (!style) throw new Error(`unknown trim style ${styleName}`);
  const t = Math.max(0, Math.min(1, Number.isFinite(trimDetail) ? trimDetail : 1));
  const active = t > 0.01;
  const pbr = active && t >= TRIM_TUNING.noiseAt;
  return {
    style: styleName,
    texPack: style.texPack,
    active,
    pbrActive: pbr,
    normalStrength: pbr ? style.normalStrength * Math.min(1, t) : 0,
    roughMix: pbr ? style.roughMix * Math.min(1, t) : 0,
    grainMix: pbr ? style.grainMix * Math.min(1, t) : 0,
  };
}

const f = (v) => (Number.isInteger(v) ? `${v}.0` : String(+v.toFixed(5)));
const v2 = (a) => `vec2(${f(a[0])}, ${f(a[1])})`;
const col = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c) => ((c / 255) ** 2.2);
  return `vec3(${f(+lin((n >> 16) & 255).toFixed(4))}, ${f(+lin((n >> 8) & 255).toFixed(4))}, ${f(+lin(n & 255).toFixed(4))})`;
};

const VERT_DECL = /* glsl */`
attribute vec2 trimEdge;
varying vec3 vTrimPos;
varying vec3 vTrimN;
varying vec2 vTrimUv;
varying vec2 vTrimEdge;
varying vec3 vTrimViewX;
varying vec3 vTrimViewY;
varying vec3 vTrimViewZ;
`;
const VERT_BODY = /* glsl */`
#include <begin_vertex>
vTrimPos = position;
vTrimN = normal;
vTrimUv = uv;
vTrimEdge = trimEdge;
vTrimViewX = normalize((modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xyz);
vTrimViewY = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
vTrimViewZ = normalize((modelViewMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
`;

function fragDecl(s) {
  return /* glsl */`
uniform float uTrim;
uniform sampler2D uStructNormal;
uniform sampler2D uStructRough;
varying vec3 vTrimPos;
varying vec3 vTrimN;
varying vec2 vTrimUv;
varying vec2 vTrimEdge;
varying vec3 vTrimViewX;
varying vec3 vTrimViewY;
varying vec3 vTrimViewZ;
float trimHash(vec2 p) {
  p = fract(p * vec2(443.897, 441.423));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}
float trimNoise(vec2 p) {
  vec2 i = floor(p), q = fract(p);
  q = q * q * (3.0 - 2.0 * q);
  return mix(mix(trimHash(i), trimHash(i + vec2(1.0, 0.0)), q.x), mix(trimHash(i + vec2(0.0, 1.0)), trimHash(i + vec2(1.0, 1.0)), q.x), q.y);
}
vec3 trimWeights(vec3 n) {
  vec3 w = pow(abs(n) + 1e-4, vec3(4.0));
  return w / max(w.x + w.y + w.z, 1e-4);
}
vec4 trimTriplanar(sampler2D tex, vec3 p, vec3 w, float scale) {
  vec4 sx = texture2D(tex, p.zy * scale);
  vec4 sy = texture2D(tex, p.xz * scale);
  vec4 sz = texture2D(tex, p.xy * scale);
  return sx * w.x + sy * w.y + sz * w.z;
}
const vec2 TRIM_PANEL = ${v2(s.panel)};
const float TRIM_TEX_SCALE = ${f(s.texScale)};
const float TRIM_NORMAL_STRENGTH = ${f(s.normalStrength)};
const float TRIM_ROUGH_MIX = ${f(s.roughMix)};
const float TRIM_GRAIN_MIX = ${f(s.grainMix)};
`;
}

function fragColorBody(s) {
  const [c0, c1] = TRIM_TUNING.chamferFacet;
  return /* glsl */`
#include <color_fragment>
float trimDirtAmt = 0.0;
float trimEdgeAmt = 0.0;
float trimStreakAmt = 0.0;
vec3 trimW = trimWeights(normalize(vTrimN));
vec4 trimRoughSample = vec4(0.65, 1.0, 0.0, 1.0);
if (uTrim > 0.01) {
  vec3 tn = normalize(vTrimN);
  vec3 an = abs(tn);
  float maxA = max(an.x, max(an.y, an.z));
  bool isTop = an.y >= maxA;
  bool alongX = an.x > an.z;
  vec2 pc = isTop ? vTrimPos.xz : (alongX ? vTrimPos.zy : vTrimPos.xy);
  float hc = alongX ? vTrimPos.z : vTrimPos.x;
  vec2 cell = pc / TRIM_PANEL;
  vec2 cid = floor(cell) + (isTop ? vec2(11.0, 5.0) : (alongX ? vec2(3.0, 17.0) : vec2(7.0, 2.0)));
  vec2 cf = fract(cell);
  vec3 c = diffuseColor.rgb;
  float hi = step(${f(TRIM_TUNING.noiseAt)}, uTrim);

  // Panel seams, faded out when a cell shrinks under a few pixels so they never shimmer.
  vec2 aa = fwidth(cell) + 1e-4;
  vec2 cd = min(cf, 1.0 - cf);
  vec2 lw = vec2(${f(s.seam)}) / TRIM_PANEL;
  vec2 ln = 1.0 - smoothstep(lw, lw + aa * 1.2, cd);
  float seam = max(ln.x, ln.y) * (1.0 - smoothstep(0.25, 0.7, max(aa.x, aa.y)));

  float ph = trimHash(cid);
  if (hi > 0.5) {
    trimRoughSample = trimTriplanar(uStructRough, vTrimPos, trimW, TRIM_TEX_SCALE);
    c *= mix(1.0, trimRoughSample.g, TRIM_GRAIN_MIX);
    c *= 1.0 + (ph - 0.5) * ${f(s.tone * 2)};
    ${s.patch > 0 ? `float pOn = step(${f(1 - s.patch)}, trimHash(cid + 31.7));
    c = mix(c, ${col(s.patchColor)} * (0.8 + 0.5 * trimHash(cid + 9.1)), pOn * 0.85);` : ''}
    ${s.streak > 0 ? `float sn = trimNoise(vec2(hc * 2.3, 0.7));
    float streak = smoothstep(0.55, 0.9, sn) * (0.4 + 0.6 * trimNoise(vec2(hc * 0.9, vTrimPos.y * 0.35)));
    streak *= (isTop ? 0.0 : 1.0) * smoothstep(0.2, 3.0, vTrimPos.y) * ${f(s.streak)};
    trimStreakAmt = streak;
    c = mix(c, ${col(s.streakColor)}, streak * 0.7);` : ''}
  }
  c *= 1.0 - seam * ${f(s.seamAmt)};

  // Dirt toward the base, ragged by noise when the preset allows it.
  float dn = hi > 0.5 ? trimNoise(pc * 1.7 + 4.0) : 0.5;
  float dirt = 1.0 - smoothstep(0.0, ${f(s.dirtHeight)} * (0.55 + 0.9 * dn), vTrimPos.y);
  trimDirtAmt = dirt;
  c = mix(c, ${col(s.dirtColor)}, dirt * ${f(s.dirtAmt)});

  // Edge highlight: box edges from the face UVs, chamfer facets from the normal.
  float eg = 0.0;
  if (vTrimEdge.x > 0.0) {
    vec2 ed = min(vTrimUv, 1.0 - vTrimUv) * vTrimEdge;
    eg = 1.0 - smoothstep(${f(s.edgeWidth * 0.4)}, ${f(s.edgeWidth)}, min(ed.x, ed.y));
  }
  eg = max(eg, smoothstep(${f(c0)}, ${f(c1)}, 1.0 - maxA));
  trimEdgeAmt = eg;
  c = mix(c, ${col(s.edgeColor)}, eg * ${f(s.edgeAmt)});

  diffuseColor.rgb = mix(diffuseColor.rgb, c, min(1.0, uTrim * 1.5));
}
`;
}

const FRAG_ROUGHNESS_BODY = /* glsl */`
#include <roughnessmap_fragment>
if (uTrim >= ${f(TRIM_TUNING.noiseAt)}) {
  float trimFade = min(1.0, uTrim);
  roughnessFactor = mix(roughnessFactor, clamp(trimRoughSample.r, 0.18, 0.98), TRIM_ROUGH_MIX * trimFade);
  roughnessFactor = mix(roughnessFactor, 0.95, clamp(trimDirtAmt * 0.55 + trimStreakAmt * 0.45, 0.0, 1.0) * trimFade);
  roughnessFactor = mix(roughnessFactor, 0.25, trimEdgeAmt * 0.35 * trimFade);
}
`;

const FRAG_NORMAL_BODY = /* glsl */`
#include <normal_fragment_maps>
if (uTrim >= ${f(TRIM_TUNING.noiseAt)}) {
  float trimFade = min(1.0, uTrim);
  vec2 nX = texture2D(uStructNormal, vTrimPos.zy * TRIM_TEX_SCALE).xy * 2.0 - 1.0;
  vec2 nY = texture2D(uStructNormal, vTrimPos.xz * TRIM_TEX_SCALE).xy * 2.0 - 1.0;
  vec2 nZ = texture2D(uStructNormal, vTrimPos.xy * TRIM_TEX_SCALE).xy * 2.0 - 1.0;
  vec3 localPerturb = vec3(
    nY.x * trimW.y + nZ.x * trimW.z,
    nX.y * trimW.x + nZ.y * trimW.z,
    nX.x * trimW.x + nY.y * trimW.y
  ) * (TRIM_NORMAL_STRENGTH * trimFade);
  vec3 viewPerturb = vTrimViewX * localPerturb.x + vTrimViewY * localPerturb.y + vTrimViewZ * localPerturb.z;
  normal = normalize(normal + viewPerturb);
}
`;

/** Patches one material (or each of an array) with a trim style + V.5 PBR textures. Returns the first for chaining. */
export function applyTrim(materials, styleName) {
  const style = TRIM_STYLES[styleName];
  if (!style) throw new Error(`unknown trim style ${styleName}`);
  const textures = loadStructureTextures();
  const normalTex = style.texPack === 'aurex' ? textures.aurexNormal : textures.unboundNormal;
  const roughTex = style.texPack === 'aurex' ? textures.aurexRough : textures.unboundRough;
  const list = Array.isArray(materials) ? materials : [materials];
  const decl = fragDecl(style), colorBody = fragColorBody(style);
  for (const m of list) {
    m.userData.trim = styleName;
    m.userData.trimPbr = style.texPack;
    m.customProgramCacheKey = () => `trim:${styleName}:pbr`;
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTrim = trimUniforms.uTrim;
      shader.uniforms.uStructNormal = { value: normalTex };
      shader.uniforms.uStructRough = { value: roughTex };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${VERT_DECL}`)
        .replace('#include <begin_vertex>', VERT_BODY);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${decl}`)
        .replace('#include <color_fragment>', colorBody)
        .replace('#include <roughnessmap_fragment>', FRAG_ROUGHNESS_BODY)
        .replace('#include <normal_fragment_maps>', FRAG_NORMAL_BODY);
    };
    m.needsUpdate = true;
  }
  return list[0];
}

/** Which style a material carries (tests, tools). */
export const trimStyleOf = (m) => m.userData?.trim ?? null;
