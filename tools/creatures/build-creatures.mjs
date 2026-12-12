#!/usr/bin/env node
// Builds client/public/models/creatures.glb from the Quaternius Ultimate Monsters pack (copied by hand into assets-src/monsters/,
// CC0: there is no scripted download) and the Sci-Fi Essentials Kit enemies (assets-src/essentials-kit/, fetched by
// tools/props/fetch-essentials-kit.mjs). Picks the models listed in client/src/creature-models-data.js (KIT_MODELS), keeps only the
// clips the data maps (renamed "<model>|<clip>"), thins the meshes with meshopt (the `ratio` of each entry), resamples the
// animations, shrinks big textures, quantises and meshopt-compresses.   node tools/creatures/build-creatures.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization, KHRONOS_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, mergeDocuments, prune, quantize, meshopt, reorder, weld, resample, simplify } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { KIT_MODELS, CREATURE_MODELS } from '../../client/src/creature-models-data.js';

const SRC = path.resolve('assets-src');
const OUT = path.resolve('client/public/models/creatures.glb');
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;

// Clips each model has to carry: every clip a creature kind that uses it maps.
const wanted = new Map();
for (const spec of Object.values(CREATURE_MODELS)) {
  if (!spec) continue;
  const set = wanted.get(spec.model) ?? new Set();
  for (const c of Object.values(spec.clips)) set.add(c);
  for (const c of Object.values(spec.attackBy ?? {})) set.add(c);
  wanted.set(spec.model, set);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'creatures-'));
const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS).registerExtensions([EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const master = new Document();
master.createExtension(EXTTextureWebP).setRequired(true);
const scene = master.createScene('creatures');
master.createBuffer();

const report = [];
for (const { name, src, ratio } of KIT_MODELS) {
  const file = path.join(SRC, `${src}.gltf`);
  if (!fs.existsSync(file)) throw new Error(`${file} is missing (see docs/ASSETS.md for where the packs come from)`);
  const doc = await io.read(file);
  const root = doc.getRoot();
  let before = 0;
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) before += p.getIndices().getCount() / 3;
  for (const mat of root.listMaterials()) {
    mat.setNormalTexture(null); mat.setOcclusionTexture(null);
    for (const ext of mat.listExtensions()) ext.dispose();
  }
  // Textures: anything over 512 px is shrunk (the monster atlases are flat colour patches, the kit's are real textures).
  for (const tex of root.listTextures()) {
    const size = tex.getSize();
    if (!size || Math.max(...size) <= 512) continue;
    const uri = tex.getURI() || 'tex.png', inp = path.join(tmp, `in-${path.basename(uri)}`), out = path.join(tmp, 'out.webp');
    fs.writeFileSync(inp, tex.getImage());
    execFileSync('convert', [inp, '-resize', '512x512>', '-quality', '80', out]);
    tex.setImage(fs.readFileSync(out)).setMimeType('image/webp').setURI(uri.replace(/\.\w+$/, '.webp'));
  }
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) for (const k of ['COLOR_0', 'TANGENT', 'TEXCOORD_1']) if (p.getAttribute(k)) p.setAttribute(k, null);
  if (ratio < 1) await doc.transform(weld({ tolerance: 0 }), simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.02, lockBorder: true }));
  let after = 0;
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) after += p.getIndices().getCount() / 3;
  // Clips: only the wanted ones, renamed "<model>|<clip>".
  const keep = wanted.get(name) ?? new Set();
  const have = new Set();
  for (const a of root.listAnimations()) {
    if (keep.has(a.getName())) { have.add(a.getName()); a.setName(`${name}|${a.getName()}`); } else a.dispose();
  }
  for (const c of keep) if (!have.has(c)) throw new Error(`${name}: clip ${c} not found`);
  const top = doc.createNode(name);
  for (const s of root.listScenes()) for (const c of s.listChildren()) { s.removeChild(c); top.addChild(c); }
  root.listScenes()[0].addChild(top);
  mergeDocuments(master, doc);
  report.push(`${name}: ${before} -> ${after} triangles, ${have.size} clips`);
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
await master.transform(dedup(), resample({ tolerance: 1e-3 }), prune(), reorder({ encoder: MeshoptEncoder }), quantize(), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
await io.write(OUT, master);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(report.join('\n'));
console.log(`wrote ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB, ${KIT_MODELS.length} models)`);
