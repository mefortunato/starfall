#!/usr/bin/env node
// Builds client/public/models/undergrowth.bin (layout of forest.bin, see forest-pack.mjs) and textures undergrowth.webp, rocks.webp
// and rocks_n.webp from the Poly Haven scans fetched by fetch-scans.mjs.   node tools/vegetation/build-undergrowth.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { MeshoptSimplifier as S } from 'meshoptimizer';
import { UNDER, SHEET, ROCKS, ROCK_SETS } from './undergrowth-recipe.mjs';

await S.ready;
const here = import.meta.dirname, root = path.resolve(here, '../..'), src = path.join(root, 'assets-src/polyhaven'), out = path.join(root, 'client/public');
const cache = new Map();
function mesh(asset, part) {
  let g = cache.get(asset);
  if (!g) { g = JSON.parse(fs.readFileSync(path.join(src, asset, `${asset}.gltf`))); g.bin = fs.readFileSync(path.join(src, asset, `${asset}.bin`)); cache.set(asset, g); }
  const node = g.nodes.find((n) => n.mesh !== undefined && n.name.replace(asset, '').includes(part)); if (!node) throw new Error(`${asset}: no ${part}`);
  const p = g.meshes[node.mesh].primitives[0], T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }, N = { SCALAR: 1, VEC2: 2, VEC3: 3 };
  const get = (i) => { const a = g.accessors[i], v = g.bufferViews[a.bufferView], n = N[a.type], C = T[a.componentType], at = (v.byteOffset ?? 0) + (a.byteOffset ?? 0); if (v.byteStride && v.byteStride !== n * C.BYTES_PER_ELEMENT) throw new Error('interleaved'); return new C(g.bin.buffer.slice(g.bin.byteOffset + at, g.bin.byteOffset + at + a.count * n * C.BYTES_PER_ELEMENT)); };
  return { P: get(p.attributes.POSITION), N: get(p.attributes.NORMAL), U: get(p.attributes.TEXCOORD_0), I: Uint32Array.from(get(p.indices)) };
}
/** Fewer triangles; whole small leaves may go (prune), the rest keep their outline and UVs. */
function reduce(m, tris) {
  if (m.I.length / 3 <= tris) return m.I;
  const attr = new Float32Array((m.P.length / 3) * 5);
  for (let i = 0; i < m.P.length / 3; i++) attr.set([m.N[i * 3], m.N[i * 3 + 1], m.N[i * 3 + 2], m.U[i * 2] * 4, m.U[i * 2 + 1] * 4], i * 5);
  const [I] = S.simplifyWithAttributes(m.I, m.P, 3, attr, 5, [0.2, 0.2, 0.2, 0.6, 0.6], null, tris * 3, 1, ['Prune']);
  return I;
}
const chunks = [], plants = {};
let at = 0;
const put = (a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), o = at; chunks.push(b); at += b.length; const pad = (4 - (at % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); at += pad; } return [o, a.length]; };
for (const [name, R] of [...Object.entries(UNDER), ...Object.entries(ROCKS)]) {
  const rock = !!R.size, m = mesh(R.asset, R.node), n = m.P.length / 3, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < m.P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], m.P[i]); hi[i % 3] = Math.max(hi[i % 3], m.P[i]); }
  const k = rock ? R.size / Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) : R.height / hi[1], c = rock ? [(lo[0] + hi[0]) / 2, 0, (lo[2] + hi[2]) / 2] : [0, 0, 0];
  let reach = 0, radius = 0;
  for (let i = 0; i < n; i++) { const q = [0, 1, 2].map((a) => (m.P[i * 3 + a] - c[a]) * k); reach = Math.max(reach, ...q.map(Math.abs)); radius = Math.max(radius, Math.hypot(q[0], q[2])); }
  const tile = rock ? ROCK_SETS.indexOf(R.asset) : SHEET.order.indexOf(R.asset), cols = rock ? 2 : SHEET.width / SHEET.tile, rows = rock ? 1 : SHEET.height / SHEET.tile;
  const lods = R.tris.map((tris) => {
    const I = reduce(m, tris), map = new Map(), idx = new Uint16Array(I.length);
    I.forEach((v, i) => { if (!map.has(v)) map.set(v, map.size); idx[i] = map.get(v); });
    const nV = map.size, pos = new Int16Array(nV * 4), nor = new Int8Array(nV * 4), uv = new Uint16Array(nV * 2), col = new Uint8Array(nV * 4), clamp = (v) => Math.max(0, Math.min(1, v));
    for (const [v, o] of map) {
      const p = [0, 1, 2].map((a) => (m.P[v * 3 + a] - c[a]) * k), h = Math.max(0, p[1]) / (rock ? 1 : R.height), r = Math.hypot(p[0], p[2]) / Math.max(radius, 1e-6);
      let N = [m.N[v * 3], m.N[v * 3 + 1], m.N[v * 3 + 2]];
      if (!rock) { if (N[1] < 0) N = N.map((x) => -x); N = [N[0] * 0.6, N[1] * 0.6 + 0.7, N[2] * 0.6]; }     // leaves are lit with the meadow, not one by one
      const l = Math.hypot(...N) || 1;
      for (let a = 0; a < 3; a++) { pos[o * 4 + a] = Math.round((p[a] / reach) * 32767); nor[o * 4 + a] = Math.round((N[a] / l) * 127); }
      pos[o * 4 + 3] = rock ? 0 : Math.round(clamp(h * h * 0.5 + r * h * 0.3) * R.height * 32767);
      const u = clamp(m.U[v * 2] - Math.floor(m.U[v * 2] - 1e-6)), w = clamp(m.U[v * 2 + 1] - Math.floor(m.U[v * 2 + 1] - 1e-6));
      uv[o * 2] = Math.max(1, Math.round(((tile % cols) + u) / cols * 65535)); uv[o * 2 + 1] = Math.round((Math.floor(tile / cols) + w) / rows * 65535);
      const ao = rock ? clamp(0.55 + h * 1.1) : clamp(0.25 + h * 0.9 + r * 0.25);
      col.set([213, 213, 213, Math.round(ao * 255)], o * 4);
    }
    return { wood: 0, position: put(pos), normal: put(nor), uv: put(uv), color: put(col), index: put(idx) };
  });
  plants[name] = { bush: true, rock, height: rock ? hi[1] * k : R.height, radius: +radius.toFixed(3), scale: reach, lods };
  console.log(name, lods.map((l) => l.index[1] / 3).join('/'), 'h', plants[name].height.toFixed(2), 'r', plants[name].radius);
}
const head = Buffer.from(JSON.stringify({ plants })), pad = Buffer.alloc((4 - (head.length % 4)) % 4, 32), len = Buffer.alloc(4); len.writeUInt32LE(head.length + pad.length);
fs.writeFileSync(path.join(out, 'models/undergrowth.bin'), Buffer.concat([len, head, pad, ...chunks]));
console.log('undergrowth.bin', ((at + head.length) / 1024) | 0, 'KB');
console.log(execFileSync('python3', ['-I', path.join(here, 'undergrowth-atlas.py'), src, JSON.stringify({ SHEET, ROCK_SETS }), path.join(out, 'textures')]).toString().trim());
