// Q.2: before/after sheets (old soldier above, Quaternius soldier below) and the foot-slide table of the Quaternius soldier.
// Usage: node tools/q2-sheet.mjs [--out artifacts/stepQ2] [--port 3526] [--scenarios idle,run,...] [--factions aurex,unbound] [--race terran] [--slide]
// Starts the game server, loads tools/q2-sheet-page.js through Vite and drives the real Character / QCharacter in headless Chromium.
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const port = Number(opt('port', 3526));
const out = path.resolve(root, opt('out', 'artifacts/stepQ2'));
const factions = opt('factions', 'aurex,unbound').split(',');
const race = opt('race', 'terran');
fs.mkdirSync(out, { recursive: true });
const base = `http://localhost:${port}`;
const req = createRequire(import.meta.url);
let pw; try { pw = req('playwright'); } catch { pw = req(path.join(execSync('npm root -g').toString().trim(), 'playwright')); }

const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 500)); }
const browser = await pw.chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
page.on('pageerror', (e) => console.error('page error:', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text()); });
await page.route(`${base}/__q2.html`, (route) => route.fulfill({
  contentType: 'text/html',
  body: `<!doctype html><body style="margin:0;background:#000"><script type="module">
    await import('/@fs${path.join(here, 'q2-sheet-page.js')}'); window.Q2ready = true;</script></body>`,
}));
await page.goto(`${base}/__q2.html`);
await page.waitForFunction(() => window.Q2ready, null, { timeout: 180000 });

const save = (name, url) => fs.writeFileSync(path.join(out, name), Buffer.from(url.split(',')[1], 'base64'));
if (opt('eval', null)) {   // a one-off in-page expression (debugging): --eval "await window.Q2.slide('terran', 8.5)"
  const r = await page.evaluate(`(async () => (${opt('eval')}))()`);
  if (typeof r === 'string' && r.startsWith('data:image')) save(opt('save', 'eval.png'), r); else console.log(JSON.stringify(r, null, 1));
} else if (args.includes('--q4')) {   // Q.4: race sheets in artifacts/stepQ4 (--races, --variation, --poses, --arms, --head, --tris, or all)
  const all = !['--races', '--variation', '--poses', '--arms', '--head', '--tris'].some((a) => args.includes(a));
  const want = (a) => all || args.includes(a);
  if (want('--races')) for (const f of factions) { save(`races-${f}.png`, await page.evaluate((f) => window.Q2.races(f), f)); console.log('races', f); }
  if (want('--variation')) for (const r of ['terran', 'graven', 'lumen', 'kestrel']) { save(`variation-${r}.png`, await page.evaluate(([r, f]) => window.Q2.variation(r, f), [r, factions[0]])); console.log('variation', r); }
  if (want('--poses')) for (const f of factions) for (const s of (opt('scenarios', 'run,sprint,melee,death,hammer,hit').split(','))) { save(`poses-${s}-${f}.png`, await page.evaluate(([s, f]) => window.Q2.poses(s, f), [s, f])); console.log('poses', s, f); }
  if (want('--arms')) { save('arms.png', await page.evaluate(() => window.Q2.arms())); console.log('arms'); }
  if (want('--head')) { const r = await page.evaluate(() => window.Q2.headCheck()); console.table(r); fs.writeFileSync(path.join(out, 'head-check.json'), JSON.stringify(r, null, 1)); }
  if (want('--tris')) { const r = await page.evaluate(() => window.Q2.tris()); fs.writeFileSync(path.join(out, 'tris.json'), JSON.stringify(r, null, 1)); const tot = Object.entries(r).map(([k, v]) => `${k} ${Math.round(v.total)} ${v.look}`); console.log(tot.join('\n')); }
} else if (args.includes('--g4')) {   // G.4: family and tier sheets in artifacts/stepG4
  for (const f of factions) {
    save(`families-${f}.png`, await page.evaluate((f) => window.Q2.gearFamilies(f), f));
    console.log('families', f);
    save(`tiers-${f}.png`, await page.evaluate((f) => window.Q2.gearTiers(f), f));
    console.log('tiers', f);
  }
} else if (args.includes('--slide')) {
  const rows = [];
  for (const sp of [2, 8.5, 13]) rows.push(await page.evaluate(([r, s]) => window.Q2.slide(r, s), [race, sp]));
  console.table(rows);
  fs.writeFileSync(path.join(out, `foot-slide-${race}.json`), JSON.stringify(rows, null, 1));
} else {
  const all = await page.evaluate(() => window.Q2.SCENARIOS);
  const want = opt('scenarios', null)?.split(',') || all;
  for (const f of factions) for (const s of want) {
    const url = await page.evaluate(([s, f, r]) => window.Q2.sheet(s, f, r), [s, f, race]);
    save(`sheet-${s}-${f}${race === 'terran' ? '' : `-${race}`}.png`, url);
    console.log('sheet', s, f);
  }
}
await browser.close();
server.kill();
