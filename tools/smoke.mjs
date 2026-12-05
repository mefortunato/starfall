// Browser smoke test: starts the dev server, then drives the real client in headless Chromium
// through the main paths: solo as a soldier, solo as a commander placing a building, the end
// screen, and the online path through the server. Fails on any page error or console error
// and saves screenshots for a person (or agent) to look at.
//
//   node tools/smoke.mjs [--out smoke-out] [--port 3199]
//
// Needs Playwright with Chromium (`npm i -D playwright && npx playwright install chromium`
// if it isn't available). Cloud sessions have it preinstalled.

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const out = path.resolve(opt('out', 'smoke-out'));
const port = Number(opt('port', 3199));
const base = `http://localhost:${port}`;
mkdirSync(out, { recursive: true });

let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch {
  console.error('Playwright is not installed: npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });
const stop = () => { try { server.kill(); } catch { /* already gone */ } };
process.on('exit', stop);

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(base)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`server did not start:\n${serverLog}`);
}

const failures = [];
async function scenario(browser, name, fn) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  try {
    await fn(page);
  } catch (e) {
    errors.push(`scenario threw: ${e.message}`);
  }
  await page.screenshot({ path: path.join(out, `${name}.png`) }).catch(() => {});
  await page.close();
  console.log(`${errors.length ? 'FAIL' : 'ok  '} ${name}${errors.length ? `\n  ${errors.slice(0, 8).join('\n  ')}` : ''}`);
  if (errors.length) failures.push(name);
}

const setPrefs = (page, prefs) => page.evaluate((p) => {
  for (const [k, v] of Object.entries(p)) localStorage.setItem(`starfall.${k}`, JSON.stringify(v));
}, prefs);
const fastForward = (page, seconds) => page.evaluate((s) => {
  const m = window.starfall.game.net.match;
  for (let i = 0; i < s * 20 && !m.over; i++) m.tick(0.05);
}, seconds);

try {
  await waitForServer();
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

  await scenario(browser, 'solo-soldier', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3 });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(4000);
    await page.screenshot({ path: path.join(out, 'deploy-sheet.png') }); // people choose when to deploy
    await page.keyboard.press('Space');
    await fastForward(page, 60);
    // Fire a few shots: tracers and muzzle flashes must appear (a throw here fails the scenario).
    const added = await page.evaluate(() => {
      const g = window.starfall.game, before = g.scene.children.length;
      for (let i = 0; i < 3; i++) { g.soldier.arsenal.nextFire = 0; g.soldier.tryFire(); }
      return g.scene.children.length - before;
    });
    if (!(added > 0)) throw new Error('firing drew no effects');
    await page.waitForTimeout(1500);
  });

  await scenario(browser, 'solo-commander', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'commander', team: 1, size: 3 });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    const before = await page.evaluate(() => window.starfall.game.structures.size);
    await page.keyboard.press('Digit2');
    for (const [x, y] of [[700, 470], [560, 450], [760, 380], [620, 520]]) {
      await page.mouse.move(x, y);
      await page.waitForTimeout(300);
      await page.mouse.click(x, y);
      await page.waitForTimeout(600);
      if (await page.evaluate((n) => window.starfall.game.structures.size > n, before)) break;
    }
    await fastForward(page, 120);
    await page.waitForTimeout(1500);
  });

  await scenario(browser, 'end-screen', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 0, size: 2 });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(2000);
    await page.evaluate(() => {
      const m = window.starfall.game.net.match;
      m.damageStructure(m.teams[1].stronghold, 1e9, null);
    });
    await page.waitForSelector('#endscreen:not([hidden])', { timeout: 5000 });
  });

  await scenario(browser, 'online', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto' });
    await page.goto(`${base}/?online`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    await page.keyboard.press('Space');
    await page.waitForTimeout(5000);
  });

  await browser.close();
} catch (e) {
  console.error(e.message);
  failures.push('setup');
}
stop();
console.log(failures.length ? `\n${failures.length} scenario(s) failed. Screenshots in ${out}` : `\nAll scenarios passed. Screenshots in ${out}`);
process.exit(failures.length ? 1 : 0);
