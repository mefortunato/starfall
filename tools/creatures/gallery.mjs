#!/usr/bin/env node
// Q.7: renders every creature kind as a strip (idle, walking at its real speed, mid attack, strike, death) with the creature
// rigs of client/src/creatures.js, next to the procedural model ("before") at rest, in headless Chromium. Also records
// triangles and draw calls per kind.   NODE_PATH=<dir with playwright> node tools/creatures/gallery.mjs [--out artifacts/stepQ7] [--only skitter,tyrant]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv[i + 1]; };
const outDir = path.resolve(opt('out', 'artifacts/stepQ7')), only = opt('only', '');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
fs.mkdirSync(outDir, { recursive: true });
const html = `<!doctype html><body style="margin:0;background:#334"><canvas id=o></canvas>
<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/","three/examples/jsm/":"/node_modules/three/examples/jsm/","simplex-noise":"/node_modules/simplex-noise/dist/esm/simplex-noise.js"}}</script>
<script type="module">
import * as THREE from 'three';
import { startCreatureKit } from '/client/src/creatures.js';
import { CREATURE_MODELS } from '/client/src/creature-models-data.js';
import { buildAlien, VIEW } from '/client/src/aliens-view.js';
import { ALIENS } from '/shared/game/aliens-data.js';
import { PETS } from '/shared/game/pets-data.js';
const only = ${JSON.stringify(only)}.split(',').filter(Boolean);
const kinds = Object.keys(CREATURE_MODELS).filter((k) => !only.length || only.includes(k));
const W = 230, H = 260, cols = 6;
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(W, H);
const sc = new THREE.Scene(); sc.background = new THREE.Color('#5b6a5a');
sc.add(new THREE.HemisphereLight('#ffffff', '#667', 1.4)); const d = new THREE.DirectionalLight('#fff', 2.4); d.position.set(3, 6, -4); sc.add(d);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#46603f' })); sc.add(ground);
const grid = new THREE.GridHelper(40, 40, '#2c3d2a', '#2c3d2a'); grid.position.y = 0.01; sc.add(grid);
const cam = new THREE.PerspectiveCamera(32, W / H, 0.05, 200);
const out = document.getElementById('o'); const cells = ['proc', 'idle', 'walk', 'attack', 'strike', 'death'];
out.width = cols * W; out.height = kinds.length * H; const c = out.getContext('2d'); c.font = '13px monospace'; c.fillStyle = '#334'; c.fillRect(0, 0, out.width, out.height);
const protos = {};
const shootProc = (kind, row) => { const def = ALIENS[kind]; if (!def) return; const p = buildAlien(kind, false); shoot(p.root, row, 0, def.height * 1.2, 'procedural', def.radius); };
const stats = {};
const tris = (o) => { let t = 0, n = 0; o.traverse((m) => { if (m.isMesh) { n++; t += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; } }); return [Math.round(t), n]; };
const shoot = (obj, row, col, h, label, rad = 0) => {
  sc.add(obj);
  const R = Math.max(h * 2.4, rad * 5, 2.4);
  cam.position.set(-R * 0.55, h * 0.55 + 0.4, -R); cam.lookAt(0, h * 0.45, 0);
  r.render(sc, cam); c.drawImage(r.domElement, col * W, row * H);
  c.fillStyle = '#fff'; c.fillText(label, col * W + 4, row * H + 14);
  sc.remove(obj);
};
for (let row = 0; row < kinds.length; row++) shootProc(kinds[row], row);
const kit = await startCreatureKit('/client/public/models/creatures.glb');
if (!kit) throw new Error('kit failed to load');
for (let row = 0; row < kinds.length; row++) {
  const kind = kinds[row], spec = CREATURE_MODELS[kind];
  const def = ALIENS[kind] || PETS[kind], hit = def.height;
  c.fillStyle = '#fff'; c.fillText(kind + ' hitbox h ' + hit + ' r ' + def.radius, 4, row * H + H - 6);
  const rig = kit.create(kind); const [t, n] = tris(rig.root); stats[kind] = { triangles: t, meshes: n, model: spec.model, height: rig.height, scale: +rig.scale.toFixed(3) };
  const h = Math.max(rig.height, hit);
  const step = (dt, n = 1) => { for (let i = 0; i < n; i++) rig.update(dt / n, 'full'); };
  rig.setLocomotion(0); step(0.3); shoot(rig.root, row, 1, h, 'idle', def.radius);
  const sp = (def.speed ?? 5) * 0.9;
  for (let i = 0; i < 12; i++) { rig.setLocomotion(sp); step(0.05); } shoot(rig.root, row, 2, h, 'walk ' + sp.toFixed(1) + ' m/s', def.radius);
  const atkDur = VIEW.attackTime[kind] ?? 0.3;
  rig.attack('melee', atkDur); step(atkDur * 0.2, 4); shoot(rig.root, row, 3, h, 'attack 20%', def.radius);
  step(atkDur * 0.35, 6); shoot(rig.root, row, 4, h, 'attack 55%', def.radius);
  step(atkDur * 2, 8); rig.setLocomotion(0); step(0.2);
  const hasDeath = rig.die(0.7 * 0.75); step(0.7 * 0.75 * 1.05, 10); shoot(rig.root, row, 5, h, hasDeath ? 'death end' : '(no death clip)', def.radius);
  stats[kind].clipDurations = rig.durs;
}
window.__stats = stats; window.__done = true;
</script></body>`;
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/') { res.setHeader('content-type', 'text/html'); return res.end(html); }
  const p = path.join(root, u.pathname);
  if (u.pathname.endsWith('.css')) { res.setHeader('content-type', 'text/javascript'); return res.end('export default "";'); }   // the client imports its css from js (vite): not needed here
  if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', p.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
  res.end(fs.readFileSync(p));
});
await new Promise((r) => srv.listen(0, r));
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('pageerror', e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.error(m.text()); });
await page.goto(`http://localhost:${srv.address().port}/`);
await page.waitForFunction(() => window.__done, null, { timeout: 100000 });
console.log(JSON.stringify(await page.evaluate(() => window.__stats), null, 1));
fs.writeFileSync(path.join(outDir, only ? `gallery-${only.replace(/,/g, '-')}.png` : 'gallery.png'), Buffer.from((await page.evaluate(() => document.getElementById('o').toDataURL('image/png'))).split(',')[1], 'base64'));
await browser.close(); srv.close();
