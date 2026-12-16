#!/usr/bin/env node
// Builds client/public/models/nature-kit.glb (Q.6, rebuilt in Q.6b) from two CC0 Quaternius packs:
//  - the Ultimate Stylized Nature Pack (OBJ + MTL + Textures/*.png, unpacked by hand into the gitignored
//    assets-src/ultimate-nature/; most models have no glTF, so every model is read from its OBJ here), and
//  - the few Stylized Nature MegaKit models named in `megakit` of vegetation-data.js (glTF, fetched by
//    tools/vegetation/fetch-nature-kit.mjs into assets-src/nature-kit/).
// Steps: pick the models listed in client/src/vegetation-data.js, drop normal maps, shrink the textures to WebP, make
// lower-poly LODs of each model (node names `<Model>_lod1`, `_lod2`; per-level triangle shares and caps from the data) with
// meshopt's simplifier, then quantise and meshopt-compress.
//   node tools/vegetation/build-nature-kit.mjs     (needs ImageMagick `convert` for the textures)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization, KHRONOS_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, mergeDocuments, prune, quantize, meshopt, reorder, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { VEGETATION as V, kitModels, kitKind, kitSource } from '../../client/src/vegetation-data.js';

const SRC = path.resolve('assets-src/nature-kit');             // MegaKit
const PACK = path.resolve('assets-src/ultimate-nature');       // Ultimate Stylized Nature Pack
const OUT = path.resolve('client/public/models/nature-kit.glb');
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;

const models = kitModels();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nature-'));
const texCache = new Map();
function webp(uri, dir = path.join(SRC, 'Textures')) {
  const cacheKey = `${dir}/${uri}`;
  if (texCache.has(cacheKey)) return texCache.get(cacheKey);
  const base = uri.replace(/\.(png|jpg)$/, '');
  const tag = dir === PACK ? 'u' : 'm';
  const size = V.build.textureSize[base] ?? V.build.textureSize.default;
  const out = path.join(tmp, `${tag}-${base}.webp`), t = (n) => path.join(tmp, `${tag}-${base}-${n}.png`);
  const run = (...args) => execFileSync('convert', args.map(String));
  const hasAlpha = execFileSync('identify', ['-format', '%A', path.join(dir, uri)]).toString().trim() === 'True';
  run(path.join(dir, uri), '-resize', `${size}x${size}>`, t('rgba'));
  if (hasAlpha) {
    // Colour bleed: transparent texels carry black, which mip-mapping and filtering pull into the leaf edges as dark
    // fringes. Fill them with the blurred colour of their neighbours (alpha-weighted), then put the alpha back.
    run(t('rgba'), '-alpha', 'extract', t('a'));
    run(t('rgba'), '-alpha', 'off', t('rgb'));
    run(t('rgb'), t('a'), '-compose', 'multiply', '-composite', '-blur', '0x6', t('pmb'));
    run(t('a'), '-blur', '0x6', t('ab'));
    run(t('pmb'), t('ab'), '-compose', 'Divide_Src', '-composite', t('fill'));
    run(t('a'), '-threshold', '50%', t('m'));
    run(t('rgb'), t('fill'), t('m'), '-composite', t('a'), '-compose', 'CopyOpacity', '-composite', t('rgba'));
  }
  run(t('rgba'), '-quality', V.build.webpQuality, out);
  const buf = fs.readFileSync(out);
  texCache.set(cacheKey, buf);
  return buf;
}

const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS).registerExtensions([EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const master = new Document();
master.createExtension(EXTTextureWebP).setRequired(true);
const scene = master.createScene('kit');
master.createBuffer();

function simplified({ idx, pos }, ratio, error, lockBorder, cards = false) {
  const target = Math.max(12, Math.floor(idx.length * ratio / 3) * 3);
  // Alpha-cut leaf cards simplify cleanly; trunks and rocks are not manifold enough for the topology-preserving mode,
  // so those use the sloppy (grid-based) mode, which is fine for the distances they are drawn at.
  if (cards) {
    const out = MeshoptSimplifier.simplify(Uint32Array.from(idx), new Float32Array(pos), 3, target, error, [])[0];
    if (out.length <= target * 1.5) return out;   // some cards (pine needles) will not collapse: fall through to the sloppy mode
  }
  if (lockBorder) return MeshoptSimplifier.simplify(Uint32Array.from(idx), new Float32Array(pos), 3, target, error, ['LockBorder'])[0];
  return MeshoptSimplifier.simplifySloppy(Uint32Array.from(idx), new Float32Array(pos), 3, null, target, error)[0];
}

const ALPHA = /Leaf|Leaves|Grass|Flower/i;   // alpha-cut materials (leaf cards, blades, petals)

/** OBJ -> { materialName: { pos[], nrm[], uv[], idx[] } } (a vertex is a unique position/uv/normal triple; quads fan-triangulated). */
function readObj(file) {
  const V3 = [], N = [], T = [], groups = {};
  let cur = null;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const p = line.trim().split(/\s+/);
    if (p[0] === 'v') V3.push(p.slice(1, 4).map(Number));
    else if (p[0] === 'vn') N.push(p.slice(1, 4).map(Number));
    else if (p[0] === 'vt') T.push(p.slice(1, 3).map(Number));
    else if (p[0] === 'usemtl') cur = groups[p[1]] ??= { pos: [], nrm: [], uv: [], idx: [], map: new Map() };
    else if (p[0] === 'f') {
      const ids = p.slice(1).map((tok) => {
        const [vi, ti, ni] = tok.split('/');
        const key = `${vi}/${ti}/${ni}`;
        let id = cur.map.get(key);
        if (id === undefined) {
          id = cur.pos.length / 3;
          cur.map.set(key, id);
          cur.pos.push(...V3[+vi - 1]);
          cur.nrm.push(...(ni ? N[+ni - 1] : [0, 1, 0]));
          const uv = ti ? T[+ti - 1] : [0, 0];
          cur.uv.push(uv[0], 1 - uv[1]);   // OBJ v runs up, glTF v runs down
        }
        return id;
      });
      for (let i = 1; i < ids.length - 1; i++) cur.idx.push(ids[0], ids[i], ids[i + 1]);
    }
  }
  return groups;
}

/** A glTF document for one Ultimate-pack model, from its OBJ: one primitive per material, textured with the WebP of its PNG. */
function docFromObj(name) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const mesh = doc.createMesh(name);
  const textures = new Map();
  for (const [mname, g] of Object.entries(readObj(path.join(PACK, 'OBJ', `${name}.obj`)))) {
    const texName = V.build.materialTexture[mname] ?? mname;
    if (!fs.existsSync(path.join(PACK, 'Textures', `${texName}.png`))) throw new Error(`${name}: no texture ${texName}.png for material ${mname}`);
    if (!g.uv.some((x) => x !== 0)) throw new Error(`${name}: material ${mname} has no UVs`);
    let tex = textures.get(texName);
    if (!tex) textures.set(texName, tex = doc.createTexture(texName).setImage(webp(`${texName}.png`, path.join(PACK, 'Textures'))).setMimeType('image/webp').setURI(`${texName}.webp`));
    const alpha = ALPHA.test(mname) || ALPHA.test(texName);
    const mat = doc.createMaterial(mname).setBaseColorTexture(tex).setRoughnessFactor(1).setMetallicFactor(0)
      .setAlphaMode(alpha ? 'MASK' : 'OPAQUE').setDoubleSided(alpha);
    const acc = (type, arr, Arr) => doc.createAccessor().setType(type).setArray(Arr.from(arr)).setBuffer(buffer);
    mesh.addPrimitive(doc.createPrimitive().setMaterial(mat)
      .setAttribute('POSITION', acc('VEC3', g.pos, Float32Array)).setAttribute('NORMAL', acc('VEC3', g.nrm, Float32Array))
      .setAttribute('TEXCOORD_0', acc('VEC2', g.uv, Float32Array)).setIndices(acc('SCALAR', g.idx, Uint32Array)));
  }
  const scene = doc.createScene('kit');
  scene.addChild(doc.createNode(name).setMesh(mesh));
  return doc;
}

const report = [];
for (const name of models) {
  const fromMega = kitSource(name) === 'megakit';
  const doc = fromMega ? await io.read(path.join(SRC, 'glTF', `${name}.gltf`)) : docFromObj(name);
  const root = doc.getRoot();
  for (const mat of root.listMaterials()) mat.setNormalTexture(null);
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) p.setAttribute('COLOR_0', null);   // baked vertex colours: not needed
  if (fromMega) {
    for (const tex of root.listTextures()) {
      const uri = tex.getURI();
      tex.setImage(webp(uri)).setMimeType('image/webp').setURI(uri.replace(/\.png$/, '.webp'));
    }
  }
  const node = root.listNodes()[0], mesh = node.getMesh();
  const kind = kitKind(name);
  const levels = V.lods[kind];
  const extra = [];   // LOD1.. meshes
  for (let l = 1; l < levels; l++) extra.push(doc.createMesh(`${name}_lod${l}`));
  const r = V.build.ratio[kind] ?? V.build.ratio.default;
  const prims = mesh.listPrimitives().map((prim) => {
    const isLeaf = ALPHA.test(prim.getMaterial()?.getName() ?? '') && (prim.getMaterial().getAlphaMode() === 'MASK' || kind === 'cover');
    return { prim, isLeaf, full: prim.getIndices().getCount() / 3,
      src: { idx: Uint32Array.from(prim.getIndices().getArray()), pos: new Float32Array(prim.getAttribute('POSITION').getArray()) } };
  });
  const total = prims.reduce((a, p) => a + p.full, 0);
  // Triangle share kept per level and primitive: the data's ratios, scaled down so the whole model fits the level's cap.
  const keeps = [];
  for (let l = 0; l < levels; l++) {
    const want = prims.map((p) => p.full * (p.isLeaf ? r.leaf : r.solid)[l]);
    const cap = V.build.cap?.[kind]?.[l];
    const k = cap ? Math.min(1, cap / want.reduce((a, b) => a + b, 0)) : 1;
    keeps.push(prims.map((p, i) => (p.isLeaf ? r.leaf : r.solid)[l] * k));
  }
  prims.forEach(({ prim, isLeaf, full, src }, pi) => {
    // Every level is simplified from the original; coarse levels fall back to the sloppy mode (a blob is fine there).
    const made = [];
    for (let l = 0; l < levels; l++) {
      const keep = keeps[l][pi];
      made.push(keep >= 1 ? src.idx : simplified(src, keep, isLeaf ? V.build.leafError : V.build.error, false, isLeaf));
    }
    prim.getIndices().setArray(made[0]);
    for (let l = 1; l < levels; l++) {
      const p1 = prim.clone();
      p1.setIndices(prim.getIndices().clone());
      p1.getIndices().setArray(made[l]);
      extra[l - 1].addPrimitive(p1);
    }
    report.push(`${name} ${isLeaf ? 'leaf' : 'solid'} ${full} -> ${made.map((m) => m.length / 3).join(' -> ')}`);
  });
  for (let l = 1; l < levels; l++) doc.getRoot().listScenes()[0].addChild(doc.createNode(`${name}_lod${l}`).setMesh(extra[l - 1]));
  for (const m of extra.slice(levels - 1)) m.dispose();
  mergeDocuments(master, doc);
}
// merge() adds each source scene as its own scene; gather all their nodes into one.
for (const s of master.getRoot().listScenes()) {
  if (s === scene) continue;
  for (const n of s.listChildren()) { s.removeChild(n); scene.addChild(n); }
  s.dispose();
}
master.getRoot().setDefaultScene(scene);
const [buffer, ...extra] = master.getRoot().listBuffers();
for (const a of master.getRoot().listAccessors()) a.setBuffer(buffer);
for (const b of extra) b.dispose();
await master.transform(weld({ tolerance: 0 }), dedup(), prune(), reorder({ encoder: MeshoptEncoder }), quantize(), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
await io.write(OUT, master);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(report.join('\n'));
console.log(`wrote ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB, ${models.length} models)`);
