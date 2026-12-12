#!/usr/bin/env node
// Prints what is in a .glb (nodes with meshes, skins, clips, images, buffer sizes) without decoding it.   node tools/creatures/glbinfo.mjs file.glb
import fs from 'node:fs';
const b = fs.readFileSync(process.argv[2]);
const len = b.readUInt32LE(12), j = JSON.parse(b.slice(20, 20 + len).toString());
console.log('file', b.length, 'bytes; nodes', j.nodes.length, 'meshes', j.meshes?.length, 'skins', j.skins?.length, 'anims', j.animations?.length, 'images', j.images?.map((i) => i.mimeType));
const bytesOf = (acc) => j.bufferViews[j.accessors[acc].bufferView]?.byteLength ?? 0;
for (const n of j.nodes) if (n.mesh !== undefined) console.log('mesh node', n.name, 'skin', n.skin, j.meshes[n.mesh].primitives.map((p) => `${Object.keys(p.attributes).join(',')} v${j.accessors[p.attributes.POSITION].count} i${j.accessors[p.indices].count}`).join(' | '));
for (const a of j.animations ?? []) console.log('clip', a.name, 'channels', a.channels.length, 'keys', j.accessors[a.samplers[0].input].count, 'bytes', a.samplers.reduce((s, x) => s + bytesOf(x.input) + bytesOf(x.output), 0));
const mesh = j.meshes.flatMap((m) => m.primitives).reduce((s, p) => s + Object.values(p.attributes).reduce((t, a) => t + bytesOf(a), 0) + bytesOf(p.indices), 0);
console.log('mesh bytes', mesh);
const by = {};
for (const bv of j.bufferViews) { const k = bv.extensions?.EXT_meshopt_compression ? `meshopt ${bv.extensions.EXT_meshopt_compression.mode}/${bv.extensions.EXT_meshopt_compression.filter ?? '-'}` : 'raw'; by[k] = (by[k] ?? 0) + (bv.extensions?.EXT_meshopt_compression?.byteLength ?? bv.byteLength); }
console.log('bufferViews', by);
