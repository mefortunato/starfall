// Generates tileable 512x512 PBR structure textures (normal & roughness maps for Aurex
// composite/metal hulls and Unbound scrap/rust/concrete) into client/public/textures/.
// Run: node tools/textures/generate-structure-textures.mjs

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
    raw[y * stride] = 0;
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
  writeFileSync(filePath, png);
}

// --- Periodic math helpers (seamless tiling on [0, 1)^2) ---
function hash2(ix, iy, seed) {
  let h = (seed | 0) ^ Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function periodicValueNoise(u, v, period, seed) {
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

function fbm(u, v, basePeriod, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += amp * periodicValueNoise(u, v, period, seed + o * 1013);
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

function heightToNormalRgba(heights, width, height, strength) {
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const ym = (y - 1 + height) % height;
    const yp = (y + 1) % height;
    for (let x = 0; x < width; x++) {
      const xm = (x - 1 + width) % width;
      const xp = (x + 1) % width;
      const dx = (heights[y * width + xp] - heights[y * width + xm]) * strength;
      const dy = (heights[yp * width + x] - heights[ym * width + x]) * strength;
      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;
      const idx = (y * width + x) * 4;
      rgba[idx] = clamp(Math.round((nx * 0.5 + 0.5) * 255), 0, 255);
      rgba[idx + 1] = clamp(Math.round((ny * 0.5 + 0.5) * 255), 0, 255);
      rgba[idx + 2] = clamp(Math.round((nz * 0.5 + 0.5) * 255), 0, 255);
      rgba[idx + 3] = 255;
    }
  }
  return rgba;
}

function buildAurexTextures() {
  const h = new Float32Array(SIZE * SIZE);
  const rough = Buffer.alloc(SIZE * SIZE * 4);

  for (let y = 0; y < SIZE; y++) {
    const v = y / SIZE;
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const idx = y * SIZE + x;

      // Brushed anisotropic micro-grain + subtle architectural composite grid + fastener dimples.
      const brush = periodicValueNoise(u * 1, v * 8, 16, 1101) * 0.45
        + periodicValueNoise(u * 2, v * 16, 32, 1102) * 0.35;
      const micro = fbm(u, v, 8, 3, 1203);

      // Subtle bevelled sub-panel grid (2x2 tiles per texture repeat).
      const gx = (u * 2) % 1;
      const gy = (v * 2) % 1;
      const dx = Math.min(gx, 1 - gx);
      const dy = Math.min(gy, 1 - gy);
      const edge = Math.min(dx, dy);
      const groove = edge < 0.025 ? -0.35 * (1 - edge / 0.025) : 0;

      // Corner rivet / fastener dimples near panel intersections.
      const rx = Math.abs(gx - 0.06) < 0.015 || Math.abs(gx - 0.94) < 0.015;
      const ry = Math.abs(gy - 0.06) < 0.015 || Math.abs(gy - 0.94) < 0.015;
      const rivet = (rx && ry) ? 0.18 : 0;

      h[idx] = brush * 0.25 + micro * 0.2 + groove + rivet;

      // Roughness multiplier around 0.5..0.85 (encoded in R, G=micro-AO/grain, B=0, A=255).
      const rVal = clamp(0.62 + (micro - 0.5) * 0.22 + (brush - 0.4) * 0.14 - rivet * 0.2 + (groove < 0 ? 0.25 : 0), 0.25, 0.98);
      const gVal = clamp(0.88 + (micro - 0.5) * 0.12 + groove * 0.4, 0.4, 1.0);
      const o = idx * 4;
      rough[o] = Math.round(rVal * 255);
      rough[o + 1] = Math.round(gVal * 255);
      rough[o + 2] = 0;
      rough[o + 3] = 255;
    }
  }

  const normal = heightToNormalRgba(h, SIZE, SIZE, 3.2);
  writePng(path.join(OUT_DIR, 'struct_aurex_normal.png'), SIZE, SIZE, normal);
  writePng(path.join(OUT_DIR, 'struct_aurex_rough.png'), SIZE, SIZE, rough);
}

function buildUnboundTextures() {
  const h = new Float32Array(SIZE * SIZE);
  const rough = Buffer.alloc(SIZE * SIZE * 4);

  for (let y = 0; y < SIZE; y++) {
    const v = y / SIZE;
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const idx = y * SIZE + x;

      // Corrugated ribs + hammered scrap dents + rust pitting + weld seams.
      const rib = Math.sin(u * Math.PI * 16) * 0.18;
      const dent = fbm(u, v, 4, 4, 2101);
      const pit = periodicValueNoise(u, v, 32, 2202);
      const pitDip = pit > 0.72 ? -(pit - 0.72) * 1.4 : 0;

      // Weld bead / scrap seam at v = 0.5 and u = 0.5.
      const seamV = Math.abs(v - 0.5) < 0.015 ? 0.24 * (1 - Math.abs(v - 0.5) / 0.015) : 0;
      const seamU = Math.abs(u - 0.5) < 0.015 ? 0.2 * (1 - Math.abs(u - 0.5) / 0.015) : 0;

      h[idx] = rib * 0.45 + dent * 0.55 + pitDip + seamV + seamU;

      // Roughness: pitted rust is very rough (~0.95), bare hammered steel is smoother (~0.45).
      const rustMask = clamp((dent - 0.42) * 1.8 + (pit > 0.68 ? 0.35 : 0), 0, 1);
      const rVal = clamp(lerp(0.46, 0.96, rustMask), 0.3, 1.0);
      const gVal = clamp(0.84 + (dent - 0.5) * 0.22 + pitDip * 0.35, 0.35, 1.0);
      const o = idx * 4;
      rough[o] = Math.round(rVal * 255);
      rough[o + 1] = Math.round(gVal * 255);
      rough[o + 2] = Math.round(rustMask * 255);
      rough[o + 3] = 255;
    }
  }

  const normal = heightToNormalRgba(h, SIZE, SIZE, 4.4);
  writePng(path.join(OUT_DIR, 'struct_unbound_normal.png'), SIZE, SIZE, normal);
  writePng(path.join(OUT_DIR, 'struct_unbound_rough.png'), SIZE, SIZE, rough);
}

mkdirSync(OUT_DIR, { recursive: true });
buildAurexTextures();
buildUnboundTextures();
console.log('Generated structure PBR textures in', OUT_DIR);
