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
/** A reed clump: blades of four segments that rise and arch over, and brown seed heads on straight stems. Tile: left 3/4 blade, rest head. */
function reed({ blades, heads, seed }, H, lod) {
  let a = seed * 7919; const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const P = [], N = [], U = [], I = [], seg = lod ? 2 : 4;
  for (let b = 0; b < blades; b++) {
    const head = b < heads, ang = rnd() * 6.283, r = Math.sqrt(rnd()) * 0.22, x = Math.cos(ang) * r, z = Math.sin(ang) * r, turn = ang + (rnd() - 0.5) * 1.6;
    const len = H * (head ? 0.92 + rnd() * 0.16 : 0.6 + rnd() * 0.45), over = head ? 0.05 : 0.12 + rnd() * rnd() * 0.75, w = (head ? 0.0072 : 0.011 + rnd() * 0.008) * (lod ? 1.5 : 1), dx = Math.cos(turn), dz = Math.sin(turn);
    if (lod && !head && b % 3 === 0) continue;
    const k = P.length / 3;
    for (let i = 0; i <= seg; i++) {
      const t = i / seg, out = over * len * t * t * 0.8, y = len * (t - over * 0.45 * t * t * t), ww = w * (head ? 1 : Math.pow(1 - t, 0.55) * (0.6 + 1.2 * t * (1 - t)) + 0.03);
      for (const s of [-1, 1]) { P.push(x + dx * out - dz * s * ww, y, z + dz * out + dx * s * ww); N.push(dx * 0.6 - dz * s * 0.5, 0.5, dz * 0.6 + dx * s * 0.5); U.push(0.05 + (s * 0.5 + 0.5) * 0.6, 0.97 - t * 0.94); }
      if (i) { const q = k + i * 2; I.push(q - 2, q - 1, q, q, q - 1, q + 1); }
    }
    if (head) {   // the same stalk once more, turned a quarter: a flat one would vanish edge-on and leave its head in the air
      const from = P.length / 3 - (seg + 1) * 2, m = P.length / 3;
      for (let i = 0; i <= seg; i++) {
        const l = (from + i * 2) * 3, r = l + 3, u = (from + i * 2) * 2, mx = (P[l] + P[r]) / 2, mz = (P[l + 2] + P[r + 2]) / 2, hx = P[r] - mx, hz = P[r + 2] - mz;
        P.push(mx - hz, P[l + 1], mz + hx, mx + hz, P[l + 1], mz - hx); N.push(...N.slice(l, l + 6)); U.push(...U.slice(u, u + 4));
        if (i < seg) I.push(m + i * 2, m + i * 2 + 1, m + i * 2 + 3, m + i * 2, m + i * 2 + 3, m + i * 2 + 2);
      }
    }
    if (head) {   // a slim blunt cylinder with the dry spike of the male flower above it
      const m = P.length / 3, y0 = len * 0.84, sides = lod ? 4 : 7, R = [0.002, 0.0095, 0.0115, 0.0115, 0.009, 0.0025, 0.0015], T = [0, 0.03, 0.12, 0.62, 0.68, 0.72, 1], hh = 0.2 + rnd() * 0.06;
      for (let j = 0; j < R.length; j++) for (let i = 0; i < sides; i++) { const q = (i / sides) * 6.283, t = T[j], along = (y0 + t * hh) / len, o = over * len * along * along * 0.8; P.push(x + dx * o + Math.cos(q) * R[j], y0 + t * hh, z + dz * o + Math.sin(q) * R[j]); N.push(Math.cos(q), 0.1, Math.sin(q)); U.push(0.8 + 0.15 * (i / sides), 0.9 - t * 0.8); }
      for (let j = 0; j < R.length - 1; j++) for (let i = 0; i < sides; i++) { const q = m + j * sides + i, n = m + j * sides + ((i + 1) % sides); I.push(q, q + sides, n, n, q + sides, n + sides); }
    }
  }
  return { P: Float32Array.from(P), N: Float32Array.from(N), U: Float32Array.from(U), I: Uint32Array.from(I) };
}
const chunks = [], plants = {};
let at = 0;
const put = (a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), o = at; chunks.push(b); at += b.length; const pad = (4 - (at % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); at += pad; } return [o, a.length]; };
for (const [name, R] of [...Object.entries(UNDER), ...Object.entries(ROCKS)]) {
  const rock = !!R.size, made = R.reed && [reed(R.reed, R.height, 0), reed(R.reed, R.height, 1)]; let m = made ? made[0] : mesh(R.asset, R.node); const n = m.P.length / 3, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < m.P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], m.P[i]); hi[i % 3] = Math.max(hi[i % 3], m.P[i]); }
  const k = rock ? R.size / Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) : R.height / hi[1], c = rock ? [(lo[0] + hi[0]) / 2, 0, (lo[2] + hi[2]) / 2] : [0, 0, 0];
  let reach = 0, radius = 0;
  for (let i = 0; i < n; i++) { const q = [0, 1, 2].map((a) => (m.P[i * 3 + a] - c[a]) * k); reach = Math.max(reach, ...q.map(Math.abs)); radius = Math.max(radius, Math.hypot(q[0], q[2])); }
  const tile = rock ? ROCK_SETS.indexOf(R.asset) : SHEET.order.indexOf(R.asset ?? 'reed'), cols = rock ? 2 : SHEET.width / SHEET.tile, rows = rock ? 1 : SHEET.height / SHEET.tile;
  const lods = (R.tris ?? [0, 1]).map((tris) => {
    if (made) m = made[tris];
    const I = made ? m.I : reduce(m, tris), map = new Map(), idx = new Uint16Array(I.length);
    I.forEach((v, i) => { if (!map.has(v)) map.set(v, map.size); idx[i] = map.get(v); });
    const nV = map.size, pos = new Int16Array(nV * 4), nor = new Int8Array(nV * 4), uv = new Uint16Array(nV * 2), col = new Uint8Array(nV * 4), clamp = (v) => Math.max(0, Math.min(1, v));
    for (const [v, o] of map) {
      const p = [0, 1, 2].map((a) => (m.P[v * 3 + a] - c[a]) * k), h = Math.max(0, p[1]) / (rock ? 1 : R.height), r = Math.hypot(p[0], p[2]) / Math.max(radius, 1e-6);
      let N = [m.N[v * 3], m.N[v * 3 + 1], m.N[v * 3 + 2]];
      if (!rock) { if (N[1] < 0) N = N.map((x) => -x); N = [N[0] * 0.6, N[1] * 0.6 + 0.7, N[2] * 0.6]; }     // leaves are lit with the meadow, not one by one
      const l = Math.hypot(...N) || 1;
      for (let a = 0; a < 3; a++) { pos[o * 4 + a] = Math.round((p[a] / reach) * 32767); nor[o * 4 + a] = Math.round((N[a] / l) * 127); }
      pos[o * 4 + 3] = rock ? 0 : Math.round(clamp((h * h * 0.5 + r * h * 0.3) * Math.min(1, R.height)) * 32767);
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
