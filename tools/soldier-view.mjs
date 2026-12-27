// Contact sheets of real soldiers (body, armour, movement) under studio light, for looking at models and gaits.
// Usage: node tools/soldier-view.mjs <shots.json | '[{...}]'> [--out sheet.png] [--w 360 --h 560 --cols 4] [--port 3531] [--stats] [--menu webgpu|webgl: another renderer draws first, as the game's menu does] [--webgpu: on real WebGPU (software adapter), which checks shaders and buffers more strictly than WebGL]
// Shots with `fp` are the first-person view: { fp: weapon, race, faction, tier, hands, fire, swing }. Shots without `worn` are weapons alone: { weapon, faction, tier, az, el, dist }. Else each shot: { race, sex, faction, worn: 'weave' | { chest: 'weave' }, weapon, v: [forward, left] m/s, t: seconds, az, el, at, dist, label }.
// More for these: plain (true or a colour: flat background, even light, no perspective; `view` = metres shown top to bottom), black (outline only), bare (no armour or hair), rest (as modelled), pose ({ bone: direction }), all used by the art references in art/.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..'), args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const port = Number(opt('port', 3531)), base = `http://localhost:${port}`, shots = JSON.parse(args[0].trim().startsWith('[') ? args[0] : fs.readFileSync(args[0], 'utf8'));
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 250)); }
const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch(args.includes('--webgpu') || opt('menu') === 'webgpu' ? { args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader'] } : {}), page = await browser.newPage({ viewport: { width: 900, height: 900 } });
page.on('pageerror', (e) => console.error('page error:', e.message)); let said = 0;
page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/WebGPU is not|GPU stall|vite|WebSocket/i.test(m.text()) && said++ < 400) console.error(m.type(), m.text().slice(0, 1500)); });
await page.route(`${base}/__sv.html*`, (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><body><script type="module">import('/@fs${path.join(here, 'soldier-view-page.js')}').catch((e) => { document.title = 'ERR ' + e.stack; });</script></body>` }));
await page.goto(`${base}/__sv.html?menu=${opt('menu', '')}${args.includes('--webgpu') ? '&webgpu' : ''}`);
await page.waitForFunction(() => window.READY || document.title.startsWith('ERR'), null, { timeout: 90000 });
if ((await page.title()).startsWith('ERR')) throw new Error(await page.title());
if (args.includes('--stats')) console.log(JSON.stringify(await page.evaluate((s) => window.STATS(s), shots[0])));
if (opt('probe')) console.log(JSON.stringify(await page.evaluate(([s, f]) => window.PROBE(s, f), [shots[0], fs.readFileSync(opt('probe'), 'utf8')])));
const url = await page.evaluate(([s, o]) => (s[0].fp ? window.FIRST : s[0].worn === undefined && s[0].weapon ? window.ARMS : window.SHEET)(s, o), [shots, { w: Number(opt('w', 360)), h: Number(opt('h', 560)), cols: Number(opt('cols', 4)) }]);
fs.writeFileSync(opt('out', 'soldiers.png'), Buffer.from(url.split(',')[1], 'base64'));
await browser.close(); server.kill();
