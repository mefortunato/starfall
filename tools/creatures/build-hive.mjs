#!/usr/bin/env node
// Builds client/public/models/vey-hive.glb from art/vey-hive/hive-raw.glb (the image-to-3D result, see art/vey-hive/README.md):
// one near and one far mesh, smooth normals, a smaller texture, and a glow map made from the lime texels. Numbers in
// client/src/hive-kit-data.js (HIVE_BUILD).   node tools/creatures/build-hive.mjs
import { HIVE_BUILD as B } from '../../client/src/hive-kit-data.js';
import { readRaw, thin, paint, newModel, writeModel } from './sculpt-lib.mjs';

const raw = await readRaw('art/vey-hive/hive-raw.glb'), { pos, lo, hi } = raw;
// Centre it on the ground and scale the roots to radius 1.
const cx = (lo[0] + hi[0]) / 2, cz = (lo[2] + hi[2]) / 2, s = 2 / Math.max(hi[0] - lo[0], hi[2] - lo[2]);
for (let i = 0; i < pos.length; i += 3) { pos[i] = (pos[i] - cx) * s; pos[i + 1] = (pos[i + 1] - lo[1]) * s; pos[i + 2] = (pos[i + 2] - cz) * s; }

const maps = paint(raw.image, B), { doc, scene, mat, acc } = newModel('hive', maps);
B.triangles.forEach((want, lod) => {
  const m = thin(raw, want);
  scene.addChild(doc.createNode(`hive_lod${lod}`).setMesh(doc.createMesh(`hive_lod${lod}`).addPrimitive(doc.createPrimitive()
    .setAttribute('POSITION', acc('VEC3', m.pos)).setAttribute('NORMAL', acc('VEC3', m.normal)).setAttribute('TEXCOORD_0', acc('VEC2', m.uv))
    .setIndices(acc('SCALAR', m.idx)).setMaterial(mat))));
  console.log(`hive_lod${lod}: ${raw.idx.length / 3} -> ${m.idx.length / 3} triangles, ${m.pos.length / 3} vertices`);
});
const kb = await writeModel(doc, 'client/public/models/vey-hive.glb');
console.log(`${(maps.lit * 100).toFixed(1)}% of the texture glows; wrote vey-hive.glb (${kb} KB)`);
