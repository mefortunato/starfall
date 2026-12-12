#!/usr/bin/env node
// Builds client/public/models/nature-kit.glb from the Quaternius Stylized Nature MegaKit (CC0), fetched by
// tools/vegetation/fetch-nature-kit.mjs into assets-src/nature-kit/. Steps: pick the models listed in
// client/src/vegetation-data.js, drop normal maps, shrink the textures to WebP, make a lower-poly LOD1 of each model
// (node name `<Model>_lod1`) and a trimmed LOD0 with meshopt's simplifier, then quantise and meshopt-compress.
//   node tools/vegetation/build-nature-kit.mjs     (needs ImageMagick `convert` for the textures)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization, KHRONOS_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, mergeDocuments, prune, quantize, meshopt, reorder, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { VEGETATION as V, kitModels, kitKind } from '../../client/src/vegetation-data.js';

const SRC = path.resolve('assets-src/nature-kit');
const OUT = path.resolve('client/public/models/nature-kit.glb');
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;

const models = kitModels();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nature-'));
const texCache = new Map();
function webp(uri) {
  if (texCache.has(uri)) return texCache.get(uri);
  const base = uri.replace(/\.png$/, '');
  const size = V.build.textureSize[base] ?? V.build.textureSize.default;
  const out = path.join(tmp, `${base}.webp`), t = (n) => path.join(tmp, `${base}-${n}.png`);
  const run = (...args) => execFileSync('convert', args.map(String));
  const hasAlpha = execFileSync('identify', ['-format', '%A', path.join(SRC, 'Textures', uri)]).toString().trim() === 'True';
  run(path.join(SRC, 'Textures', uri), '-resize', `${size}x${size}>`, t('rgba'));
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
  texCache.set(uri, buf);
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

const report = [];
for (const name of models) {
  const doc = await io.read(path.join(SRC, 'glTF', `${name}.gltf`));
  const root = doc.getRoot();
  for (const mat of root.listMaterials()) mat.setNormalTexture(null);
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) p.setAttribute('COLOR_0', null);   // baked vertex colours: not needed
  for (const tex of root.listTextures()) {
    const uri = tex.getURI();
    tex.setImage(webp(uri)).setMimeType('image/webp').setURI(uri.replace(/\.png$/, '.webp'));
  }
  const node = root.listNodes()[0], mesh = node.getMesh();
  const kind = kitKind(name);
  const levels = V.lods[kind];
  const extra = [];   // LOD1.. meshes
  for (let l = 1; l < levels; l++) extra.push(doc.createMesh(`${name}_lod${l}`));
  const r = V.build.ratio[kind] ?? V.build.ratio.default;
  for (const prim of mesh.listPrimitives()) {
    const isLeaf = /Leaf|Leaves|Grass|Flower/i.test(prim.getMaterial()?.getName() ?? '') && (prim.getMaterial().getAlphaMode() === 'MASK' || kind === 'cover');
    const part = isLeaf ? r.leaf : r.solid;
    const full = prim.getIndices().getCount();
    // Every level is simplified from the original; the last level of a tree uses the sloppy mode (a coarse blob is fine there).
    const src = { idx: Uint32Array.from(prim.getIndices().getArray()), pos: new Float32Array(prim.getAttribute('POSITION').getArray()) };
    const made = [];
    for (let l = 0; l < levels; l++) {
      const keep = part[l];
      const out = keep >= 1 ? src.idx : simplified(src, keep, isLeaf ? V.build.leafError : V.build.error, false, isLeaf);
      made.push(out);
    }
    prim.getIndices().setArray(made[0]);
    for (let l = 1; l < levels; l++) {
      const p1 = prim.clone();
      p1.setIndices(prim.getIndices().clone());
      p1.getIndices().setArray(made[l]);
      extra[l - 1].addPrimitive(p1);
    }
    report.push(`${name} ${isLeaf ? 'leaf' : 'solid'} ${full / 3} -> ${made.map((m) => m.length / 3).join(' -> ')}`);
  }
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
