// Renders the foliage clumps of build-forest.mjs to tiles with headless Chromium (software GL is fine).
//   node forest-bake.mjs <workDir>
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { PLANTS, ATLAS_SETS } from './forest-recipe.mjs';

const work = path.resolve(process.argv[2]), here = import.meta.dirname, root = path.resolve(here, '../..');
const { chromium } = createRequire(import.meta.url)('playwright');
const reps = ATLAS_SETS.map((s) => Object.keys(PLANTS).find((p) => PLANTS[p].atlas === s));
const html = fs.readFileSync(path.join(here, 'forest-bake.html'), 'utf8').replace('<body>', '<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js"}}</script><body>');
let finish; const done = new Promise((r) => { finish = r; });
const server = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x');
  if (u.pathname === '/') return r.setHeader('content-type', 'text/html').end(html);
  if (u.pathname === '/__plants') return r.end(JSON.stringify(reps));
  if (u.pathname.startsWith('/__geo/')) return fs.createReadStream(path.join(work, `${path.basename(u.pathname)}.json`)).pipe(r);
  if (u.pathname === '/__src') return fs.createReadStream(u.searchParams.get('f')).pipe(r);
  if (u.pathname.startsWith('/__save/')) { const n = path.basename(u.pathname), b = []; q.on('data', (d) => b.push(d)).on('end', () => { if (n === 'done') finish(); else fs.writeFileSync(path.join(work, n), Buffer.concat(b)); r.end('ok'); }); return; }
  if (u.pathname.startsWith('/node_modules/three/')) return r.setHeader('content-type', 'text/javascript') && fs.createReadStream(path.join(root, path.normalize(u.pathname))).pipe(r);
  r.statusCode = 404; r.end();
}).listen(0, '127.0.0.1', async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage();
  p.on('pageerror', (e) => { console.error(e.message); process.exit(1); }); p.on('console', (m) => { if (m.type() === 'error') console.error(m.text()); });
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await done; await b.close(); server.close(); console.log('baked', reps.join(' '));
});
