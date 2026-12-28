// Geometry half of build-forest.mjs: reads a Poly Haven glTF, splits foliage from wood, groups the foliage into clumps, and writes
// what the baker and the assembler need. Run per plant (one process each):  node forest-geometry.mjs <plant> <outDir>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { MeshoptSimplifier } from 'meshoptimizer';
import { PLANTS, EXEMPLARS } from './forest-recipe.mjs';
import { mulberry32 } from '../../shared/terrain.js';

const SRC = path.resolve(import.meta.dirname, '../../assets-src/polyhaven');

function readPrims(asset, nodeMatch) {
  const dir = path.join(SRC, asset), j = JSON.parse(fs.readFileSync(path.join(dir, `${asset}.gltf`)));
  const bins = j.buffers.map((b) => fs.readFileSync(path.join(dir, b.uri)));
  const acc = (i) => {
    const a = j.accessors[i], v = j.bufferViews[a.bufferView], b = bins[v.buffer];
    const T = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array }[a.componentType], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const off = b.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    if (v.byteStride && v.byteStride !== n * T.BYTES_PER_ELEMENT) throw new Error('interleaved');
    return new T(b.buffer.slice(off, off + a.count * n * T.BYTES_PER_ELEMENT));
  };
  const out = [];
  for (const node of j.nodes) {
    if (node.mesh == null || !node.name.includes(nodeMatch)) continue;
    for (const p of j.meshes[node.mesh].primitives) {
      const m = j.materials[p.material], t = m.pbrMetallicRoughness?.baseColorTexture;
      const img = t ? j.images[j.textures[t.index].source].uri : null;
      out.push({ name: m.name, image: img && path.join(dir, img), pos: acc(p.attributes.POSITION), nor: acc(p.attributes.NORMAL), uv: acc(p.attributes.TEXCOORD_0), idx: acc(p.indices) });
    }
    break;
  }
  return out;
}

/** Decodes an image to { w, h, data RGB } with ffmpeg. */
function image(file, size = 512) {
  return { w: size, h: size, data: execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${size}:${size}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 }) };
}

/** Connected pieces (single leaves or twigs) of an indexed mesh: { of: piece per triangle, n, centre, size }. */
function pieces(p) {
  const n = p.pos.length / 3, parent = new Int32Array(n).map((_, i) => i);
  const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
  for (let i = 0; i < p.idx.length; i += 3) { const a = find(p.idx[i]), b = find(p.idx[i + 1]), c = find(p.idx[i + 2]); parent[b] = a; parent[find(c)] = a; }
  const id = new Map(), of = new Int32Array(p.idx.length / 3);
  for (let t = 0; t < of.length; t++) { const r = find(p.idx[t * 3]); let k = id.get(r); if (k == null) id.set(r, k = id.size); of[t] = k; }
  const m = id.size, c = new Float64Array(m * 4);
  for (let t = 0; t < of.length; t++) for (let k = 0; k < 3; k++) { const v = p.idx[t * 3 + k] * 3, q = of[t] * 4; c[q] += p.pos[v]; c[q + 1] += p.pos[v + 1]; c[q + 2] += p.pos[v + 2]; c[q + 3]++; }
  const centre = new Float32Array(m * 3), size = new Float32Array(m);
  for (let k = 0; k < m; k++) { for (let a = 0; a < 3; a++) centre[k * 3 + a] = c[k * 4 + a] / c[k * 4 + 3]; size[k] = c[k * 4 + 3] / 3; }
  return { of, n: m, centre, size };
}

/** k-means with seeded k-means++-like starts over points (xyz array). */
function kmeans(pts, K, rnd, iters = 14) {
  const n = pts.length / 3, cen = new Float32Array(K * 3), of = new Int32Array(n);
  const d2 = new Float32Array(n).fill(1e9);
  let cur = Math.floor(rnd() * n);
  for (let k = 0; k < K; k++) {
    for (let a = 0; a < 3; a++) cen[k * 3 + a] = pts[cur * 3 + a];
    let best = 0;
    for (let i = 0; i < n; i++) { const d = (pts[i * 3] - cen[k * 3]) ** 2 + (pts[i * 3 + 1] - cen[k * 3 + 1]) ** 2 + (pts[i * 3 + 2] - cen[k * 3 + 2]) ** 2; if (d < d2[i]) d2[i] = d; const w = d2[i] * (0.4 + 0.6 * rnd()); if (w > best) { best = w; cur = i; } }
  }
  for (let it = 0; it < iters; it++) {
    const s = new Float64Array(K * 4);
    for (let i = 0; i < n; i++) {
      let b = 0, bd = 1e9; const x = pts[i * 3], y = pts[i * 3 + 1], z = pts[i * 3 + 2];
      for (let k = 0; k < K; k++) { const d = (x - cen[k * 3]) ** 2 + (y - cen[k * 3 + 1]) ** 2 + (z - cen[k * 3 + 2]) ** 2; if (d < bd) { bd = d; b = k; } }
      of[i] = b; s[b * 4] += x; s[b * 4 + 1] += y; s[b * 4 + 2] += z; s[b * 4 + 3]++;
    }
    for (let k = 0; k < K; k++) if (s[k * 4 + 3]) for (let a = 0; a < 3; a++) cen[k * 3 + a] = s[k * 4 + a] / s[k * 4 + 3];
  }
  return { cen, of };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };

/** Frame of a point set: u the long axis (pointing away from `from`), n the thin one (pointing up / out), v across. */
function frame(pts, c, from) {
  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of pts) { const d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]]; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) C[i][j] += d[i] * d[j]; }
  const mul = (M, v) => [dot(M[0], v), dot(M[1], v), dot(M[2], v)];
  const out = unit([c[0] - from[0], c[1] - from[1], c[2] - from[2]]);
  let u = out.slice(); for (let i = 0; i < 24; i++) u = unit(mul(C, u));
  // Blend with the outward direction so round clumps (no clear long axis) still grow outwards.
  if (dot(u, out) < 0) u = u.map((v) => -v);
  u = unit([u[0] + out[0] * 0.8, u[1] + out[1] * 0.8, u[2] + out[2] * 0.8]);
  let v = unit(cross([0, 1, 0], u)); if (!Number.isFinite(v[0]) || Math.abs(u[1]) > 0.98) v = [1, 0, 0];
  const l2 = mul(C, u); const defl = C.map((r, i) => r.map((x, j) => x - u[i] * l2[j]));
  for (let i = 0; i < 24; i++) { v = mul(defl, v); const k = dot(v, u); v = unit([v[0] - u[0] * k, v[1] - u[1] * k, v[2] - u[2] * k]); }
  let n = unit(cross(u, v)); if (n[1] < 0) { n = n.map((x) => -x); v = v.map((x) => -x); }
  return { u, v, n };
}

async function main(name, out) {
  const R = PLANTS[name], rnd = mulberry32([...name].reduce((s, c) => s * 31 + c.charCodeAt(0) | 0, 7));
  await MeshoptSimplifier.ready;
  const prims = readPrims(R.asset, R.node);
  const leaves = prims.filter((p) => R.leaf.test(p.name)), twigs = prims.filter((p) => !R.leaf.test(p.name) && R.twig.test(p.name)), woods = prims.filter((p) => R.wood.test(p.name));
  // Height and foot at the origin.
  let y0 = Infinity, y1 = -Infinity; for (const p of prims) for (let i = 1; i < p.pos.length; i += 3) { if (p.pos[i] < y0) y0 = p.pos[i]; if (p.pos[i] > y1) y1 = p.pos[i]; }
  const S = R.height / y1; for (const p of prims) for (let i = 0; i < p.pos.length; i++) p.pos[i] *= S;
  const L = leaves[0], pc = pieces(L);
  // A piece that is a whole spray (one connected mesh) is fine: clusters are over pieces weighted once.
  const every = Math.max(1, pc.n / 24000), pick = Array.from({ length: Math.floor(pc.n / every) }, (_, i) => Math.floor(i * every));
  const pts = new Float32Array(pick.length * 3); pick.forEach((k, i) => pts.set(pc.centre.subarray(k * 3, k * 3 + 3), i * 3));
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < pts.length; i++) { lo[i % 3] = Math.min(lo[i % 3], pts[i]); hi[i % 3] = Math.max(hi[i % 3], pts[i]); }
  const mid = [(lo[0] + hi[0]) / 2, lo[1] + (hi[1] - lo[1]) * 0.35, (lo[2] + hi[2]) / 2];
  const conifer = /fir|pine/.test(name);
  const axisAt = (c) => conifer ? [0, c[1] - 0.12 * Math.hypot(c[0], c[2]), 0] : [mid[0], Math.min(mid[1], c[1] - 0.15), mid[2]];

  // Leaf density grid -> ambient occlusion at a point (light from the upper hemisphere through the crown).
  const G = 40, dens = new Float32Array(G ** 3), ext = [0, 1, 2].map((a) => (hi[a] - lo[a]) * 1.02 || 1);
  const cell = (p) => [0, 1, 2].map((a) => Math.floor((p[a] - lo[a]) / ext[a] * G));
  for (let i = 0; i < pts.length; i += 3) { const [a, b, c] = cell([pts[i], pts[i + 1], pts[i + 2]]); dens[(Math.min(G - 1, c) * G + Math.min(G - 1, b)) * G + Math.min(G - 1, a)]++; }
  const filled = dens.reduce((s, v) => s + (v > 0), 0), meanD = pts.length / 3 / filled;
  const DIR = []; for (let i = 0; i < 26; i++) { const y = 1 - (i + 0.5) / 26 * 1.15, r = Math.sqrt(1 - y * y), f = i * 2.39996; DIR.push([Math.cos(f) * r, y, Math.sin(f) * r]); }
  const stepLen = Math.max(...ext) / G;
  const ao = (p) => { let s = 0; for (const d of DIR) { let tau = 0; for (let k = 1.5; k < 26; k++) { const [a, b, c] = cell([p[0] + d[0] * k * stepLen, p[1] + d[1] * k * stepLen, p[2] + d[2] * k * stepLen]); if (a < 0 || b < 0 || c < 0 || a >= G || b >= G || c >= G) { if (k > 6) break; continue; } tau += dens[(c * G + b) * G + a] / meanD; } s += Math.exp(-tau * 0.16); } return s / DIR.length; };

  // Clumps per LOD.
  const lods = R.clusters.map((K, li) => {
    const { cen, of } = kmeans(pts, K, rnd), mem = Array.from({ length: K }, () => []);
    of.forEach((k, i) => mem[k].push([pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]]));
    return mem.filter((m) => m.length > 2).map((m, k) => {
      const c = [0, 1, 2].map((a) => m.reduce((s, p) => s + p[a], 0) / m.length), f = frame(m, c, axisAt(c));
      const e = ['u', 'v', 'n'].map((ax) => { const d = m.map((p) => dot([p[0] - c[0], p[1] - c[1], p[2] - c[2]], f[ax])).sort((a, b) => a - b); return [d[Math.floor(d.length * 0.03)], d[Math.floor(d.length * 0.97)]]; });
      return { c, ...f, e, n0: m.length, ao: ao(c) };
    });
  });

  // Exemplars: clumps of the LOD0 grouping with typical size and many leaves, far apart from each other.
  // Typical size matters: a small clump blown up over a big one would grow leaves like plates.
  const size = (c) => Math.max(c.e[0][1] - c.e[0][0], c.e[1][1] - c.e[1][0]), typical = lods[0].map(size).sort((a, b) => a - b)[lods[0].length >> 1];
  const wantN = EXEMPLARS, base = lods[0].filter((c) => Math.abs(size(c) / typical - 1.05) < 0.17), byCount = [...base].sort((a, b) => b.n0 - a.n0).slice(Math.floor(base.length * 0.04), Math.max(12, Math.ceil(base.length * 0.35)));
  const ex = []; while (ex.length < wantN) { let best = null, bd = -1; for (const c of byCount) { const d = ex.length ? Math.min(...ex.map((e) => Math.hypot(e.c[0] - c.c[0], e.c[1] - c.c[1], e.c[2] - c.c[2]))) : c.n0; if (d > bd) { bd = d; best = c; } } ex.push(best); }
  const exOut = ex.map((c, i) => {
    const half = size(c) * 0.62, inside = (x, y, z) => { const d = [x - c.c[0], y - c.c[1], z - c.c[2]], a = dot(d, c.u) / half, b = dot(d, c.v) / half, e = dot(d, c.n) / half; return a * a + b * b + e * e * 0.8 < 1; };
    const parts = [];
    for (const p of [...leaves, ...twigs]) {
      const q = p === L ? pc : pieces(p), keep = new Uint8Array(q.n); for (let k = 0; k < q.n; k++) keep[k] = inside(q.centre[k * 3], q.centre[k * 3 + 1], q.centre[k * 3 + 2]) ? 1 : 0;
      // Bare stems in the leaf mesh would bake to bright straps: long pieces that are not a spray of leaves stay out.
      if (p === L && R.stems) { const lo2 = new Float32Array(q.n * 3).fill(1e9), hi2 = new Float32Array(q.n * 3).fill(-1e9); for (let t = 0; t < q.of.length; t++) for (let j = 0; j < 3; j++) for (let a = 0; a < 3; a++) { const x = p.pos[p.idx[t * 3 + j] * 3 + a], o = q.of[t] * 3 + a; if (x < lo2[o]) lo2[o] = x; if (x > hi2[o]) hi2[o] = x; } for (let k = 0; k < q.n; k++) if (Math.hypot(hi2[k * 3] - lo2[k * 3], hi2[k * 3 + 1] - lo2[k * 3 + 1], hi2[k * 3 + 2] - lo2[k * 3 + 2]) > half * R.stems) keep[k] = 0; }
      const map = new Map(), P = [], N = [], U = [], I = [];
      const whole = p !== L;   // twigs are long pieces: cut them by triangle instead
      for (let t = 0; t < q.of.length; t++) {
        if (whole ? !inside(p.pos[p.idx[t * 3] * 3], p.pos[p.idx[t * 3] * 3 + 1], p.pos[p.idx[t * 3] * 3 + 2]) : !keep[q.of[t]]) continue;
        for (let k = 0; k < 3; k++) { const v = p.idx[t * 3 + k]; let w = map.get(v); if (w == null) { map.set(v, w = map.size); const d = [0, 1, 2].map((a) => p.pos[v * 3 + a] - c.c[a]), nn = [p.nor[v * 3], p.nor[v * 3 + 1], p.nor[v * 3 + 2]]; P.push(dot(d, c.u) / half, dot(d, c.v) / half, dot(d, c.n) / half); N.push(dot(nn, c.u), dot(nn, c.v), dot(nn, c.n)); U.push(p.uv[v * 2], p.uv[v * 2 + 1]); } I.push(w); }
      }
      if (I.length) parts.push({ image: p.image, cut: fs.existsSync(p.image.replace(/_diff_1k\.\w+$/, '_alpha_1k.png')) ? p.image.replace(/_diff_1k\.\w+$/, '_alpha_1k.png') : null, leaf: leaves.includes(p), count: [P.length / 3, I.length], P, N, U, I });
    }
    return parts;
  });
  // Wood: merged, simplified, coloured from its scan.
  const wp = [], wn = [], wc = [], wi = [];
  for (const p of woods) {
    const im = image(p.image), b = wp.length / 3;
    for (let v = 0; v < p.pos.length / 3; v++) {
      wp.push(p.pos[v * 3], p.pos[v * 3 + 1], p.pos[v * 3 + 2]); wn.push(p.nor[v * 3], p.nor[v * 3 + 1], p.nor[v * 3 + 2]);
      const x = Math.floor((((p.uv[v * 2] % 1) + 1) % 1) * im.w), y = Math.floor((((p.uv[v * 2 + 1] % 1) + 1) % 1) * im.h), q = (Math.min(im.h - 1, y) * im.w + Math.min(im.w - 1, x)) * 3;
      wc.push(im.data[q] / 255, im.data[q + 1] / 255, im.data[q + 2] / 255);
    }
    for (const i of p.idx) wi.push(i + b);
  }
  // Weld by position so the simplifier can join the parts of a branch.
  const key = new Map(), remap = new Uint32Array(wp.length / 3), W = { P: [], N: [], C: [], k: [] };
  for (let v = 0; v < remap.length; v++) {
    const h = `${Math.round(wp[v * 3] * 2000)},${Math.round(wp[v * 3 + 1] * 2000)},${Math.round(wp[v * 3 + 2] * 2000)}`; let w = key.get(h);
    if (w == null) { key.set(h, w = key.size); for (let a = 0; a < 3; a++) { W.P.push(wp[v * 3 + a]); W.N.push(0); W.C.push(0); } W.k.push(0); }
    for (let a = 0; a < 3; a++) { W.N[w * 3 + a] += wn[v * 3 + a]; W.C[w * 3 + a] += wc[v * 3 + a]; } W.k[w]++; remap[v] = w;
  }
  let I = new Uint32Array(wi.length), m = 0; for (let t = 0; t < wi.length; t += 3) { const a = remap[wi[t]], b = remap[wi[t + 1]], c = remap[wi[t + 2]]; if (a !== b && b !== c && a !== c) { I[m++] = a; I[m++] = b; I[m++] = c; } } I = I.slice(0, m);
  const WP = new Float32Array(W.P), wood = R.woodTris.map((T) => {
    let r = I; for (const e of [0.004, 0.012, 0.03, 0.08]) { r = MeshoptSimplifier.simplify(I, WP, 3, T * 3, e, ['Prune'])[0]; if (r.length <= T * 3.3) break; }
    const used = new Map(), P = [], N = [], C = [], O = [], J = [];
    for (const v of r) { let w = used.get(v); if (w == null) { used.set(v, w = used.size); P.push(...WP.subarray(v * 3, v * 3 + 3)); N.push(...unit([W.N[v * 3], W.N[v * 3 + 1], W.N[v * 3 + 2]])); C.push(W.C[v * 3] / W.k[v], W.C[v * 3 + 1] / W.k[v], W.C[v * 3 + 2] / W.k[v]); O.push(ao([...WP.subarray(v * 3, v * 3 + 3)])); } J.push(w); }
    return { P, N, C, O, I: J };
  });
  fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify({ name, atlas: R.atlas, height: R.height, mid, lo, hi, conifer, lods, wood, ex: exOut }));
  console.log(name, 'leaves', pc.n, 'clumps', lods.map((l) => l.length).join('/'), 'wood', wood.map((w) => w.I.length / 3).join('/'), 'exemplar tris', exOut.map((e) => e.map((p) => p.I.length / 3 | 0).join('+')).join(' '), 'ao', Math.min(...lods[0].map((c) => c.ao)).toFixed(2), Math.max(...lods[0].map((c) => c.ao)).toFixed(2));
}
await main(process.argv[2], process.argv[3]);
