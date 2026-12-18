// Generates tileable 512x512 PBR terrain textures (albedo, normal, packed roughness)
// into client/public/textures/ using deterministic periodic noise and Worley cells.
// Run: node tools/textures/generate-terrain-textures.mjs

import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../../client/public/textures');
const SIZE = 512;

// --- Minimal deterministic PNG encoder (RGBA 8-bit) ---
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function writePng(filePath, width, height, rgba) {
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter: None
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
  writeFileSync(filePath, png);
}

// --- Periodic math helpers (seamless tiling on [0, 1)^2) ---
function hash2(ix, iy, seed) {
  let h = (seed | 0) ^ Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function periodicNoise(u, v, period, seed) {
  const x = u * period;
  const y = v * period;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const x0 = ((ix % period) + period) % period;
  const y0 = ((iy % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
}

function periodicFbm(u, v, basePeriod, octaves, seed) {
  let sum = 0, amp = 1, norm = 0, p = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += amp * periodicNoise(u, v, p, seed + o * 101);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

/** Periodic Worley cellular distance (returns [f1, f2, cellHash]). */
function periodicWorley(u, v, cells, seed) {
  const x = u * cells;
  const y = v * cells;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let f1 = 9, f2 = 9, ch = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = (((ix + dx) % cells) + cells) % cells;
      const cy = (((iy + dy) % cells) + cells) % cells;
      const px = ix + dx + 0.15 + 0.7 * hash2(cx, cy, seed);
      const py = iy + dy + 0.15 + 0.7 * hash2(cx, cy, seed + 71);
      const d = Math.hypot(x - px, y - py);
      if (d < f1) { f2 = f1; f1 = d; ch = hash2(cx, cy, seed + 193); }
      else if (d < f2) { f2 = d; }
    }
  }
  return [f1, f2, ch];
}

/** Converts a periodic Float32Array heightfield into a tangent-space normal RGBA Buffer. */
function heightToNormalRgba(height, strength) {
  const out = Buffer.alloc(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    const ym = (y - 1 + SIZE) % SIZE;
    const yp = (y + 1) % SIZE;
    for (let x = 0; x < SIZE; x++) {
      const xm = (x - 1 + SIZE) % SIZE;
      const xp = (x + 1) % SIZE;
      // 3x3 Sobel filter for smooth, noise-free gradients
      const tl = height[ym * SIZE + xm], tc = height[ym * SIZE + x], tr = height[ym * SIZE + xp];
      const ml = height[y * SIZE + xm],                              mr = height[y * SIZE + xp];
      const bl = height[yp * SIZE + xm], bc = height[yp * SIZE + x], br = height[yp * SIZE + xp];
      const dx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const dy = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
      let nx = -dx * strength;
      let ny = dy * strength; // +Y is up in OpenGL/Three.js normal maps (v flips)
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      nx /= len; ny /= len; nz /= len;
      const idx = (y * SIZE + x) * 4;
      out[idx] = Math.round(clamp01(nx * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round(clamp01(ny * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round(clamp01(nz * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  return out;
}

mkdirSync(OUT_DIR, { recursive: true });

const grassH = new Float32Array(SIZE * SIZE);
const dirtH = new Float32Array(SIZE * SIZE);
const rockH = new Float32Array(SIZE * SIZE);

const grassAlbedo = Buffer.alloc(SIZE * SIZE * 4);
const dirtAlbedo = Buffer.alloc(SIZE * SIZE * 4);
const rockAlbedo = Buffer.alloc(SIZE * SIZE * 4);
const roughPacked = Buffer.alloc(SIZE * SIZE * 4);

for (let y = 0; y < SIZE; y++) {
  const v = y / SIZE;
  for (let x = 0; x < SIZE; x++) {
    const u = x / SIZE;
    const i = y * SIZE + x;
    const idx = i * 4;

    // --- 1. GRASS (blades, thatch, soil micro-crevices; neutral tint so vertex biome color drives hue) ---
    const gMacro = periodicFbm(u, v, 4, 4, 11);
    const gBladesA = periodicNoise(u * 2.0 + gMacro * 0.08, v * 0.5, 32, 23);
    const gBladesB = periodicNoise(u * 0.6 + gMacro * 0.06, v * 2.2, 48, 37);
    const [gf1, , gch] = periodicWorley(u + gMacro * 0.04, v + gMacro * 0.04, 18, 53);
    const tuft = clamp01(1 - gf1 * 1.45);
    const blades = gBladesA * 0.55 + gBladesB * 0.45;
    const gh = clamp01(gMacro * 0.4 + blades * 0.42 + tuft * 0.28);
    grassH[i] = gh;

    const gAo = 0.72 + 0.28 * gh;
    const gLum = clamp01((0.76 + 0.24 * blades) * gAo + (gch - 0.5) * 0.06);
    grassAlbedo[idx] = Math.round(clamp01(gLum * (0.96 + 0.05 * tuft)) * 255);
    grassAlbedo[idx + 1] = Math.round(clamp01(gLum * (1.01 + 0.04 * blades)) * 255);
    grassAlbedo[idx + 2] = Math.round(clamp01(gLum * 0.92) * 255);
    grassAlbedo[idx + 3] = 255;

    // --- 2. DIRT (packed earth, pebbles, organic grit) ---
    const dMacro = periodicFbm(u, v, 4, 4, 107);
    const dFine = periodicFbm(u, v, 16, 3, 131);
    const [df1, df2, dch] = periodicWorley(u + dMacro * 0.03, v + dMacro * 0.03, 14, 157);
    const pebble = clamp01((0.28 - df1) * 4.5) * (dch > 0.45 ? 1 : 0);
    const crack = clamp01(1 - (df2 - df1) * 9.0) * 0.22;
    const dh = clamp01(dMacro * 0.45 + dFine * 0.35 + pebble * 0.32 - crack);
    dirtH[i] = dh;

    const dAo = 0.68 + 0.32 * dh;
    const dBase = (0.74 + 0.24 * dFine + 0.10 * pebble - crack * 0.35) * dAo;
    dirtAlbedo[idx] = Math.round(clamp01(dBase * 1.03) * 255);
    dirtAlbedo[idx + 1] = Math.round(clamp01(dBase * 0.97) * 255);
    dirtAlbedo[idx + 2] = Math.round(clamp01(dBase * 0.89) * 255);
    dirtAlbedo[idx + 3] = 255;

    // --- 3. ROCK (fractured cliff strata, mineral facets, crevices) ---
    const rWarp = periodicFbm(u, v, 3, 3, 211) * 0.12;
    const strata = Math.sin((v + rWarp) * Math.PI * 10) * 0.5 + 0.5;
    const rMacro = periodicFbm(u, v, 4, 4, 229);
    const rFine = periodicFbm(u, v, 24, 3, 251);
    const [rf1, rf2, rch] = periodicWorley(u + rWarp * 0.5, v + rWarp * 0.5, 8, 271);
    const fissure = clamp01(1 - (rf2 - rf1) * 11.0);
    const facet = clamp01(1 - rf1 * 1.1) * (0.6 + 0.4 * rch);
    const rh = clamp01(rMacro * 0.38 + strata * 0.24 + facet * 0.26 + rFine * 0.18 - fissure * 0.42);
    rockH[i] = rh;

    const rAo = 0.62 + 0.38 * rh;
    const rWarmth = (rch - 0.5) * 0.06 + (strata - 0.5) * 0.05;
    const rBase = clamp01((0.68 + 0.26 * rh + 0.10 * rFine - fissure * 0.28) * rAo);
    rockAlbedo[idx] = Math.round(clamp01(rBase + rWarmth) * 255);
    rockAlbedo[idx + 1] = Math.round(clamp01(rBase + rWarmth * 0.5) * 255);
    rockAlbedo[idx + 2] = Math.round(clamp01(rBase - rWarmth * 0.6) * 255);
    rockAlbedo[idx + 3] = 255;

    // --- 4. PACKED ROUGHNESS (R=grass, G=dirt, B=rock) ---
    const gRough = clamp01(0.95 - blades * 0.09 - tuft * 0.05);
    const dRough = clamp01(0.94 - pebble * 0.14 + crack * 0.05);
    const rRough = clamp01(0.88 - facet * 0.18 + fissure * 0.12 - rFine * 0.06);
    roughPacked[idx] = Math.round(gRough * 255);
    roughPacked[idx + 1] = Math.round(dRough * 255);
    roughPacked[idx + 2] = Math.round(rRough * 255);
    roughPacked[idx + 3] = 255;
  }
}

writePng(path.join(OUT_DIR, 'grass_albedo.png'), SIZE, SIZE, grassAlbedo);
writePng(path.join(OUT_DIR, 'grass_normal.png'), SIZE, SIZE, heightToNormalRgba(grassH, 1.4));
writePng(path.join(OUT_DIR, 'dirt_albedo.png'), SIZE, SIZE, dirtAlbedo);
writePng(path.join(OUT_DIR, 'dirt_normal.png'), SIZE, SIZE, heightToNormalRgba(dirtH, 1.8));
writePng(path.join(OUT_DIR, 'rock_albedo.png'), SIZE, SIZE, rockAlbedo);
writePng(path.join(OUT_DIR, 'rock_normal.png'), SIZE, SIZE, heightToNormalRgba(rockH, 2.4));
writePng(path.join(OUT_DIR, 'terrain_roughness.png'), SIZE, SIZE, roughPacked);

console.log(`Generated 7 PBR terrain textures (${SIZE}x${SIZE}) in ${OUT_DIR}`);
