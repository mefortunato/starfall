#!/usr/bin/env node
// Builds client/public/models/melee-kit.glb from the Quaternius "Medieval Weapons" pack (CC0; unpacked by hand into the gitignored
// assets-src/melee/). The pack ships FBX, OBJ and Blend only and there is no Blender here, so this reads the OBJ + MTL files
// (plain text, no loader shims needed) and writes glTF with @gltf-transform: one top-level node per model named after the pack
// model, one flat-colour material per pack material (shared, no textures, no UVs), then welds, quantises and meshopt-compresses.
// Models are those listed in client/src/melee-models-data.js (MELEE_KIT_MODELS).
//   node tools/melee/build-melee-kit.mjs [--src assets-src/melee]
import fs from 'node:fs';
import path from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization, KHRONOS_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, quantize, meshopt, reorder, weld } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { MELEE_KIT_MODELS } from '../../client/src/melee-models-data.js';

const argi = process.argv.indexOf('--src');
const SRC = path.resolve(argi > 0 ? process.argv[argi + 1] : 'assets-src/melee');
const OUT = path.resolve('client/public/models/melee-kit.glb');
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(KHRONOS_EXTENSIONS).registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

function readMtl(file) {
  const mats = {};
  let cur = null;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const [k, ...v] = line.trim().split(/\s+/);
    if (k === 'newmtl') cur = mats[v[0]] = { kd: [0.5, 0.5, 0.5] };
    else if (k === 'Kd' && cur) cur.kd = v.map(Number);
  }
  return mats;
}

/** OBJ -> { materialName: { pos[], nrm[], idx[] } } (a vertex is a unique position/normal pair; quads and n-gons fan-triangulated). */
function readObj(file) {
  const V = [], N = [], groups = {};
  let cur = null;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const p = line.trim().split(/\s+/);
    if (p[0] === 'v') V.push(p.slice(1, 4).map(Number));
    else if (p[0] === 'vn') N.push(p.slice(1, 4).map(Number));
    else if (p[0] === 'usemtl') cur = groups[p[1]] ??= { pos: [], nrm: [], idx: [], map: new Map() };
    else if (p[0] === 'f') {
      const ids = p.slice(1).map((t) => {
        const [vi, , ni] = t.split('/');
        const key = `${vi}/${ni}`;
        let id = cur.map.get(key);
        if (id === undefined) {
          id = cur.pos.length / 3;
          cur.map.set(key, id);
          cur.pos.push(...V[+vi - 1]);
          cur.nrm.push(...(ni ? N[+ni - 1] : [0, 1, 0]));
        }
        return id;
      });
      for (let i = 1; i < ids.length - 1; i++) cur.idx.push(ids[0], ids[i], ids[i + 1]);
    }
  }
  return groups;
}

const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene('kit');
const materials = new Map();
let tris = 0;
for (const name of MELEE_KIT_MODELS) {
  const objFile = path.join(SRC, 'OBJ', `${name}.obj`);
  if (!fs.existsSync(objFile)) throw new Error(`missing ${objFile}`);
  const mtl = readMtl(path.join(SRC, 'OBJ', `${name}.mtl`));
  const node = doc.createNode(name);
  scene.addChild(node);
  const mesh = doc.createMesh(name);
  for (const [mname, g] of Object.entries(readObj(objFile))) {
    let mat = materials.get(mname);
    if (!mat) {
      const kd = mtl[mname]?.kd || [0.5, 0.5, 0.5];
      mat = doc.createMaterial(mname).setBaseColorFactor([kd[0], kd[1], kd[2], 1]).setMetallicFactor(0).setRoughnessFactor(0.6);   // Kd is linear (Blender export)
      materials.set(mname, mat);
    }
    const acc = (type, arr, T) => doc.createAccessor().setType(type).setArray(T.from(arr)).setBuffer(buffer);
    mesh.addPrimitive(doc.createPrimitive().setMaterial(mat)
      .setAttribute('POSITION', acc('VEC3', g.pos, Float32Array)).setAttribute('NORMAL', acc('VEC3', g.nrm, Float32Array))
      .setIndices(acc('SCALAR', g.idx, Uint32Array)));
    tris += g.idx.length / 3;
  }
  node.setMesh(mesh);
}
await doc.transform(weld({ tolerance: 0 }), dedup(), prune(), reorder({ encoder: MeshoptEncoder }), quantize(), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
await io.write(OUT, doc);
console.log(`wrote ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB, ${MELEE_KIT_MODELS.length} models, ${tris} source triangles)`);
