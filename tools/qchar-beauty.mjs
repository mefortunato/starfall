// Q.1 spike: beauty renders and a numbers dump of the Quaternius soldier next to today's Terran.
// Usage: node tools/qchar-beauty.mjs [--out artifacts/stepQ1] [--port 3524]
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const port = Number(opt('port', 3524));
const out = path.resolve(root, opt('out', 'artifacts/stepQ1'));
fs.mkdirSync(out, { recursive: true });
const base = `http://localhost:${port}`;
const req = createRequire(import.meta.url);
let pw; try { pw = req('playwright'); } catch { pw = req(path.join(execSync('npm root -g').toString().trim(), 'playwright')); }

const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 500)); }
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.error('page error:', e.message));
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.error(`console ${m.type()}:`, m.text()); });
await page.route(`${base}/__qb.html`, (route) => route.fulfill({
  contentType: 'text/html',
  body: `<!doctype html><body style="margin:0;background:#000"><script type="module">
    await import('/@fs${path.join(here, 'qchar-beauty-page.js')}'); window.QBready = true;</script></body>`,
}));
await page.goto(`${base}/__qb.html`);
await page.waitForFunction(() => window.QBready, null, { timeout: 180000 });

const save = (name, url) => fs.writeFileSync(path.join(out, name), Buffer.from(url.split(',')[1], 'base64'));
const stats = await page.evaluate(() => window.QB.stats());
fs.writeFileSync(path.join(out, 'rig.json'), JSON.stringify(stats, null, 1));
console.log('triangles', stats.tris, 'height', stats.height.toFixed(3), 'bones', stats.bones.length);

const views = { front: 0, '3q': 0.75, side: 1.57, back: 3.14 };
for (const faction of ['aurex', 'unbound']) {
  for (const [name, az] of Object.entries(views)) {
    const url = await page.evaluate(async ([faction, az, name]) => {
      const c = await window.QB.build('q', faction); window.QB.run(c, 0.6, 0);
      const u = window.QB.frame([{ c, x: 0 }], { az, label: `Terran on the Universal Base Character, ${faction}, ${name}` }); c.dispose(); return u;
    }, [faction, az, name]);
    save(`beauty-${faction}-${name}.png`, url);
  }
  // old and new, side by side
  const url = await page.evaluate(async ([faction]) => {
    const o = await window.QB.build('old', faction), n = await window.QB.build('q', faction);
    window.QB.run(o, 0.6, 0); window.QB.run(n, 0.6, 0);
    const u = window.QB.frame([{ c: o, x: -0.9 }, { c: n, x: 0.9 }], { az: 0.5, dist: 8.5, label: `old (left) vs new (right), ${faction}` }); o.dispose(); n.dispose(); return u;
  }, [faction]);
  save(`compare-${faction}.png`, url);
}
await browser.close();
server.kill();
