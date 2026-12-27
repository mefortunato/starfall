#!/usr/bin/env node
// Builds client/public/models/vey-hive.glb from art/vey-hive/hive-raw.glb (the image-to-3D result, see art/vey-hive/README.md):
// one near and one far mesh, smooth normals, a smaller texture, and a glow map made from the lime texels. Numbers in
// client/src/hive-kit-data.js (HIVE_BUILD). Needs ImageMagick (convert).   node tools/creatures/build-hive.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization, KHRONOS_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { HIVE_BUILD as B } from '../../client/src/hive-kit-data.js';

const SRC = path.resolve('art/vey-hive/hive-raw.glb'), OUT = path.resolve('client/public/models/vey-hive.glb');
await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const src = (await io.read(SRC)).getRoot();
const prim = src.listMeshes()[0].listPrimitives()[0];
const pos = new Float32Array(prim.getAttribute('POSITION').getArray()), uv = new Float32Array(prim.getAttribute('TEXCOORD_0').getArray());
const idx = new Uint32Array(prim.getIndices().getArray());

// Centre it on the ground and scale the roots to radius 1.
const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
for (let i = 0; i < pos.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], pos[i]); hi[k] = Math.max(hi[k], pos[i]); }
const cx = (lo[0] + hi[0]) / 2, cz = (lo[2] + hi[2]) / 2, s = 2 / Math.max(hi[0] - lo[0], hi[2] - lo[2]);
for (let i = 0; i < pos.length; i += 3) { pos[i] = (pos[i] - cx) * s; pos[i + 1] = (pos[i + 1] - lo[1]) * s; pos[i + 2] = (pos[i + 2] - cz) * s; }

/** Area-weighted normals shared by every vertex at the same place, so UV seams do not show as creases. */
function normals(p, ix) {
  const sum = new Map(), key = (v) => `${Math.round(p[v * 3] * 1e4)},${Math.round(p[v * 3 + 1] * 1e4)},${Math.round(p[v * 3 + 2] * 1e4)}`;
  for (let t = 0; t < ix.length; t += 3) {
    const [a, b, c] = [ix[t] * 3, ix[t + 1] * 3, ix[t + 2] * 3];
    const u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (let j = 0; j < 3; j++) { const k = key(ix[t + j]), q = sum.get(k) ?? [0, 0, 0]; for (let i = 0; i < 3; i++) q[i] += n[i]; sum.set(k, q); }
  }
  const out = new Float32Array(p.length);
  for (let v = 0; v < p.length / 3; v++) { const n = sum.get(key(v)) ?? [0, 1, 0], l = Math.hypot(...n) || 1; out.set(n.map((x) => x / l), v * 3); }
  return out;
}

// Textures: the painted colour, and the same colour where it is lime (a little of it elsewhere) as the glow map.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-'));
const f = (n) => path.join(tmp, n);
const size = B.texture, limeMask = B.lime;
fs.writeFileSync(f('src.webp'), src.listTextures()[0].getImage());
execFileSync('convert', [f('src.webp'), '-alpha', 'off', '-resize', `${size}x${size}!`, f('albedo.png')]);
execFileSync('convert', [f('albedo.png'), '-depth', '8', `rgb:${f('albedo.rgb')}`]);
const px = fs.readFileSync(f('albedo.rgb')), paint = Buffer.from(px);
let lit = 0;
const toLinear = (v) => (v / 255) ** 2.2, toByte = (v) => Math.round(255 * v ** (1 / 2.2));   // the map is sRGB: scale the light, not the byte
for (let i = 0; i < px.length; i += 3) {
  const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
  if (g > limeMask.min && b < g * limeMask.blueMax && r > g * limeMask.redMin && r < g * limeMask.redMax) { lit++; paint[i] = px[i] = Math.round(r * limeMask.redGain); }
  else for (let k = 0; k < 3; k++) px[i + k] = toByte(toLinear(px[i + k]) * B.fill);
}
fs.writeFileSync(f('glow.rgb'), px);
fs.writeFileSync(f('paint.rgb'), paint);
execFileSync('convert', ['-size', `${size}x${size}`, '-depth', '8', `rgb:${f('glow.rgb')}`, '-blur', '0x0.8', '-quality', String(B.quality), f('glow.webp')]);
execFileSync('convert', ['-size', `${size}x${size}`, '-depth', '8', `rgb:${f('paint.rgb')}`, '-quality', String(B.quality), f('albedo.webp')]);

const doc = new Document();
doc.createExtension(EXTTextureWebP).setRequired(true);
const buffer = doc.createBuffer(), scene = doc.createScene('vey-hive');
const tex = (n) => doc.createTexture(n).setImage(fs.readFileSync(f(`${n}.webp`))).setMimeType('image/webp');
const mat = doc.createMaterial('hive').setBaseColorTexture(tex('albedo')).setEmissiveTexture(tex('glow')).setEmissiveFactor([1, 1, 1])
  .setMetallicFactor(0).setRoughnessFactor(0.6);
B.triangles.forEach((want, lod) => {
  const [ix] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, uv, 2, [0.4, 0.4], null, want * 3, 1);
  const map = new Map(), out = new Uint32Array(ix.length);
  ix.forEach((v, i) => { if (!map.has(v)) map.set(v, map.size); out[i] = map.get(v); });
  const pick = (a, n) => { const o = new Float32Array(map.size * n); for (const [v, w] of map) for (let k = 0; k < n; k++) o[w * n + k] = a[v * n + k]; return o; };
  const p = pick(pos, 3), acc = (type, a) => doc.createAccessor().setType(type).setArray(a).setBuffer(buffer);
  scene.addChild(doc.createNode(`hive_lod${lod}`).setMesh(doc.createMesh(`hive_lod${lod}`).addPrimitive(doc.createPrimitive()
    .setAttribute('POSITION', acc('VEC3', p)).setAttribute('NORMAL', acc('VEC3', normals(p, out))).setAttribute('TEXCOORD_0', acc('VEC2', pick(uv, 2)))
    .setIndices(acc('SCALAR', out)).setMaterial(mat))));
  console.log(`hive_lod${lod}: ${idx.length / 3} -> ${out.length / 3} triangles, ${map.size} vertices`);
});
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'high' }));
await io.write(OUT, doc);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${(lit / size / size * 100).toFixed(1)}% of the texture glows; wrote ${OUT} (${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
