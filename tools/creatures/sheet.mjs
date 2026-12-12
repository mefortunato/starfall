#!/usr/bin/env node
// Q.7 helper: renders a contact sheet of glTF/glb models (one cell each, with name, size, clips) in headless Chromium.
//   NODE_PATH=<dir with playwright> node tools/creatures/sheet.mjs --out sheet.png [--cols 6] [--clip Walk] file.gltf ...
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); if (i < 0) return d; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const out = path.resolve(opt('out', 'sheet.png')), cols = Number(opt('cols', 6)), clip = opt('clip', ''), time = Number(opt('time', 0.3));
const files = argv.map((f) => path.resolve(f));
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const html = `<!doctype html><body style="margin:0;background:#445"><canvas id=o></canvas>
<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
const files = ${JSON.stringify(files)}, cols = ${cols}, clipName = ${JSON.stringify(clip)}, T = ${time};
const W = 280, H = 280;
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(W, H);
const sc = new THREE.Scene(); sc.background = new THREE.Color('#556070');
sc.add(new THREE.HemisphereLight('#ffffff', '#556', 1.6)); const d = new THREE.DirectionalLight('#fff', 2.2); d.position.set(3, 5, 4); sc.add(d);
const cam = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const rows = Math.ceil(files.length / cols), o = document.getElementById('o'); o.width = cols * W; o.height = rows * H; const c = o.getContext('2d'); c.font = '13px monospace';
for (let i = 0; i < files.length; i++) {
  const g = await loader.loadAsync('/file?p=' + encodeURIComponent(files[i]));
  const m = g.scene; sc.add(m);
  let clips = g.animations.map((a) => a.name + ':' + a.duration.toFixed(2)).join(' ');
  if (g.animations.length) { const mx = new THREE.AnimationMixer(m); const a = g.animations.find((a) => a.name.toLowerCase().includes(clipName.toLowerCase())) || g.animations[0]; mx.clipAction(a).play(); mx.update(T); }
  m.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(m), s = b.getSize(new THREE.Vector3()), ctr = b.getCenter(new THREE.Vector3());
  const R = Math.max(s.x, s.y, s.z) * 1.15; cam.position.set(ctr.x + R * 0.9, ctr.y + R * 0.45, ctr.z + R * 1.3); cam.lookAt(ctr);
  r.render(sc, cam); c.drawImage(r.domElement, (i % cols) * W, Math.floor(i / cols) * H);
  c.fillStyle = '#fff'; c.fillText(files[i].split('/').slice(-3).join('/').replace('.gltf','').replace('.glb',''), (i % cols) * W + 4, Math.floor(i / cols) * H + 14);
  c.fillText(s.x.toFixed(1) + 'x' + s.y.toFixed(1) + 'x' + s.z.toFixed(1) + ' ' + g.animations.length + ' clips', (i % cols) * W + 4, Math.floor(i / cols) * H + H - 6);
  window.__clips = (window.__clips || []); window.__clips.push(files[i].split('/').pop() + ' ' + clips);
  sc.remove(m);
}
window.__done = true;
</script></body>`;
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/') { res.setHeader('content-type', 'text/html'); return res.end(html); }
  let p = u.pathname === '/file' ? u.searchParams.get('p') : path.join(root, u.pathname);
  // glTF files may reference sibling .bin / .png: resolve relative requests against the last served directory
  if (!fs.existsSync(p) && globalThis.__dir) p = path.join(globalThis.__dir, decodeURIComponent(u.pathname));
  if (!fs.existsSync(p)) { res.statusCode = 404; return res.end(); }
  if (u.pathname === '/file') globalThis.__dir = path.dirname(p);
  const ext = path.extname(p);
  res.setHeader('content-type', ext === '.js' ? 'text/javascript' : ext === '.png' ? 'image/png' : 'application/octet-stream');
  res.end(fs.readFileSync(p));
});
await new Promise((r) => srv.listen(0, r));
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error(e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error(m.text()); });
await page.goto(`http://localhost:${srv.address().port}/`);
await page.waitForFunction(() => window.__done, null, { timeout: 90000 });
console.log((await page.evaluate(() => window.__clips)).join('\n'));
fs.writeFileSync(out, Buffer.from((await page.evaluate(() => document.getElementById('o').toDataURL('image/png'))).split(',')[1], 'base64'));
await browser.close(); srv.close();
