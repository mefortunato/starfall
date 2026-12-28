// Places the clumps back as cards and writes client/public/models/forest.bin.  node forest-pack.mjs <workDir> <outDir>
// File: uint32 header length, JSON header, then the arrays (4-byte aligned). Per plant and LOD one vertex stream:
//   position int16 x4 (xyz / 32767 * header scale; w = sway weight), normal int8 x4 (w unused), uv uint16 x2, colour uint8 x4 (rgb, a = occlusion)
// index uint16; the wood's triangles come first, then the cards.
import fs from 'node:fs';
import path from 'node:path';
import { PLANTS, ATLAS_SETS, EXEMPLARS, BAKE_MARGIN, TILES } from './forest-recipe.mjs';
import { mulberry32 } from '../../shared/terrain.js';

const [work, out] = process.argv.slice(2), chunks = [], plants = {};
let at = 0;
const put = (a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), o = at; chunks.push(b); at += b.length; const pad = (4 - (at % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); at += pad; } return [o, a.length]; };
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
let total = 0;
for (const [name, R] of Object.entries(PLANTS)) {
  const G = JSON.parse(fs.readFileSync(path.join(work, `${name}.json`))), rnd = mulberry32(name.length * 7919 + name.charCodeAt(name.length - 1));
  const set = ATLAS_SETS.indexOf(R.atlas), lods = [], reach = Math.max(R.height, Math.hypot(G.hi[0], G.hi[2]), Math.hypot(G.lo[0], G.lo[2])) * 1.25;
  // Wood of LOD2 (the impostor bake uses LOD0) is not needed: LODs 0 and 1 have wood, both with cards.
  for (const li of [0, 1]) {
    const P = [], N = [], U = [], C = [], I = [], W = G.wood[li];
    for (let v = 0; v < W.P.length / 3; v++) {
      const p = W.P.slice(v * 3, v * 3 + 3), h = Math.max(0, p[1] / R.height);
      P.push(...p, h * h * 0.6); N.push(...W.N.slice(v * 3, v * 3 + 3)); U.push(0, 0); C.push(...W.C.slice(v * 3, v * 3 + 3), W.O[v]);
    }
    I.push(...W.I); const wood = I.length, sizeOf = (c) => Math.max(c.e[0][1] - c.e[0][0], c.e[1][1] - c.e[1][0]), typical = G.lods[li].map(sizeOf).sort((a, b) => a - b)[G.lods[li].length >> 1];
    for (const c of G.lods[li]) {
      const size = Math.min(1.35 * typical, Math.max(0.75 * typical, sizeOf(c))), half = size * 0.62 * BAKE_MARGIN * (li ? 1.12 : 1.16);
      const ex = Math.floor(rnd() * EXEMPLARS), flip = rnd() < 0.5 ? -1 : 1, roll = (rnd() - 0.5) * 0.5, cr = Math.cos(roll), sr = Math.sin(roll);
      const v0 = c.v.map((x, i) => x * cr + c.n[i] * sr), n0 = c.n.map((x, i) => x * cr - c.v[i] * sr);
      const rim = [c.c[0] - G.mid[0], (c.c[1] - G.mid[1]) * (G.conifer ? 0.25 : 0.9), c.c[2] - G.mid[2]];
      // Two cards along the clump and one across its end: a crown is mostly seen from outside, straight at the ends of its clumps.
      const ex2 = (ex + 1 + Math.floor(rnd() * (EXEMPLARS - 1))) % EXEMPLARS;
      for (const [view, across, off, long, k] of [[0, v0, n0, c.u, 1], [1, n0, v0, c.u, 1], [0, n0, c.u, v0, 0.86]]) {
        const b = P.length / 4, tile = (set * EXEMPLARS + (k < 1 ? ex2 : ex)) * 2 + view, tx = (tile % TILES.cols) * TILES.size, ty = Math.floor(tile / TILES.cols) * TILES.size;
        const lean = (rnd() - 0.5) * 0.35, ac = unit(across.map((x, i) => x + off[i] * lean));
        for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const p = [0, 1, 2].map((i) => c.c[i] + (long[i] * s + ac[i] * t * flip) * half * k + (k < 1 ? c.u[i] * half * 0.3 : 0));
          const r = Math.hypot(p[0], p[2]) / R.height, h = Math.max(0, p[1] / R.height);
          P.push(...p, h * h * 0.6 + r * 0.55 + (s > 0 ? 0.12 : 0));
          // Lit as one soft volume: outwards from the crown's heart, up, and a little along the card's own bulge.
          const o = unit(rim), bulge = [0, 1, 2].map((i) => long[i] * s * 0.35 + ac[i] * t * flip * 0.35);
          N.push(...unit([o[0] + bulge[0], o[1] + bulge[1] + 0.55, o[2] + bulge[2]]));
          U.push((tx + (s * 0.5 + 0.5) * (TILES.size - 1) + 0.5) / TILES.width, (ty + (0.5 - t * 0.5) * (TILES.size - 1) + 0.5) / TILES.height);
          const v = 0.95 + ((c.c[0] * 13.7 + c.c[1] * 7.3) % 1 + 1) % 1 * 0.1; C.push(v / 1.2, v / 1.2, v / 1.2 * 0.98, c.ao);
        }
        I.push(b, b + 1, b + 2, b, b + 2, b + 3);
      }
    }
    const nV = P.length / 4; if (nV > 65535) throw new Error('too many vertices');
    const q = (v, m) => Math.max(-m, Math.min(m, Math.round(v * m))), pos = new Int16Array(nV * 4), nor = new Int8Array(nV * 4), uv = new Uint16Array(nV * 2), col = new Uint8Array(nV * 4);
    for (let v = 0; v < nV; v++) {
      for (let a = 0; a < 3; a++) { pos[v * 4 + a] = q(P[v * 4 + a] / reach, 32767); nor[v * 4 + a] = q(N[v * 3 + a], 127); }
      pos[v * 4 + 3] = q(Math.min(1, P[v * 4 + 3]), 32767); uv[v * 2] = Math.round(U[v * 2] * 65535); uv[v * 2 + 1] = Math.round(U[v * 2 + 1] * 65535);
      for (let a = 0; a < 4; a++) col[v * 4 + a] = Math.round(Math.max(0, Math.min(1, C[v * 4 + a])) * 255);
    }
    lods.push({ wood, position: put(pos), normal: put(nor), uv: put(uv), color: put(col), index: put(new Uint16Array(I)) }); total += I.length / 3;
  }
  const rad = Math.max(...G.lods[0].map((c) => Math.hypot(c.c[0], c.c[2]))) * 1.12;
  plants[name] = { bush: !!R.bush, conifer: G.conifer, height: R.height, radius: +rad.toFixed(2), scale: reach, lods };
}
const head = Buffer.from(JSON.stringify({ plants })), pad = Buffer.alloc((4 - (head.length % 4)) % 4, 32), len = Buffer.alloc(4); len.writeUInt32LE(head.length + pad.length);
fs.writeFileSync(path.join(out, 'forest.bin'), Buffer.concat([len, head, pad, ...chunks]));
console.log('forest.bin', (at / 1024).toFixed(0), 'KB', Object.entries(plants).map(([n, p]) => `${n} ${p.lods.map((l) => l.index[1] / 3).join('/')} r${p.radius}`).join('  '));
