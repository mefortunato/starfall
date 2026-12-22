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
import {
  Fn, uniform, attribute, texture, positionLocal, normalLocal, normalView,
  modelViewMatrix, uv, floor, fract, dot, mix, smoothstep, step, clamp, abs,
  pow, min, max, fwidth, normalize, vec2, vec3, vec4, float, select, If,
} from 'three/tsl';
import { getQuality, onQualityChange } from './quality.js';
import { STRUCTURE_TEXTURES, TRIM_STYLES, TRIM_TUNING } from './structure-trim-data.js';

/** The uniform every patched material shares (also readable by tests and tools). */
export const trimUniforms = { uTrim: uniform(getQuality().trimDetail ?? 0) };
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
    tex.anisotropy = 8;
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

const linVec3 = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c) => (c / 255) ** 2.2;
  return vec3(lin((n >> 16) & 255), lin((n >> 8) & 255), lin(n & 255));
};

const trimHash = Fn(([p]) => {
  const p2 = fract(p.mul(vec2(443.897, 441.423))).toVar();
  p2.addAssign(dot(p2, p2.yx.add(19.19)));
  return fract(p2.x.add(p2.y).mul(p2.x));
});

const trimNoise = Fn(([p]) => {
  const i = floor(p);
  const q = fract(p);
  const u = q.mul(q).mul(float(3.0).sub(q.mul(2.0)));
  return mix(
    mix(trimHash(i), trimHash(i.add(vec2(1, 0))), u.x),
    mix(trimHash(i.add(vec2(0, 1))), trimHash(i.add(vec2(1, 1))), u.x),
    u.y,
  );
});

const trimWeights = (n) => {
  const w = pow(abs(n).add(1e-4), vec3(4.0));
  return w.div(max(w.x.add(w.y).add(w.z), 1e-4));
};

const trimTriplanar = (tex, p, w, scale) => {
  const sx = texture(tex, p.zy.mul(scale));
  const sy = texture(tex, p.xz.mul(scale));
  const sz = texture(tex, p.xy.mul(scale));
  return sx.mul(w.x).add(sy.mul(w.y)).add(sz.mul(w.z));
};

function makeTrimNodes(baseColor, baseRoughness, s, normalTex, roughTex) {
  const [c0, c1] = TRIM_TUNING.chamferFacet;
  const uTrim = trimUniforms.uTrim;

  const evalTrim = () => {
    const pos = positionLocal;
    const tn = normalize(normalLocal);
    const an = abs(tn);
    const maxA = max(an.x, max(an.y, an.z));
    const isTop = an.y.greaterThanEqual(maxA);
    const alongX = an.x.greaterThan(an.z);
    const pc = select(isTop, pos.xz, select(alongX, pos.zy, pos.xy));
    const hc = select(alongX, pos.z, pos.x);
    const trimW = trimWeights(tn);
    const trimUv = uv();
    const trimEdge = attribute('trimEdge', 'vec2');

    const col = vec3(baseColor.r, baseColor.g, baseColor.b).toVar();
    const dirtAmt = float(0.0).toVar();
    const edgeAmt = float(0.0).toVar();
    const streakAmt = float(0.0).toVar();
    const roughSample = vec4(0.65, 1.0, 0.0, 1.0).toVar();

    If(uTrim.greaterThan(0.01), () => {
      const panel = vec2(s.panel[0], s.panel[1]);
      const cell = pc.div(panel);
      const cid = floor(cell).add(select(isTop, vec2(11.0, 5.0), select(alongX, vec2(3.0, 17.0), vec2(7.0, 2.0))));
      const cf = fract(cell);
      const c = col.toVar();
      const hi = step(TRIM_TUNING.noiseAt, uTrim);

      const aa = fwidth(cell).add(1e-4);
      const cd = min(cf, vec2(1.0).sub(cf));
      const lw = vec2(s.seam).div(panel);
      const ln = vec2(1.0).sub(smoothstep(lw, lw.add(aa.mul(1.2)), cd));
      const seam = max(ln.x, ln.y).mul(float(1.0).sub(smoothstep(0.25, 0.7, max(aa.x, aa.y))));

      const ph = trimHash(cid);
      If(hi.greaterThan(0.5), () => {
        roughSample.assign(trimTriplanar(roughTex, pos, trimW, s.texScale));
        c.mulAssign(mix(1.0, roughSample.g.mul(s.texPack === 'unbound' ? 1.6 : 1.06), s.grainMix));
        c.assign(mix(c, linVec3(s.edgeColor), roughSample.b.mul(s.texPack === 'aurex' ? s.edgeAmt * 0.7 : 0.0)));   // worn panel rims
        c.mulAssign(float(1.0).add(ph.sub(0.5).mul(s.tone * 2)));
        if (s.patch > 0) {
          const pOn = step(1 - s.patch, trimHash(cid.add(31.7)));
          c.assign(mix(c, linVec3(s.patchColor).mul(float(0.8).add(trimHash(cid.add(9.1)).mul(0.5))), pOn.mul(0.85)));
        }
        if (s.streak > 0) {
          const sn = trimNoise(vec2(hc.mul(2.3), 0.7));
          const streak = smoothstep(0.55, 0.9, sn)
            .mul(float(0.4).add(trimNoise(vec2(hc.mul(0.9), pos.y.mul(0.35))).mul(0.6)))
            .mul(select(isTop, 0.0, 1.0))
            .mul(smoothstep(0.2, 3.0, pos.y))
            .mul(s.streak);
          streakAmt.assign(streak);
          c.assign(mix(c, linVec3(s.streakColor), streak.mul(0.7)));
        }
      });
      c.mulAssign(float(1.0).sub(seam.mul(s.seamAmt)));

      const dn = select(hi.greaterThan(0.5), trimNoise(pc.mul(1.7).add(4.0)), 0.5);
      const dirt = float(1.0).sub(smoothstep(0.0, float(s.dirtHeight).mul(float(0.55).add(dn.mul(0.9))), pos.y));
      dirtAmt.assign(dirt);
      c.assign(mix(c, linVec3(s.dirtColor), dirt.mul(s.dirtAmt)));

      const eg = float(0.0).toVar();
      If(trimEdge.x.greaterThan(0.0), () => {
        const ed = min(trimUv, vec2(1.0).sub(trimUv)).mul(trimEdge);
        eg.assign(float(1.0).sub(smoothstep(s.edgeWidth * 0.4, s.edgeWidth, min(ed.x, ed.y))));
      });
      eg.assign(max(eg, smoothstep(c0, c1, float(1.0).sub(maxA))));
      edgeAmt.assign(eg);
      c.assign(mix(c, linVec3(s.edgeColor), eg.mul(s.edgeAmt)));

      col.assign(mix(col, c, min(1.0, uTrim.mul(1.5))));
    });

    return { col, dirtAmt, edgeAmt, streakAmt, roughSample, trimW, pos };
  };

  const colorNode = Fn(() => vec4(evalTrim().col, 1.0))();

  const roughnessNode = Fn(() => {
    const r = float(baseRoughness).toVar();
    If(uTrim.greaterThanEqual(TRIM_TUNING.noiseAt), () => {
      const { dirtAmt, edgeAmt, streakAmt, roughSample } = evalTrim();
      const trimFade = min(1.0, uTrim);
      r.assign(mix(r, clamp(roughSample.r, 0.18, 0.98), trimFade.mul(s.roughMix)));
      r.assign(mix(r, 0.95, clamp(dirtAmt.mul(0.55).add(streakAmt.mul(0.45)), 0.0, 1.0).mul(trimFade)));
      r.assign(mix(r, 0.25, edgeAmt.mul(0.35).mul(trimFade)));
    });
    return r;
  })();

  const normalNode = Fn(() => {
    const nrm = normalView.toVar();
    If(uTrim.greaterThanEqual(TRIM_TUNING.noiseAt), () => {
      const { trimW, pos } = evalTrim();
      const trimFade = min(1.0, uTrim);
      const nX = texture(normalTex, pos.zy.mul(s.texScale)).xy.mul(2.0).sub(1.0);
      const nY = texture(normalTex, pos.xz.mul(s.texScale)).xy.mul(2.0).sub(1.0);
      const nZ = texture(normalTex, pos.xy.mul(s.texScale)).xy.mul(2.0).sub(1.0);
      const localPerturb = vec3(
        nY.x.mul(trimW.y).add(nZ.x.mul(trimW.z)),
        nX.y.mul(trimW.x).add(nZ.y.mul(trimW.z)),
        nX.x.mul(trimW.x).add(nY.y.mul(trimW.y)),
      ).mul(trimFade.mul(s.normalStrength));
      const viewPerturb = modelViewMatrix.mul(vec4(localPerturb, 0.0)).xyz;
      nrm.assign(normalize(nrm.add(viewPerturb)));
    });
    return nrm;
  })();

  return { colorNode, roughnessNode, normalNode };
}

/** Patches one material (or each of an array) with a trim style + V.5 PBR textures. Returns the first for chaining. */
export function applyTrim(materials, styleName) {
  const style = TRIM_STYLES[styleName];
  if (!style) throw new Error(`unknown trim style ${styleName}`);
  const textures = loadStructureTextures();
  const normalTex = style.texPack === 'aurex' ? textures.aurexNormal : textures.unboundNormal;
  const roughTex = style.texPack === 'aurex' ? textures.aurexRough : textures.unboundRough;
  const list = Array.isArray(materials) ? materials : [materials];
  for (const m of list) {
    m.userData.trim = styleName;
    m.userData.trimPbr = style.texPack;
    m.userData.trimTextures = { uStructNormal: normalTex, uStructRough: roughTex };
    const nodes = makeTrimNodes(m.color, m.roughness ?? 0.8, style, normalTex, roughTex);
    m.colorNode = nodes.colorNode;
    m.roughnessNode = nodes.roughnessNode;
    m.normalNode = nodes.normalNode;
    m.needsUpdate = true;
  }
  return list[0];
}

/** Which style a material carries (tests, tools). */
export const trimStyleOf = (m) => m.userData?.trim ?? null;
