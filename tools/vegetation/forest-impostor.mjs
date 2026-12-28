// Far LOD of the forest kit: renders the packed trees from 8 x 4 directions and packs forest_far.webp (colour, coverage) and
// forest_far_n.webp (normal in the tree's own space).  node forest-impostor.mjs <workDir> <publicDir>
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { IMPOSTOR } from './forest-recipe.mjs';

const [work, pub] = process.argv.slice(2).map((p) => path.resolve(p)), here = import.meta.dirname, root = path.resolve(here, '../..');
const { chromium } = createRequire(import.meta.url)('playwright');
let finish; const done = new Promise((r) => { finish = r; }), names = [];
const server = http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'), send = (f, t) => { r.setHeader('content-type', t); fs.createReadStream(f).pipe(r); };
  if (u.pathname === '/') return send(path.join(here, 'forest-impostor.html'), 'text/html');
  if (u.pathname === '/__cfg') return r.end(JSON.stringify({ IMPOSTOR }));
  if (u.pathname === '/forest.bin') return send(path.join(pub, 'models/forest.bin'), 'application/octet-stream');
  if (u.pathname === '/textures/forest_leaf.webp') return send(path.join(pub, 'textures/forest_leaf.webp'), 'image/webp');
  if (u.pathname.startsWith('/node_modules/three/')) return send(path.join(root, path.normalize(u.pathname)), 'text/javascript');
  if (u.pathname.startsWith('/__save/')) { const n = path.basename(u.pathname), b = []; q.on('data', (d) => b.push(d)).on('end', () => { r.end('ok'); if (n === 'done') return finish(); fs.writeFileSync(path.join(work, n), Buffer.concat(b)); if (n.endsWith('_0.png')) names.push(n.slice(4, -6)); }); return; }
  r.statusCode = 404; r.end();
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage();
p.on('pageerror', (e) => { console.error(e.message); process.exit(1); });
await p.goto(`http://127.0.0.1:${server.address().port}/`); await done; await b.close(); server.close();
console.log(execFileSync('python3', [path.join(here, 'forest-far.py'), work, path.join(pub, 'textures'), JSON.stringify(IMPOSTOR), names.join(',')]).toString().trim());
