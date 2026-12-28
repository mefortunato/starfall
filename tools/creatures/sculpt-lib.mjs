// Shared steps for models that start as an image-to-3D mesh (art/*/): read the raw mesh, thin it, smooth its normals, and paint the
// colour and glow maps. Used by build-hive.mjs and build-tyrant.mjs. Needs ImageMagick (convert).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization, KHRONOS_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

await MeshoptEncoder.ready;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression, EXTTextureWebP, KHRMeshQuantization])
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

/** { pos, uv, idx, image, lo, hi } of a raw file with one mesh and one texture. */
export async function readRaw(file) {
  const src = (await io.read(path.resolve(file))).getRoot(), prim = src.listMeshes()[0].listPrimitives()[0];
  const pos = new Float32Array(prim.getAttribute('POSITION').getArray()), uv = new Float32Array(prim.getAttribute('TEXCOORD_0').getArray());
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], pos[i]); hi[k] = Math.max(hi[k], pos[i]); }
  return { pos, uv, idx: new Uint32Array(prim.getIndices().getArray()), image: src.listTextures()[0].getImage(), lo, hi };
}

/** One key per place, so the vertices on both sides of a UV seam can be treated as one. */
export const placeKey = (p, v) => `${Math.round(p[v * 3] * 1e4)},${Math.round(p[v * 3 + 1] * 1e4)},${Math.round(p[v * 3 + 2] * 1e4)}`;

/** Area-weighted normals shared by every vertex at the same place, so UV seams do not show as creases. */
export function smoothNormals(p, ix) {
  const sum = new Map();
  for (let t = 0; t < ix.length; t += 3) {
    const [a, b, c] = [ix[t] * 3, ix[t + 1] * 3, ix[t + 2] * 3];
    const u = [0, 1, 2].map((k) => p[b + k] - p[a + k]), v = [0, 1, 2].map((k) => p[c + k] - p[a + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (let j = 0; j < 3; j++) { const k = placeKey(p, ix[t + j]), q = sum.get(k) ?? [0, 0, 0]; for (let i = 0; i < 3; i++) q[i] += n[i]; sum.set(k, q); }
  }
  const out = new Float32Array(p.length);
  for (let v = 0; v < p.length / 3; v++) { const n = sum.get(placeKey(p, v)) ?? [0, 1, 0], l = Math.hypot(...n) || 1; out.set(n.map((x) => x / l), v * 3); }
  return out;
}

/** The mesh thinned to at most `triangles`: { pos, uv, idx, normal }. */
export function thin({ pos, uv, idx }, triangles) {
  const [ix] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, uv, 2, [0.4, 0.4], null, triangles * 3, 1);
  const map = new Map(), out = new Uint32Array(ix.length);
  ix.forEach((v, i) => { if (!map.has(v)) map.set(v, map.size); out[i] = map.get(v); });
  const pick = (a, n) => { const o = new Float32Array(map.size * n); for (const [v, w] of map) for (let k = 0; k < n; k++) o[w * n + k] = a[v * n + k]; return o; };
  const p = pick(pos, 3);
  return { pos: p, uv: pick(uv, 2), idx: out, normal: smoothNormals(p, out) };
}

const toLinear = (v) => (v / 255) ** 2.2, toByte = (v) => Math.round(255 * v ** (1 / 2.2));   // the maps are sRGB: scale the light, not the byte

/**
 * The colour map, and the glow map: the lit texels at full strength and `fill` of the painted colour elsewhere.
 * o: { texture (px), quality, fill, lime (which texels are lime), eyes (optional: which are eyes, and their colour) }
 */
export function paint(image, o) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sculpt-')), f = (n) => path.join(tmp, n), size = o.texture, { lime, eyes } = o;
  fs.writeFileSync(f('src.webp'), image);
  execFileSync('convert', [f('src.webp'), '-alpha', 'off', '-resize', `${size}x${size}!`, '-depth', '8', `rgb:${f('albedo.rgb')}`]);
  const px = fs.readFileSync(f('albedo.rgb')), colour = Buffer.from(px);
  let lit = 0;
  for (let i = 0; i < px.length; i += 3) {
    const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
    if (lime && g > lime.min && b < g * lime.blueMax && r > g * lime.redMin && r < g * lime.redMax) { lit++; colour[i] = px[i] = Math.round(r * lime.redGain); }
    else if (eyes && r > eyes.min && g < r * eyes.greenMax && b < r * eyes.blueMax) { lit++; for (let k = 0; k < 3; k++) colour[i + k] = px[i + k] = eyes.to[k]; }
    else if (o.shines?.(r, g, b)) lit++;
    else for (let k = 0; k < 3; k++) px[i + k] = toByte(toLinear(px[i + k]) * o.fill);
  }
  const save = (name, buf, ...more) => {
    fs.writeFileSync(f(`${name}.rgb`), buf);
    execFileSync('convert', ['-size', `${size}x${size}`, '-depth', '8', `rgb:${f(`${name}.rgb`)}`, ...more, '-quality', String(o.quality), f(`${name}.webp`)]);
    return fs.readFileSync(f(`${name}.webp`));
  };
  const out = { colour: save('colour', colour), glow: save('glow', px, '-blur', '0x0.8'), lit: lit / size / size };
  fs.rmSync(tmp, { recursive: true, force: true });
  return out;
}

/** An empty document with the painted material: { doc, scene, mat, acc(type, array) }. */
export function newModel(name, maps) {
  const doc = new Document();
  doc.createExtension(EXTTextureWebP).setRequired(true);
  const buffer = doc.createBuffer(), tex = (n, image) => doc.createTexture(n).setImage(image).setMimeType('image/webp');
  const mat = doc.createMaterial(name).setBaseColorTexture(tex('albedo', maps.colour)).setEmissiveTexture(tex('glow', maps.glow)).setEmissiveFactor([1, 1, 1])
    .setMetallicFactor(0).setRoughnessFactor(0.6);
  return { doc, scene: doc.createScene(name), mat, acc: (type, a) => doc.createAccessor().setType(type).setArray(a).setBuffer(buffer) };
}

/** Compresses and writes the document; returns its size in KB. */
export async function writeModel(doc, file) {
  const out = path.resolve(file);
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'high' }));
  await io.write(out, doc);
  return Math.round(fs.statSync(out).size / 1024);
}
