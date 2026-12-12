// Step V.2e-a evidence capture: a showcase of every structure type of both factions, placed in a row beside the
// player's own base (solo, headless Chromium), shot from 40 m and from 18 m, plus renderer counts per preset.
//   node artifacts/step2e-structures/capture.mjs --root <repo dir to serve> --tag before|after [--port 4421]
//        [--quality medium] [--presets low,medium,high] [--shots far,near,row]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(opt('root', path.resolve(here, '../..')));
const tag = opt('tag', 'after'), port = Number(opt('port', 4421)), quality = opt('quality', 'medium');
const presets = opt('presets', 'low,medium,high').split(',').filter(Boolean);
const shots = opt('shots', 'far,near,row,strong,strong-aurex').split(',');
const base = `http://localhost:${port}`;
const { chromium } = createRequire(import.meta.url)('playwright');
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 80; i++) { try { if ((await fetch(base)).ok) break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 500)); }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const page = await context.newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('console.error', m.text()); });
await page.goto(base);
await page.evaluate((q) => { localStorage.setItem('starfall.quality', q); for (const [k, v] of Object.entries({ nolock: true, size: 3, team: 0, role: 'soldier' })) localStorage.setItem(`starfall.${k}`, JSON.stringify(v)); }, quality);
await page.goto(`${base}/?solo`);
await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
await page.waitForTimeout(3000);
await page.keyboard.press('Space');
await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 40 && !m.over; i++) m.tick(0.05); });

// Build the showcase: Aurex row (team 0) and Unbound row (team 1) side by side, facing +Z, on the flattest strip near our base.
const info = await page.evaluate(() => {
  const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
  const s = m.teams[me.team].stronghold;
  // Pick an origin 55 m from the stronghold toward the map centre where a 70 x 30 m patch is flattest.
  const dir = Math.atan2(-s.x, -s.z);
  let best = null;
  for (let a = -0.9; a <= 0.9; a += 0.15) for (const d of [55, 70, 85]) {
    const cx = s.x + Math.sin(dir + a) * d, cz = s.z + Math.cos(dir + a) * d;
    let lo = 1e9, hi = -1e9;
    for (let x = -40; x <= 40; x += 8) for (let z = -16; z <= 20; z += 8) { const h = m.terrain.heightAt(cx + x, cz + z); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    if (!best || hi - lo < best.range) best = { cx, cz, range: hi - lo };
  }
  const types = ['extractor', 'armory', 'nanolab', 'siege', 'beacon', 'sentry', 'cannon', 'wall', 'pylon'];
  const xs = [-38, -26, -13, 2, 14, 21, 28, 37, 44];
  const pos = {};
  for (const team of [0, 1]) {
    const z0 = team === 0 ? best.cz : best.cz - 50;
    const x0 = best.cx - 20;
    types.forEach((t, i) => { const st = m.addStructure(team, t, x0 + xs[i] * 0.9 + (team ? 3 : 0), z0, 0, 1); pos[`${team}-${t}`] = [st.x, st.z]; });
    // A stronghold for each team off to the side.
  }
  m.addStructure(0, 'stronghold', best.cx - 70, best.cz - 11, 0, 1);
  m.addStructure(1, 'stronghold', best.cx + 80, best.cz - 11, 0, 1);
  for (let i = 0; i < 6; i++) m.tick(0.05);
  return { best, pos, strong: [[best.cx - 70, best.cz - 11], [best.cx + 80, best.cz - 11]] };
});
console.log('showcase', JSON.stringify(info.best));

async function place(x, z, dist, yawLook, up = 0) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await page.evaluate(([x, z, dist, yawLook]) => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      const tx = x, tz = z + dist; // stand on the +Z side, look toward -Z (the structures face +Z)
      const ty = m.terrain.heightAt(tx, tz) + 0.3;
      g.net.send({ t: 'attack', on: false }); g.targeting.clear();
      me.maxHp = me.hp = 5000; me.pos.x = tx; me.pos.y = ty; me.pos.z = tz; g.soldier.pos.set(tx, ty, tz); g.soldier.yaw = yawLook;
      return { tx, tz };
    }, [x, z, dist, yawLook]);
    await page.waitForTimeout(700);
    const d = await page.evaluate(([x, z]) => { const s = window.starfall.game.soldier.pos; return Math.hypot(s.x - x, s.z - z); }, [r.tx, r.tz]);
    if (d < 5) return;
  }
  throw new Error('teleport failed');
}

async function stats() {
  await page.waitForFunction(() => window.starfall.game.world.pending.length === 0, null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1500);
  return page.evaluate(() => { const s = window.starfall.renderStats(); return { calls: s.calls, triangles: s.triangles, geometries: s.geometries, textures: s.textures, programs: s.programs }; });
}

const report = [];
async function shot(name, note) {
  if (!shots.includes(name)) return;
  await page.waitForTimeout(900);
  const file = `${tag}-${name}.png`;
  await page.screenshot({ path: path.join(here, file) });
  const perPreset = {};
  for (const p of presets) {
    await page.evaluate((p) => window.starfall.setQuality(p), p);
    perPreset[p] = await stats();
  }
  await page.evaluate((p) => window.starfall.setQuality(p), quality);
  await page.waitForTimeout(1200);
  report.push({ file, note, presets: perPreset });
  console.log(file, JSON.stringify(perPreset));
}

const { best } = info;
// Third-person camera looks along yaw; (the capture of step 2c used look + PI where look = bearing to the target).
const LOOK_NEG_Z = 0;
await place(best.cx - 20 + 0.9 * 0, best.cz - 11, 46, LOOK_NEG_Z);
await shot('far', 'both rows from about 46 m (Aurex row nearer: team 0 at the back edge of the first row, Unbound 22 m behind)');
await place(best.cx - 20 - 22, best.cz, 22, LOOK_NEG_Z);
await shot('near', 'Aurex structures from 22 m');
await place(best.cx - 20 - 22, best.cz - 50, 22, LOOK_NEG_Z);
await shot('row', 'Unbound structures from 22 m');
await place(info.strong[1][0] + 0, info.strong[1][1], 44, LOOK_NEG_Z);
await shot('strong', 'Unbound stronghold from 44 m');
await place(info.strong[0][0] + 0, info.strong[0][1], 44, LOOK_NEG_Z);
await shot('strong-aurex', 'Aurex stronghold from 44 m');
writeFileSync(path.join(here, `${tag}-metrics.json`), JSON.stringify({ quality, info, report }, null, 2));
await browser.close(); server.kill(); process.exit(0);
