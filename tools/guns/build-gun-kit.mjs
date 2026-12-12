#!/usr/bin/env node
// Builds client/public/models/gun-kit.glb from the Quaternius Sci-Fi Modular Gun Pack (CC0; the owner downloads it by hand
// into assets-src/guns/, the pack is on Google Drive). Picks the models listed in client/src/weapon-models-data.js (KIT_MODELS),
// one top-level node per model, no textures (the pack is flat colours), then welds, quantises and meshopt-compresses.
//   node tools/guns/build-gun-kit.mjs
import fs from 'node:fs';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization, KHRONOS_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, mergeDocuments, prune, quantize, meshopt, reorder, weld, flatten } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { KIT_MODELS } from '../../client/src/weapon-models-data.js';

const SRC = path.resolve('assets-src/guns');
const OUT = path.resolve('client/public/models/gun-kit.glb');
await MeshoptEncoder.ready;
const find = (n) => ['Guns/glTF', 'Modular Parts/glTF'].map((d) => path.join(SRC, d, `${n}.gltf`)).find((f) => fs.existsSync(f));
const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS).registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const master = new Document();
const scene = master.createScene('kit');
master.createBuffer();
let tris = 0;
for (const name of KIT_MODELS) {
  const file = find(name);
  if (!file) throw new Error(`missing ${name}`);
  const doc = await io.read(file);
  const root = doc.getRoot();
  for (const mat of root.listMaterials()) { mat.setNormalTexture(null); for (const e of mat.listExtensions()) e.dispose(); }
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
    for (const k of ['COLOR_0', 'TANGENT', 'TEXCOORD_0', 'TEXCOORD_1']) if (p.getAttribute(k)) p.setAttribute(k, null);
    tris += p.getIndices().getCount() / 3;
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
console.log(`wrote ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB, ${KIT_MODELS.length} models, ${tris} source triangles)`);
