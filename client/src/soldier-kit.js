// The soldier's body and armour as meshes (Track V, V.9). All bodies share one topology, so one armour kit fits them all: every armour vertex is
// tied to the four nearest skin vertices of the reference body and moves with them to the body that wears it, and carries that skin's bone weights.
// Files: `.sfm` (tools/characters/soldiers/export.py): gzip of 'SFM1', a JSON header and quantised arrays.

import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { attribute, clamp, float, mix, normalMap, positionGeometry, smoothstep, sqrt, step, texture, uv, vec2, vec3 } from 'three/tsl';
import { PACK, SOLDIER, PAINT, FAMILY_PAINT, CLASSES, BASE_PIECES } from './soldier-data.js';
import { TIER_VISUALS } from './gear-data.js';
import { noise3 } from './surface-detail.js';
import { cosmeticPaint } from './cosmetic-paint.js';
import { FINISH_TINT } from './cosmetics-look-data.js';

const once = (cache, key, make) => { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); };

// ------------------------------------------------------------------ files

const TYPES = { u1: Uint8Array, i1: Int8Array, u2: Uint16Array, i2: Int16Array, u4: Uint32Array };

/** Reads an unzipped .sfm: { meta, has(name), get(name) }; quantised arrays come back as floats, integer ones as stored. */
export function parseSfm(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, false) !== 0x53464d31) throw new Error('not a soldier model file');
  const len = dv.getUint32(4, true), meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, len)));
  const has = (n) => n in meta.arrays;
  const get = (n) => {
    const [type, size, count, off, scale, bias] = meta.arrays[n];
    const raw = new TYPES[type](buf, 8 + len + off, size * count);
    if (scale === 1 && bias === 0) return raw;
    const out = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw[i] * scale + bias;
    return out;
  };
  return { meta, has, get };
}
async function loadSfm(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return parseSfm(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
const files = new Map(), texes = new Map();
export const loadBodyFile = () => once(files, 'body', () => loadSfm(`${SOLDIER.dir}body.sfm`));
const texLoader = new THREE.TextureLoader();
export function loadTex(name, srgb = false) {
  return once(texes, name, () => texLoader.loadAsync(`${SOLDIER.dir}${name}.webp`).then((t) => { if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }));
}
const families = new Map();   // family -> { file, normal, mask }
/** One armour family: its model file and its two textures. */
export const loadFamily = (f) => once(families, f, () => Promise.all([loadSfm(`${SOLDIER.dir}${f}.sfm`), loadTex(`${f}-n`), loadTex(`${f}-m`)]).then(([file, normal, mask]) => ({ file, normal, mask })));

// ------------------------------------------------------------------ geometry

/** Smooth vertex normals of an indexed triangle list. */
export function vertexNormals(pos, tri) {
  const n = new Float32Array(pos.length);
  for (let i = 0; i < tri.length; i += 3) {
    const a = tri[i] * 3, b = tri[i + 1] * 3, c = tri[i + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const k of [a, b, c]) { n[k] += x; n[k + 1] += y; n[k + 2] += z; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}
const pick = (src, size, index) => { const out = new src.constructor(index.length * size); for (let i = 0; i < index.length; i++) for (let k = 0; k < size; k++) out[i * size + k] = src[index[i] * size + k]; return out; };

/** Positions of something modelled on the reference body, moved to another body: `bi` and `bw` are its four skin vertices and their weights. */
export function refit(pos, bi, bw, from, to) {
  const out = Float32Array.from(pos), n = pos.length / 3;
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) {
    const w = bw[i * 4 + k], v = bi[i * 4 + k] * 3;
    for (let a = 0; a < 3; a++) out[i * 3 + a] += (to[v + a] - from[v + a]) * w;
  }
  return out;
}

/** Index of the same bone on the other side of the body. */
export function mirrorBones(names) {
  return names.map((n) => { const m = n.replace(/_(l|r)$/, (_, s) => (s === 'l' ? '_r' : '_l')); return Math.max(names.indexOf(m), 0); });
}

/** Both halves of a piece modelled on the left: { pos, nrm, uv, ji, jw, bi, bw, cls, idx: [per LOD] }. `side` 1 or 2 keeps a part on the left or right only. */
export function mirrorPiece(file, piece, body) {
  const g = (n) => file.get(`${piece}/${n}`);
  const P = { pos: g('pos'), nrm: g('nrm'), uv: g('uv'), ji: g('ji'), jw: g('jw'), bi: g('bi'), bw: g('bw'), cls: g('cls') }, side = g('side'), n = P.cls.length;
  const mb = mirrorBones(body.meta.bones.map((b) => b.name)), mv = body.get('mirror');
  const two = (a) => { const o = new a.constructor(a.length * 2); o.set(a); o.set(a, a.length); return o; };
  const out = Object.fromEntries(Object.entries(P).map(([k, a]) => [k, two(a)]));
  for (let i = n; i < 2 * n; i++) {
    out.pos[i * 3] *= -1; out.nrm[i * 3] *= -1;
    for (let k = 0; k < 4; k++) { out.ji[i * 4 + k] = mb[out.ji[i * 4 + k]]; out.bi[i * 4 + k] = mv[out.bi[i * 4 + k]]; }
  }
  out.idx = [];
  for (let l = 0; l < SOLDIER.lods; l++) {
    const src = g(`idx/${l}`), idx = [];
    for (let i = 0; i < src.length; i += 3) {
      const [a, b, c] = [src[i], src[i + 1], src[i + 2]], s = side[a];
      if (s !== 2) idx.push(a, b, c);
      if (s !== 1) idx.push(a + n, c + n, b + n);
    }
    out.idx.push(new Uint32Array(idx));
  }
  return out;
}

/**
 * One BufferGeometry per level of detail, sharing their attributes. `lists` = the index list per LOD. Every mesh of a soldier has one
 * material and draws its whole index: a mesh with several materials draws parts of one index, which is one more thing for a driver to get wrong.
 */
function lodGeometries(attrs, lists) {
  return lists.map((idx) => {
    const g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(attrs)) g.setAttribute(k, a);
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(idx), 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.6);
    return g;
  });
}
const F = (a, n) => new THREE.BufferAttribute(a instanceof Float32Array ? a : Float32Array.from(a), n);
const skinAttrs = (ji, jw) => ({ skinIndex: new THREE.BufferAttribute(Uint16Array.from(ji), 4), skinWeight: F(jw, 4) });

/** 1 on the hands, 0 on the sleeves: gloves are leather. */
function gloveOf(file, attrs) {
  const hand = file.meta.bones.map((b) => /^(hand|thumb|index|middle|ring|pinky)_/.test(b.name)), ji = attrs.skinIndex, jw = attrs.skinWeight, out = new Float32Array(ji.count);
  for (let i = 0; i < out.length; i++) for (let k = 0; k < 4; k++) if (hand[ji.getComponent(i, k)]) out[i] += jw.getComponent(i, k);
  return out;
}

/**
 * The forearm's second bone. Turning the hand turns the skin of a real forearm little at the elbow and wholly at the wrist; with one bone the whole turn falls on
 * the wrist, which then wrings like a cloth. `foretwist_*` lies on the forearm and hands.js settleArm turns it most of the way: the weights that a file puts on the
 * forearm go over to it, more the nearer to the wrist. A stiff part (`cls`: armour) keeps one share all over, or it would shear.
 */
export const TWIST_BONES = ['l', 'r'].map((s) => ({ name: `foretwist_${s}`, parent: `lowerarm_${s}`, hand: `hand_${s}` }));
export function twistWeights(pos, ji, jw, names, joints, idx = null) {
  const n = ji.length / 4, share = new Float32Array(n), out = { ji: Uint16Array.from(ji), jw: Float32Array.from(jw) };
  TWIST_BONES.forEach((T, k) => {
    const arm = names.indexOf(T.parent), at = joints[arm], to = joints[names.indexOf(T.hand)], d = to.map((x, i) => x - at[i]), L2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2, on = [];
    for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) if (ji[i * 4 + c] === arm && jw[i * 4 + c] > 0) {
      const u = ((pos[i * 3] - at[0]) * d[0] + (pos[i * 3 + 1] - at[1]) * d[1] + (pos[i * 3 + 2] - at[2]) * d[2]) / L2, v = Math.min(1, Math.max(0, (u - 0.12) / 0.76));
      share[i] = v * v * (3 - 2 * v); on.push(i); break;
    }
    if (idx) {   // stiff parts: every connected piece as one
      const up = new Map(on.map((i) => [i, i])), root = (i) => { while (up.get(i) !== i) { up.set(i, up.get(up.get(i))); i = up.get(i); } return i; };
      const key = new Map(), sum = new Map();
      for (const i of on) { const h = `${Math.round(pos[i * 3] * 2e3)},${Math.round(pos[i * 3 + 1] * 2e3)},${Math.round(pos[i * 3 + 2] * 2e3)}`; if (key.has(h)) up.set(root(i), root(key.get(h))); else key.set(h, i); }
      for (let t = 0; t < idx.length; t += 3) { const v = [idx[t], idx[t + 1], idx[t + 2]].filter((i) => up.has(i)); for (let q = 1; q < v.length; q++) up.set(root(v[q]), root(v[0])); }
      for (const i of on) { const r = root(i), a = sum.get(r) || [0, 0]; a[0] += share[i]; a[1]++; sum.set(r, a); }
      for (const i of on) { const a = sum.get(root(i)); share[i] = a[0] / a[1]; }
    }
    for (const i of on) {
      let c = 0, low = 0; for (let q = 0; q < 4; q++) { if (ji[i * 4 + q] === arm) c = q; if (out.jw[i * 4 + q] < out.jw[i * 4 + low]) low = q; }
      const w = out.jw[i * 4 + c] * share[i]; if (w < 1e-3) continue;
      if (low === c || out.jw[i * 4 + low] > w) { if (share[i] > 0.5) out.ji[i * 4 + c] = names.length + k; continue; }   // no room for a fifth bone
      const lost = out.jw[i * 4 + low]; out.jw[i * 4 + c] -= w; out.ji[i * 4 + low] = names.length + k; out.jw[i * 4 + low] = w;
      const all = 1 / (out.jw[i * 4] + out.jw[i * 4 + 1] + out.jw[i * 4 + 2] + out.jw[i * 4 + 3]); if (lost > 0) for (let q = 0; q < 4; q++) out.jw[i * 4 + q] *= all;
    }
  });
  return out;
}

/** The shared part of one body: positions, skeleton, geometry of the body and of what sits on the head. Cached. */
const bodies = new Map();
export function buildBody(file, id) {
  return once(bodies, id, () => {
    const pos = file.get(`pos/${id}`), ref = file.get(`pos/${file.meta.ref}`), weld = file.get('weld'), nrm = vertexNormals(pos, file.get('wtri'));
    const bare = file.meta.bones.map((b) => b.name), T = twistWeights(pos, file.get('ji'), file.get('jw'), bare, file.meta.joints[id]);
    const attrs = { position: F(pick(pos, 3, weld), 3), normal: F(pick(nrm, 3, weld), 3), uv: F(file.get('uv'), 2), ...skinAttrs(pick(T.ji, 4, weld), pick(T.jw, 4, weld)) };
    const lods = (part, more) => lodGeometries({ ...attrs, ...more }, [0, 1, 2].map((l) => file.get(`idx/${part}/${l}`)));
    const geo = { skin: lods('skin'), suit: lods('suit', { glove: F(gloveOf(file, attrs), 1) }) };
    const names = [...bare, ...TWIST_BONES.map((b) => b.name)], head = names.indexOf('head'), elbows = TWIST_BONES.map((b) => bare.indexOf(b.parent));
    const attach = {};
    for (const p of Object.keys(file.meta.attach)) {
      const at = refit(file.get(`${p}/pos`), file.get(`${p}/bi`), file.get(`${p}/bw`), ref, pos), idx = file.get(`${p}/idx`), n = at.length / 3;
      const ji = new Uint16Array(n * 4), jw = new Float32Array(n * 4); for (let i = 0; i < n; i++) { ji[i * 4] = head; jw[i * 4] = 1; }
      attach[p] = lodGeometries({ position: F(at, 3), normal: F(vertexNormals(at, idx), 3), uv: F(file.get(`${p}/uv`), 2), ...skinAttrs(ji, jw) }, [idx])[0];
    }
    return { id, file, pos, ref, geo, attach, names, bones: [...file.meta.bones, ...TWIST_BONES], joints: [...file.meta.joints[id], ...elbows.map((i) => file.meta.joints[id][i])], tips: [...file.meta.tips[id], ...elbows.map((i) => file.meta.tips[id][i])] };
  });
}

/** A fresh skeleton for a body: bones rest unrotated in model axes, at the joints. The head bone is called `Head`, as in the clips' data. */
export function makeSkeleton(body) {
  const bones = body.bones.map((b) => { const o = new THREE.Bone(); o.name = b.name === 'head' ? 'Head' : b.name; return o; });
  const root = new THREE.Group(); root.name = 'soldier-rig';
  body.bones.forEach((b, i) => {
    const p = body.names.indexOf(b.parent), at = body.joints[i], from = p >= 0 ? body.joints[p] : [0, 0, 0];
    bones[i].position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
    (p >= 0 ? bones[p] : root).add(bones[i]);
  });
  const inv = body.joints.map((j) => new THREE.Matrix4().makeTranslation(-j[0], -j[1], -j[2]));
  return { root, skeleton: new THREE.Skeleton(bones, inv) };
}

const pieceGeos = new Map();
/** Geometry of one armour piece on one body, per LOD. Cached. */
export function pieceGeometry(body, family, piece, file) {
  return once(pieceGeos, `${body.id}|${family}|${piece}`, () => {
    if (!file.meta.pieces[piece]) return null;
    const m = mirrorPiece(file, piece, body.file), pos = refit(m.pos, m.bi, m.bw, body.ref, body.pos), T = twistWeights(pos, m.ji, m.jw, body.names.slice(0, -TWIST_BONES.length), body.joints, m.idx[0]);
    return lodGeometries({ position: F(pos, 3), normal: F(m.nrm, 3), uv: F(m.uv, 2), cls: F(m.cls, 1), ...skinAttrs(T.ji, T.jw) }, m.idx);
  });
}

// ------------------------------------------------------------------ materials

const rgb = (hex, mul) => { const c = new THREE.Color(hex); return vec3(c.r * (mul?.[0] ?? 1), c.g * (mul?.[1] ?? 1), c.b * (mul?.[2] ?? 1)); };
/** Tangent-space normal from a two-channel map. */
const bump = (tex, k = 1) => { const n = tex.xy.mul(2).sub(1).mul(k); return normalMap(vec3(n.mul(0.5).add(0.5), sqrt(clamp(float(1).sub(n.dot(n)), 0.05, 1)).mul(0.5).add(0.5)), vec2(1, 1)); };
const mats = new Map();

/**
 * The paint of one faction, family and tier: one material for a whole piece (the vertex class picks plate, metal, cloth, lamp or glass).
 * `wear` = the wearer's cosmetics on this piece, { cos, slot, body, piece }, or null: then the material is shared by everyone.
 */
export function armourMaterial(faction, family, tier, { normal, mask }, wear_ = null) {
  const own = wear_?.cos ? `|${wear_.slot}|${wear_.body.id}|${wear_.cos.emblem}|${wear_.cos.marking}|${wear_.cos.finish}` : '';
  return once(mats, `armour|${faction}|${family}|${tier}${own}`, () => {
    const C = own ? cosmeticPaint(faction, wear_.cos, wear_) : null, finish = C?.finish;
    const F_ = PAINT[faction] || PAINT.aurex, T = { ...FAMILY_PAINT[family], ...FAMILY_PAINT[family]?.[faction] }, V = TIER_VISUALS[tier] || TIER_VISUALS[1], m = new MeshStandardNodeMaterial();
    const cls = attribute('cls', 'float'), choose = (f) => CLASSES.slice(1).reduce((a, c, i) => mix(a, f(c), step(i + 0.5, cls)), f('plate'));
    const is = (c) => { const i = CLASSES.indexOf(c); return step(i - 0.5, cls).mul(step(cls, i + 0.5)); };
    const M = texture(mask), ao = M.r, wear = M.g, p = positionGeometry, broad = noise3(p.mul(11)), fine = noise3(p.mul(75)), mid = noise3(p.mul(31));
    const painted = step(cls, 1.5), solid = float(1).sub(is('cloth')).sub(is('glow')).sub(is('visor')), k = F_.wear * (T.wear ?? 1);
    // exposed edges and scuffs lose their paint; crevices and the lower legs hold dirt
    const chip = clamp(smoothstep(0.62, 0.80, wear.add(mid.sub(0.5).mul(0.42 * k))).mul(0.9).add(smoothstep(0.80, 0.86, broad.mul(0.55).add(mid.mul(0.3)).add(fine.mul(0.15 * k))).mul(0.7)), 0, 1).mul(painted).mul(Math.min(1, 0.45 + 0.4 * k));
    const grime = clamp(smoothstep(0.46, 0.22, wear).mul(0.7).add(smoothstep(0.75, 0.35, ao).mul(0.5)).add(smoothstep(0.55, 0.0, p.y).mul(broad.mul(0.9)).mul(0.8)).add(smoothstep(0.55, 0.95, broad).mul(0.3)), 0, 1).mul(F_.dirt * (T.dirt ?? 1)).mul(float(1).sub(is('glow')));
    const tone = (c) => T[c];
    const own_ = choose((c) => (c === 'dark' && finish ? mix(rgb(F_[c][0], tone(c)), rgb(finish.dark), FINISH_TINT) : rgb(F_[c][0], tone(c))));
    const painted_ = mix(own_, rgb(F_.accent), M.b.mul(painted)), base = (C ? C.paint(painted_) : painted_).mul(mix(float(1), broad.mul(0.16).add(fine.mul(0.08)).add(0.88), solid.add(is('cloth'))));
    const worn = mix(mix(base, rgb(finish?.metal ?? F_.metal), chip), rgb(F_.grime).mul(0.7), grime.mul(0.75));
    const badge = C?.badge(worn);
    m.colorNode = (badge ? badge.colour : worn).mul(mix(float(1), ao, 0.35));
    const rough = choose((c) => float((c === 'dark' && finish ? finish.rough : F_[c][1]) + (c === 'plate' || c === 'second' ? T.rough ?? 0 : c === 'trim' ? V.trimRough * 0.6 : 0)));
    m.roughnessNode = clamp(rough.add(grime.mul(0.35)).add(fine.sub(0.5).mul(0.14)).add(mid.sub(0.5).mul(0.12)).sub(chip.mul(0.08)), 0.06, 1);
    const metal = clamp(mix(choose((c) => float(c === 'dark' && finish ? 0.85 : F_[c][2])), float(0.85), chip).mul(float(1).sub(grime.mul(0.6))), 0, 1);
    m.metalnessNode = badge ? metal.mul(float(1).sub(badge.cover)) : metal;
    m.normalNode = bump(texture(normal)); m.aoNode = ao;
    m.emissiveNode = rgb(F_.glow[0]).mul(is('glow').mul(F_.glowPower * V.glowScale).add(is('trim').mul(V.trimEmissive * 0.5)).add(is('visor').mul(0.05 * V.visorScale)));
    return m;
  });
}

/** The undersuit: woven cloth with stitched pads. */
export function suitMaterial(faction, normal, mask) {
  return once(mats, `suit|${faction}`, () => {
    const F_ = PAINT[faction] || PAINT.aurex, m = new MeshStandardNodeMaterial(), M = texture(mask), p = positionGeometry, broad = noise3(p.mul(13)), weave = uv().mul(900).sin(), w = weave.x.mul(weave.y).mul(0.5).add(0.5);
    const cloth = mix(rgb(F_.suit), rgb(F_.pad), M.b.mul(0.85)), glove = attribute('glove', 'float');
    m.colorNode = mix(cloth, rgb(F_.glove), smoothstep(0.03, 0.10, glove)).mul(broad.mul(0.3).add(w.mul(0.12)).add(0.76)).mul(mix(float(1), M.r, 0.7)).mul(M.g.sub(0.5).mul(0.7).add(1));
    m.roughnessNode = clamp(mix(float(0.86), float(0.6), M.b).add(broad.sub(0.5).mul(0.15)), 0.3, 1); m.metalnessNode = float(0);
    m.normalNode = bump(texture(normal), 1.0); m.aoNode = M.r;
    return m;
  });
}

/** Skin: `tint` multiplies it; `glow` = { color, intensity } lights it faintly from within (Lumen). */
export function skinMaterial(id, map, tint, glow) {
  return once(mats, `skin|${id}|${tint}|${glow ? glow.color : '-'}`, () => {
    const m = new MeshStandardNodeMaterial(), t = texture(map).rgb, pores = noise3(positionGeometry.mul(420)), oil = noise3(positionGeometry.mul(26));
    m.colorNode = t.mul(rgb(tint || '#ffffff')).mul(pores.mul(0.10).add(0.95));
    m.roughnessNode = clamp(oil.mul(0.18).add(pores.mul(0.14)).add(0.40), 0.3, 0.8); m.metalnessNode = float(0);
    // light passing through the skin: a soft red lift, stronger in thin, dark places
    m.emissiveNode = t.mul(vec3(0.05, 0.014, 0.008)).add(glow ? rgb(glow.color).mul(t.g).mul(glow.intensity * 0.35) : vec3(0));
    return m;
  });
}
/** Hair, brows and lashes: cut-out strands in one tint. */
export function hairMaterial(id, map, tint) {
  return once(mats, `hair|${id}|${tint}`, () => {
    const m = new MeshStandardNodeMaterial({ side: THREE.DoubleSide, alphaTest: 0.42 }), t = texture(map), l = t.rgb.dot(vec3(0.33));
    m.colorNode = rgb(tint).mul(l.mul(1.5).add(0.35)); m.opacityNode = t.a; m.roughnessNode = float(0.5); m.metalnessNode = float(0);
    return m;
  });
}
export function eyeMaterial(id, map) { return once(mats, `eye|${id}`, () => new MeshStandardNodeMaterial({ map, roughness: 0.12, metalness: 0 })); }

// ------------------------------------------------------------------ dressing

/** The pieces to draw for what is worn: [{ piece, family, tier }]; empty slots fall back to the soft kit every soldier has. `headPiece` names the helm mesh. */
export function outfit(worn, { openHelm = false, openFamilies = [], pack = null } = {}) {
  const out = [];
  for (const piece of ['head', 'shoulders', 'chest', 'hands', 'legs', 'feet']) {
    const w = worn?.[piece];
    if (w?.f) {
      const swap = piece === 'head' && openHelm && !openFamilies.includes(w.f);
      out.push({ slot: piece, piece: swap ? 'headopen' : piece, family: swap ? 'base' : w.f, tier: Math.min(5, Math.max(1, Math.round(w.t || 1))) });
    } else if (BASE_PIECES.includes(piece)) out.push({ slot: piece, piece, family: 'base', tier: 1 });
  }
  if (pack) out.push({ slot: 'pack', piece: pack, family: PACK.family, tier: 1 });
  return out;
}

const backs = new Map();
/** Where an item on the back goes on a body in this chest armour: [x, y, z] from where it is modelled. */
export function packSpot(body, chest, file) {
  return once(backs, `${body.id}|${chest}`, () => {
    const at = (chest && pieceGeometry(body, chest, 'chest', file)?.[0].attributes.position.array) || body.pos, b = body.names.indexOf(PACK.bone);
    const up = body.joints[b][1] - body.file.meta.joints[body.file.meta.ref][b][1];
    let back = 0;
    for (const a of [at, body.pos]) for (let i = 0; i < a.length; i += 3) if (Math.abs(a[i]) < PACK.half && a[i + 1] > PACK.from + up && a[i + 1] < PACK.to + up) back = Math.min(back, a[i + 2]);
    return [0, up, back + PACK.sink - PACK.back];
  });
}

/** Hang `list` (outfit()) on a soldier's scene once its files are there: all pieces change together. Resolves to the meshes, or null when a later call won. */
export async function dress(scene, body, skeleton, faction, list, cos = null) {
  const token = (scene.userData.dressing = (scene.userData.dressing || 0) + 1);
  const need = [...new Set(list.map((l) => l.family))], got = new Map(await Promise.all(need.map(async (f) => [f, await loadFamily(f).catch((e) => { console.warn('armour not loaded', f, e.message); return null; })])));
  if (scene.userData.dressing !== token) return null;
  for (const m of scene.children.filter((o) => o.userData.qrole === 'armour')) scene.remove(m);
  const meshes = [];
  for (const { slot, piece, family, tier } of list) {
    const fam = got.get(family), geos = fam && pieceGeometry(body, family, piece, fam.file);
    if (!geos) continue;
    const m = new THREE.SkinnedMesh(geos[0], armourMaterial(faction, family, tier, fam, cos && slot !== 'pack' ? { cos, slot, body, piece: geos[0] } : null));
    m.name = `armour-${slot}`; m.userData = { qrole: 'armour', qpiece: slot, family, tier, lods: geos }; m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
    const chest = slot === 'pack' ? list.find((l) => l.slot === 'chest')?.family : null;
    m.bind(skeleton, slot === 'pack' ? new THREE.Matrix4().makeTranslation(...packSpot(body, chest, got.get(chest)?.file)) : new THREE.Matrix4()); scene.add(m); meshes.push(m);
  }
  return meshes;
}
