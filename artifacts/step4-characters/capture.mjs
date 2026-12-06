// Step 2c evidence capture (same shots as artifacts/baseline/capture.mjs): drives the real client in headless
// Chromium (solo), saves active-play screenshots + canvas-pixel metrics next to this file, and records the renderer
// counts of ONE frame (calls, triangles incl. shadow and post passes) for every preset in --presets.
//   node artifacts/step2c/capture.mjs [--port 3411] [--quality medium] [--presets low,medium,high] [--shots base,commander] [--viewports desktop,mobile]
// Note: the baseline capture counted two frames per shot (renderer.info with autoReset off and two rAFs), so its
// numbers are about 2x too high; this script reads the per-frame counters of RenderBudget (window.starfall.renderStats()).
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const port = Number(opt('port', 3411)), quality = opt('quality', 'medium'), tag = opt('tag', 'after');
const presets = opt('presets', 'low,medium,high').split(',').filter(Boolean);
const onlyShots = opt('shots', '') ? opt('shots', '').split(',') : null;
const onlyVps = opt('viewports', 'desktop,mobile').split(',');
const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, '../..');
const base = `http://localhost:${port}`;
const { chromium } = createRequire(import.meta.url)('playwright');
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 60; i++) { try { if ((await fetch(base)).ok) break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 500)); }

// Same algorithm as threejs-qa-release inspect-threejs-canvas.mjs computePixelMetrics, run in a page.
const metricsFn = (dataUrl) => new Promise((res) => {
  const im = new Image(); im.onload = () => {
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
    const x = c.getContext('2d'); x.drawImage(im, 0, 0); const d = x.getImageData(0, 0, im.width, im.height).data;
    const sx = Math.max(1, Math.floor(im.width / 160)), sy = Math.max(1, Math.floor(im.height / 90));
    const cols = Math.floor(im.width / sx), rows = Math.floor(im.height / sy);
    const lum = new Float64Array(cols * rows), buckets = new Map(); let n = 0;
    for (let gy = 0; gy < rows; gy++) for (let gx = 0; gx < cols; gx++) {
      const o = ((gy * sy) * im.width + gx * sx) * 4, r = d[o], g = d[o + 1], b = d[o + 2];
      lum[gy * cols + gx] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const k = `${r >> 4},${g >> 4},${b >> 4}`; buckets.set(k, (buckets.get(k) ?? 0) + 1); n++;
    }
    const s = Array.from(lum).sort((a, b) => a - b), mean = s.reduce((a, b) => a + b, 0) / s.length;
    const p5 = s[Math.floor(s.length * 0.05)], p95 = s[Math.floor(s.length * 0.95)];
    let ent = 0, dom = 0; for (const c2 of buckets.values()) { const p = c2 / n; ent -= p * Math.log2(p); dom = Math.max(dom, c2); }
    let edges = 0, chk = 0;
    for (let gy = 0; gy < rows - 1; gy++) for (let gx = 0; gx < cols - 1; gx++) {
      const i = gy * cols + gx; if (Math.max(Math.abs(lum[i] - lum[i + 1]), Math.abs(lum[i] - lum[i + cols])) > 12) edges++; chk++;
    }
    const r2 = (v, k) => Number(v.toFixed(k));
    res({ colorBuckets: buckets.size, colorEntropyBits: r2(ent, 2), edgeDensity: r2(edges / chk, 3), lumMean: r2(mean, 1), lumP5: r2(p5, 1), lumP95: r2(p95, 1), contrast: r2(p95 - p5, 1), dominantColorShare: r2(dom / n, 3) });
  }; im.src = dataUrl;
});

const report = [];
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const analyser = await browser.newPage();
const VIEWPORTS = { desktop: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 }, mobile: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true } };
const ff = (page, s) => page.evaluate((s) => { const m = window.starfall.game.net.match; for (let i = 0; i < s * 20 && !m.over; i++) m.tick(0.05); }, s);

// Teleport: the server rejects jumps in a client's 's' messages, so move the match player and the client soldier together.
async function tp(page, where) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await page.evaluate((where) => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      let tx, tz, look;
      if (where === 'nest') {
        const n = m.map.nests.find((q) => q.kind === 'flank') ?? m.map.nests[0];
        const yaw = Math.atan2(n.x - me.pos.x, n.z - me.pos.z) || 0;
        tx = n.x - Math.sin(yaw) * 22; tz = n.z - Math.cos(yaw) * 22; look = yaw; var kind = n.kind;
      } else if (where === 'pond') {
        const pd = g.world.ponds.list[0];
        const yaw = 2.4;
        tx = pd.x - Math.sin(yaw) * 38; tz = pd.z - Math.cos(yaw) * 38; look = yaw; var kind = 'pond';
      } else if (where === 'meadow') {
        const s = m.teams[me.team].stronghold; const k = 215 / Math.hypot(s.x, s.z); tx = s.x - s.x * k; tz = s.z - s.z * k; look = Math.atan2(-s.z, s.x) + 0.7; kind = 'meadow';
      } else if (where === 'outpost' || where === 'well') {
        const o = where === 'outpost' ? m.map.outposts[0] : (g.wells.find((q) => q.v.group.visible && Math.hypot(q.w.x, q.w.z) > 150) || g.wells[0]).w;
        const yaw = 0.6;
        tx = o.x - Math.sin(yaw) * 20; tz = o.z - Math.cos(yaw) * 20; look = yaw; var kind = where;
        if (where === 'well') { tx = o.x - Math.sin(yaw) * 9; tz = o.z - Math.cos(yaw) * 9; }
      } else {
        const s = m.teams[me.team].stronghold; const k = 28 / Math.hypot(s.x, s.z); tx = s.x - s.x * k; tz = s.z - s.z * k; look = Math.atan2(s.x - tx, s.z - tz); kind = 'base';
      }
      const ty = m.terrain.heightAt(tx, tz) + 0.3;
      g.net.send({ t: 'attack', on: false }); g.targeting.clear();
      me.maxHp = me.hp = 5000; me.pos.x = tx; me.pos.y = ty; me.pos.z = tz; g.soldier.pos.set(tx, ty, tz); g.soldier.yaw = look + Math.PI;
      return { kind, tx, tz };
    }, where);
    await page.waitForTimeout(700);
    const d = await page.evaluate(([x, z]) => { const s = window.starfall.game.soldier.pos; return Math.hypot(s.x - x, s.z - z); }, [r.tx, r.tz]);
    if (d < 5) return r;
  }
  throw new Error(`teleport to ${where} failed`);
}

async function stats(page) {
  await page.waitForFunction(() => { const w = window.starfall.game.world; return w.pending.length === 0; }, null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(1500);
  return page.evaluate(() => { const s = window.starfall.renderStats(); return { calls: s.calls, triangles: s.triangles, geometries: s.geometries, textures: s.textures }; });
}

async function shot(page, vp, name, note) {
  if (onlyShots && !onlyShots.includes(name)) return;
  await page.waitForTimeout(900);
  const file = `${tag}-${vp}-${name}.png`;
  const buf = await page.screenshot({ path: path.join(here, file) });
  const m = await analyser.evaluate(metricsFn, `data:image/png;base64,${buf.toString('base64')}`);
  const r = await stats(page);
  const perPreset = {};
  for (const p of (['squad-fight', 'vey-nest', 'commander'].includes(name) ? presets : [])) {
    if (p === quality) { perPreset[p] = r; continue; }
    await page.evaluate((p) => window.starfall.setQuality(p), p);
    perPreset[p] = await stats(page);
  }
  await page.evaluate((p) => window.starfall.setQuality(p), quality);
  await page.waitForTimeout(1500);
  report.push({ file, note, metrics: m, renderer: r, presets: perPreset });
  console.log(file, JSON.stringify(m), JSON.stringify(perPreset));
}

for (const [vp, ctx] of Object.entries(VIEWPORTS).filter(([k]) => onlyVps.includes(k))) {
  const mk = async (prefs) => {
    const context = await browser.newContext(ctx); const page = await context.newPage();
    page.on('pageerror', (e) => console.log('pageerror', e.message));
    await page.goto(base);
    await page.evaluate(([p, q]) => { for (const [k, v] of Object.entries(p)) localStorage.setItem(`starfall.${k}`, JSON.stringify(v)); localStorage.setItem('starfall.quality', q); }, [{ nolock: true, size: 3, team: 0, ...prefs }, quality]);
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    return page;
  };
  let page = await mk({ role: 'soldier' });
  await page.keyboard.press('Space'); await ff(page, 90);
  await page.waitForTimeout(600);
  // Park one soldier of each faction side by side at `d` metres in front of the camera, standing still.
  const line = (d) => page.evaluate((d) => {
    const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
    const yaw = g.soldier.yaw - Math.PI, fx = Math.sin(yaw), fz = Math.cos(yaw);
    const pick = (team, skip) => [...m.players.values()].find((q) => q.team === team && q.role === 'soldier' && q.id !== me.id && !skip.includes(q));
    const a = pick(0, []), u = pick(1, []);
    me.maxHp = me.hp = 9000; g.net.send({ t: 'attack', on: false }); g.targeting.clear();
    [[a, -1.4], [u, 1.4]].forEach(([p, side]) => {
      if (!p.alive) m.spawn(p);
      p.bot = null; p.hp = p.maxHp = 9000; p.spawnedAt = -99;
      p.pos.x = me.pos.x + fx * d - fz * side; p.pos.z = me.pos.z + fz * d + fx * side;
      p.pos.y = m.terrain.heightAt(p.pos.x, p.pos.z) + 0.1;
      p.vel && (p.vel.x = p.vel.y = p.vel.z = 0);
    });
    for (let i = 0; i < 10; i++) m.tick(0.05);
  }, d);
  for (let i = 0; i < 3 && !(await page.evaluate(() => window.starfall.game.soldier.alive)); i++) { await page.keyboard.press('Space'); await ff(page, 3); await page.waitForTimeout(500); }
  await tp(page, 'meadow'); await ff(page, 2);
  await line(10); await page.waitForTimeout(700);
  await shot(page, vp, 'soldiers-10m', 'Aurex (left) and Unbound (right) soldiers 10 m ahead');
  await line(5); await page.waitForTimeout(700);
  await shot(page, vp, 'soldiers-5m', 'Aurex (left) and Unbound (right) soldiers 5 m ahead (close-up of the armour)');
  await line(40); await page.waitForTimeout(700);
  await shot(page, vp, 'soldiers-40m', 'Aurex (left) and Unbound (right) soldiers 40 m ahead');
  // Hit flash and death dissolve on the Unbound soldier (client-side events): flash level right after an hp drop, then the dissolve.
  await line(7);
  if (await page.evaluate(() => !![...window.starfall.game.bodies.values()][0]?.character.look)) {
    const fx = await page.evaluate(async () => {
      const g = window.starfall.game, bs = [...g.bodies.values()].filter((b) => b.team === 1 && b.alive);
      const b = bs[0], look = b.character.look, out = { hasLook: !!look, faction: b.character.faction };
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const bm = g.scene.getObjectByName('actor-blobs'); out.blobs = bm ? { count: bm.count, visible: bm.visible, opacity: bm.material.opacity } : null;
    out.flashBefore = look.u.uFlash.value;
      b.hp -= 120; await wait(40); out.flashAfter40ms = look.u.uFlash.value;
      await wait(500); out.flashAfter540ms = look.u.uFlash.value;
      const id = [...g.bodies.entries()].find(([, v]) => v === b)[0]; window.__dead = b; const m = g.net.match; m.kill(m.players.get(id), null, null, true);
      return out;
    });
    console.log('flash', JSON.stringify(fx));
    for (const [name, ms] of [['death-a', 150], ['death-b', 350], ['death-c', 350]]) {
      await page.waitForTimeout(ms);
      const d = await page.evaluate(() => ({ dying: +window.__dead.dying.toFixed(2), fade: +window.__dead.character.look.fade.toFixed(2) }));
      console.log(name, JSON.stringify(d));
      await page.screenshot({ path: path.join(here, `${tag}-${vp}-${name}.png`), ...(vp === 'desktop' ? { clip: { x: 440, y: 160, width: 400, height: 300 } } : {}) });
    }
    await page.evaluate(() => { const g = window.starfall.game, m = g.net.match; for (const p of m.players.values()) if (!p.alive && p.team === 1 && p.role === 'soldier') m.spawn(p); });
  }
  await page.evaluate(() => {
    const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
    const foe = [...m.players.values()].find((q) => q.team !== me.team && q.role === 'soldier');
    const ally = [...m.players.values()].filter((q) => q.team === me.team && q.role === 'soldier' && q.id !== me.id);
    if (!foe.alive) m.spawn(foe); foe.bot = null;
    foe.pos.x = me.pos.x + 7; foe.pos.z = me.pos.z + 2; foe.pos.y = m.terrain.heightAt(foe.pos.x, foe.pos.z) + 0.2;
    foe.hp = foe.maxHp = 9000; foe.spawnedAt = -99;
    ally.slice(0, 2).forEach((a, i) => { if (!a.alive) m.spawn(a); a.pos.x = me.pos.x - 2 + i * 4; a.pos.z = me.pos.z + 5; a.pos.y = m.terrain.heightAt(a.pos.x, a.pos.z) + 0.2; a.hp = a.maxHp = 9000; a.spawnedAt = -99; });
    g.net.send({ t: 'target', id: `p${foe.id}` }); g.net.send({ t: 'attack', on: true });
    for (let i = 0; i < 14; i++) m.tick(0.05);
  });
  await page.waitForTimeout(150);
  await shot(page, vp, 'squad-fight', 'soldier auto-attacking a targeted enemy 7 m away with two allies');
  await ff(page, 120);
  if (!(await page.evaluate(() => window.starfall.game.soldier.alive))) { await page.keyboard.press('Space'); await ff(page, 3); await page.waitForTimeout(500); }
  const nest = await tp(page, 'nest');
  await ff(page, 6);
  await shot(page, vp, 'vey-nest', `soldier 22 m from the ${nest.kind} nest`);
  await page.context().close();
  page = await mk({ role: 'commander', team: 1 });
  await page.keyboard.press('Digit2');
  const v = page.viewportSize();
  for (const [x, y] of [[0.55, 0.65], [0.45, 0.6], [0.6, 0.5], [0.5, 0.7]]) { await page.mouse.move(v.width * x, v.height * y); await page.waitForTimeout(200); await page.mouse.click(v.width * x, v.height * y); await page.waitForTimeout(300); }
  await ff(page, 150);
  await shot(page, vp, 'commander', 'commander top-down view after building and 150 s of match');
  await page.context().close();
}
writeFileSync(path.join(here, `metrics-${tag}.json`), JSON.stringify({ quality, report }, null, 2));
await browser.close(); server.kill(); process.exit(0);
