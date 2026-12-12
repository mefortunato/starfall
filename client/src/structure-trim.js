// Shared procedural trim and wear for structure and city materials (V.2e-a).
//
// applyTrim(material, 'style') patches a MeshStandardMaterial with onBeforeCompile so its colour gets, in
// model-local space (no textures, no UVs needed): panel seams on a tiling grid chosen by the face's dominant
// axis, a tone shift per panel, patched panels and rust streaks (Unbound), dirt toward the base, and edge
// highlights on box edges (from the box face's own UVs plus the `trimEdge` attribute the kit builder writes)
// and on chamfer facets (from the normal). Emissive materials are never patched, so accent trim keeps its colour.
//
// One uniform, uTrim, is shared by every patched material and follows PRESETS.trimDetail: 0 skips the whole
// block, below TRIM_TUNING.noiseAt the shader does no noise lookups. Styles live in structure-trim-data.js.

import { getQuality, onQualityChange } from './quality.js';
import { TRIM_STYLES, TRIM_TUNING } from './structure-trim-data.js';

/** The uniform every patched material shares (also readable by tests and tools). */
export const trimUniforms = { uTrim: { value: getQuality().trimDetail ?? 0 } };
onQualityChange((p) => { trimUniforms.uTrim.value = p.trimDetail ?? 0; });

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
`;
const VERT_BODY = /* glsl */`
#include <begin_vertex>
vTrimPos = position;
vTrimN = normal;
vTrimUv = uv;
vTrimEdge = trimEdge;
`;

function fragDecl(s) {
  return /* glsl */`
uniform float uTrim;
varying vec3 vTrimPos;
varying vec3 vTrimN;
varying vec2 vTrimUv;
varying vec2 vTrimEdge;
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
const vec2 TRIM_PANEL = ${v2(s.panel)};
`;
}

function fragBody(s) {
  const [c0, c1] = TRIM_TUNING.chamferFacet;
  return /* glsl */`
#include <color_fragment>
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
    c *= 1.0 + (ph - 0.5) * ${f(s.tone * 2)};
    ${s.patch > 0 ? `float pOn = step(${f(1 - s.patch)}, trimHash(cid + 31.7));
    c = mix(c, ${col(s.patchColor)} * (0.8 + 0.5 * trimHash(cid + 9.1)), pOn * 0.85);` : ''}
    ${s.streak > 0 ? `float sn = trimNoise(vec2(hc * 2.3, 0.7));
    float streak = smoothstep(0.55, 0.9, sn) * (0.4 + 0.6 * trimNoise(vec2(hc * 0.9, vTrimPos.y * 0.35)));
    streak *= (isTop ? 0.0 : 1.0) * smoothstep(0.2, 3.0, vTrimPos.y) * ${f(s.streak)};
    c = mix(c, ${col(s.streakColor)}, streak * 0.7);` : ''}
  }
  c *= 1.0 - seam * ${f(s.seamAmt)};

  // Dirt toward the base, ragged by noise when the preset allows it.
  float dn = hi > 0.5 ? trimNoise(pc * 1.7 + 4.0) : 0.5;
  float dirt = 1.0 - smoothstep(0.0, ${f(s.dirtHeight)} * (0.55 + 0.9 * dn), vTrimPos.y);
  c = mix(c, ${col(s.dirtColor)}, dirt * ${f(s.dirtAmt)});

  // Edge highlight: box edges from the face UVs, chamfer facets from the normal.
  float eg = 0.0;
  if (vTrimEdge.x > 0.0) {
    vec2 ed = min(vTrimUv, 1.0 - vTrimUv) * vTrimEdge;
    eg = 1.0 - smoothstep(${f(s.edgeWidth * 0.4)}, ${f(s.edgeWidth)}, min(ed.x, ed.y));
  }
  eg = max(eg, smoothstep(${f(c0)}, ${f(c1)}, 1.0 - maxA));
  c = mix(c, ${col(s.edgeColor)}, eg * ${f(s.edgeAmt)});

  diffuseColor.rgb = mix(diffuseColor.rgb, c, min(1.0, uTrim * 1.5));
}
`;
}

/** Patches one material (or each of an array) with a trim style. Returns the first for chaining. */
export function applyTrim(materials, styleName) {
  const style = TRIM_STYLES[styleName];
  if (!style) throw new Error(`unknown trim style ${styleName}`);
  const list = Array.isArray(materials) ? materials : [materials];
  const decl = fragDecl(style), body = fragBody(style);
  for (const m of list) {
    m.userData.trim = styleName;
    m.customProgramCacheKey = () => `trim:${styleName}`;
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTrim = trimUniforms.uTrim;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${VERT_DECL}`)
        .replace('#include <begin_vertex>', VERT_BODY);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${decl}`)
        .replace('#include <color_fragment>', body);
    };
    m.needsUpdate = true;
  }
  return list[0];
}

/** Which style a material carries (tests, tools). */
export const trimStyleOf = (m) => m.userData?.trim ?? null;
