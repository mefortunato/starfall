#!/usr/bin/env node
// Builds client/public/models/props-kit.glb from the Quaternius Sci-Fi Essentials Kit (CC0), fetched by
// tools/props/fetch-essentials-kit.mjs into assets-src/essentials-kit/. Picks the models listed in client/src/propkit-data.js
// (KIT_MODELS), shrinks their textures to WebP (colour 512 px, roughness/metal 256 px), drops normal maps, simplifies the
// heavier meshes with meshopt (the `ratio` of each entry), removes the chest's rig (it is used in its rest pose), then
// quantises and meshopt-compresses. Needs ImageMagick `convert`.   node tools/props/build-essentials-kit.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization, KHRONOS_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, mergeDocuments, prune, quantize, meshopt, reorder, weld, flatten } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { KIT_MODELS } from '../../client/src/propkit-data.js';

const SRC = path.resolve('assets-src/essentials-kit/glTF');
const OUT = path.resolve('client/public/models/props-kit.glb');
const COLOUR_PX = 512, DATA_PX = 256, QUALITY = 78;
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'props-'));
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
for (const { name, ratio, sloppy } of KIT_MODELS) {
  const doc = await io.read(path.join(SRC, `${name}.gltf`));
  const root = doc.getRoot();
  // Textures: colour 512, the ORM (occlusion/roughness/metal) 256, normals dropped.
  const colourTex = new Set(), dataTex = new Set();
  for (const mat of root.listMaterials()) {
    mat.setNormalTexture(null);
    mat.setOcclusionTexture(null);
    for (const ext of mat.listExtensions()) ext.dispose();   // KHR_materials_specular / ior: not needed
    if (mat.getBaseColorTexture()) colourTex.add(mat.getBaseColorTexture());
    if (mat.getMetallicRoughnessTexture()) dataTex.add(mat.getMetallicRoughnessTexture());
    if (mat.getEmissiveTexture()) colourTex.add(mat.getEmissiveTexture());
  }
  for (const tex of root.listTextures()) {
    const uri = tex.getURI();
    if (!colourTex.has(tex) && !dataTex.has(tex)) continue;
    tex.setImage(webp(uri, dataTex.has(tex) && !colourTex.has(tex) ? DATA_PX : COLOUR_PX)).setMimeType('image/webp').setURI(uri.replace(/\.png$/, '.webp'));
  }
  // Rigged chest (Prop_Chest): use the rest pose, so drop the skin and the joint attributes.
  for (const n of root.listNodes()) if (n.getSkin()) n.setSkin(null);
  for (const s of root.listSkins()) s.dispose();
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
    p.setAttribute('JOINTS_0', null); p.setAttribute('WEIGHTS_0', null);
    for (const k of ['COLOR_0', 'TANGENT', 'TEXCOORD_1']) if (p.getAttribute(k)) p.setAttribute(k, null);
    if (ratio < 1) {
      const idx = p.getIndices(), pos = p.getAttribute('POSITION');
      const target = Math.max(60, Math.floor(idx.getCount() * ratio / 3) * 3);
      const ia = Uint32Array.from(idx.getArray()), pa = new Float32Array(pos.getArray());
      let [out] = MeshoptSimplifier.simplify(ia, pa, 3, target, 0.08, ['LockBorder']);
      // Models with many UV seams keep their borders and stop early: the sloppy (grid) mode finishes the job.
      if (sloppy && out.length > target * 1.4) out = MeshoptSimplifier.simplifySloppy(ia, pa, 3, null, target, 0.08)[0];
      report.push(`${name} ${idx.getCount() / 3} -> ${out.length / 3}`);
      idx.setArray(out);
    } else report.push(`${name} ${p.getIndices().getCount() / 3}`);
  }
  // Animations belong to the chest's rig: not wanted.
  for (const a of root.listAnimations()) a.dispose();
  // One root node named after the model, carrying the whole subtree transform (so the loader can bake it).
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
console.log(`wrote ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB, ${KIT_MODELS.length} models)`);
