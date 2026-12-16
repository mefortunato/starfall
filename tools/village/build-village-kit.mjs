#!/usr/bin/env node
// Builds client/public/models/village-kit.glb from the Quaternius Medieval Village MegaKit (CC0, free Standard version), unpacked
// by hand into the gitignored assets-src/village/. Picks the models of client/src/village-kit-data.js (VILLAGE_MODELS), shrinks the
// textures to WebP (colour 512 px, roughness / ORM 128 px), drops normal and occlusion maps, simplifies the heavy meshes (meshopt,
// per-model ratio), quantises and meshopt-compresses. Needs ImageMagick `convert`.   node tools/village/build-village-kit.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization, KHRONOS_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, mergeDocuments, prune, quantize, meshopt, reorder, weld, flatten } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { VILLAGE_MODELS, VILLAGE } from '../../client/src/village-kit-data.js';

const SRC = path.resolve('assets-src/village/Medieval Village MegaKit[Standard]/glTF');
const OUT = path.resolve('client/public/models/village-kit.glb');
const { colorPx: COLOUR_PX, dataPx: DATA_PX, quality: QUALITY } = VILLAGE.build;
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'village-'));
const texCache = new Map();
function webp(uri, px) {
  const key = `${uri}|${px}`;
  if (texCache.has(key)) return texCache.get(key);
  const out = path.join(tmp, `${texCache.size}.webp`);
  execFileSync('convert', [path.join(SRC, uri), '-resize', `${px}x${px}>`, '-quality', String(QUALITY), out]);
  const buf = fs.readFileSync(out);
  texCache.set(key, buf);
  return buf;
}

const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS).registerExtensions([EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const master = new Document();
master.createExtension(EXTTextureWebP).setRequired(true);
const scene = master.createScene('kit');
master.createBuffer();

const report = [];
for (const { name, ratio, sloppy } of VILLAGE_MODELS) {
  const doc = await io.read(path.join(SRC, `${name}.gltf`));
  const root = doc.getRoot();
  const colourTex = new Set(), dataTex = new Set();
  for (const mat of root.listMaterials()) {
    mat.setNormalTexture(null);
    mat.setOcclusionTexture(null);
    for (const ext of mat.listExtensions()) ext.dispose();
    if (mat.getBaseColorTexture()) colourTex.add(mat.getBaseColorTexture());
    if (mat.getMetallicRoughnessTexture()) dataTex.add(mat.getMetallicRoughnessTexture());
    if (mat.getEmissiveTexture()) colourTex.add(mat.getEmissiveTexture());
  }
  for (const tex of root.listTextures()) {
    const uri = tex.getURI();
    if (!colourTex.has(tex) && !dataTex.has(tex)) continue;
    tex.setImage(webp(uri, dataTex.has(tex) && !colourTex.has(tex) ? DATA_PX : COLOUR_PX)).setMimeType('image/webp').setURI(uri.replace(/\.png$/, '.webp'));
  }
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
    for (const k of ['COLOR_0', 'TANGENT', 'TEXCOORD_1', 'JOINTS_0', 'WEIGHTS_0']) if (p.getAttribute(k)) p.setAttribute(k, null);
    if (ratio < 1) {
      const idx = p.getIndices(), pos = p.getAttribute('POSITION');
      const target = Math.min(idx.getCount(), Math.max(60, Math.floor(idx.getCount() * ratio / 3) * 3));
      const ia = Uint32Array.from(idx.getArray()), pa = new Float32Array(pos.getArray());
      let [out] = MeshoptSimplifier.simplify(ia, pa, 3, target, 0.06, ['LockBorder']);
      if (sloppy && out.length > target * 1.4) out = MeshoptSimplifier.simplifySloppy(ia, pa, 3, null, target, 0.06)[0];
      report.push(`${name} ${idx.getCount() / 3} -> ${out.length / 3}`);
      idx.setArray(out);
    } else report.push(`${name} ${p.getIndices().getCount() / 3}`);
  }
  for (const a of root.listAnimations()) a.dispose();
  await doc.transform(flatten());
  const top = doc.createNode(name);
  for (const s of root.listScenes()) for (const c of s.listChildren()) { s.removeChild(c); top.addChild(c); }
  root.listScenes()[0].addChild(top);
  mergeDocuments(master, doc);
}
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
console.log(`wrote ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB, ${VILLAGE_MODELS.length} models)`);
