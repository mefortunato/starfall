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
async function scenario(browser, name, fn, pageOpts = { viewport: { width: 1280, height: 720 } }) {
  const page = await browser.newPage(pageOpts);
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

  await scenario(browser, 'profession-picker', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(base);
    await page.waitForSelector('#prof-picker .prof-card', { timeout: 30000 });
    const n = await page.locator('#prof-picker .prof-card').count();
    if (n < 7) throw new Error(`profession picker shows ${n} cards, expected 7`);
    await page.screenshot({ path: path.join(out, 'profession-picker.png') });
    await page.click('#prof-picker .prof-card[data-prof="deadeye"]');
    await page.click('#role-pick .opt:nth-child(2)');
    if (await page.locator('#prof-picker').isVisible()) throw new Error('the picker should hide for the commander seat');
    await page.click('#role-pick .opt:nth-child(1)');
    await page.click('#play-solo');
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    const r = await page.evaluate(() => { const g = window.starfall.game; return { prof: g.roster.get(g.myId)?.prof, badge: document.querySelector('.prof-badge')?.innerText }; });
    if (r.prof !== 'deadeye') throw new Error(`chosen profession did not reach the roster: ${JSON.stringify(r)}`);
    await page.waitForTimeout(1500);
    if (!/Deadeye/.test(await page.evaluate(() => document.querySelector('.prof-badge')?.innerText || ''))) throw new Error('the HUD shows no profession badge');
  });

  await scenario(browser, 'solo-soldier', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true }); // headless Chromium gives bogus mouse deltas under pointer lock
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(4000);
    await page.screenshot({ path: path.join(out, 'deploy-sheet.png') }); // people choose when to deploy
    await page.keyboard.press('Space');
    await fastForward(page, 60);
    // H.1: the three permanent combat buttons are on the HUD, show their state, flip by click and by key, and are not hotbar slots.
    const tog = await page.evaluate(async () => {
      const g = window.starfall.game, q = (id) => document.querySelector(`.ab-toggle[data-toggle="${id}"]`);
      const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await frame();
      const ids = [...document.querySelectorAll('.ab-toggle')].map((b) => b.dataset.toggle);
      const vis = ids.every((id) => { const r = q(id).getBoundingClientRect(); return r.width > 20 && r.height > 20; });
      const before = g.autoAttack.persist;
      q('persist').click();
      await frame();
      const afterClick = g.autoAttack.persist, cls = q('persist').classList.contains('on');
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ', bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyJ', bubbles: true }));
      await frame();
      const afterKey = g.autoAttack.persist;
      const slotted = Object.values(g.actionBar.layout).filter((id) => /basic\.(persist|autotarget)/.test(id || ''));
      return { ids, vis, before, afterClick, cls, afterKey, slotted };
    });
    if (tog.ids.join() !== 'attack,persist,auto' || !tog.vis) throw new Error(`combat buttons missing or hidden: ${JSON.stringify(tog)}`);
    if (tog.afterClick === tog.before || !tog.cls) throw new Error(`clicking Persist did not flip it: ${JSON.stringify(tog)}`);
    if (tog.afterKey !== tog.before) throw new Error(`the J key did not flip Persist back: ${JSON.stringify(tog)}`);
    if (tog.slotted.length) throw new Error(`a permanent button is on the bar: ${tog.slotted}`);
    await page.screenshot({ path: path.join(out, 'hud-combat-buttons.png') });
    // Fight: target the nearest enemy and switch auto-attack on; `hit` and `shot` events must arrive and draw effects.
    const res = await page.evaluate(async () => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      if (!me?.alive) throw new Error('the soldier did not deploy');
      const seen = { hit: 0, shot: 0, drawn: 0 };
      for (const k of ['onHit', 'onShot', 'drawAttack']) {
        const orig = g[k].bind(g), key = k === 'onHit' ? 'hit' : k === 'onShot' ? 'shot' : 'drawn';
        g[k] = (...a) => { seen[key]++; return orig(...a); };
      }
      // The client helpers must not throw (Tab, click, Esc), whatever they pick.
      g.targeting.cycle(1); g.targeting.cycle(-1); g.targeting.cycle(1, 'friendly'); g.targeting.pick(0, 0); g.targeting.clear();
      const foe = [...m.players.values()].find((q) => q.team !== me.team && q.role === 'soldier');
      if (!foe.alive) m.spawn(foe);
      foe.bot = null; // hold still
      // Keep the target in range with a clear line of sight, alive and tanky (bots/knockback can move it).
      // The ring search matters: a fixed offset can land behind a rock, outpost wall or ridge (no line of
      // sight, so the auto-attack never fires), which is what made this scenario flaky.
      const pin = () => {
        if (!foe.alive) m.spawn(foe);
        const eye = [me.pos.x, me.pos.y + 1.5, me.pos.z];
        let best = null;
        for (const r of [8, 6, 10, 5, 12]) for (let k = 0; k < 16 && !best; k++) {
          const a = (k / 16) * Math.PI * 2, x = me.pos.x + Math.cos(a) * r, z = me.pos.z + Math.sin(a) * r, y = m.terrain.heightAt(x, z) + 0.2;
          if (Math.abs(y - me.pos.y) < 2 && m.los(eye, [x, y + 1, z], me.id)) best = { x, y, z };
        }
        if (best) { foe.pos.x = best.x; foe.pos.y = best.y; foe.pos.z = best.z; }
        foe.hp = Math.max(foe.hp, 4000); foe.maxHp = 5000; foe.spawnedAt = -99;
        return !!best;
      };
      let sawLos = pin();
      let hurt = 0, lastHp = foe.hp;
      const before = g.scene.children.length;
      let peak = 0;
      g.net.send({ t: 'target', id: `p${foe.id}` });
      g.net.send({ t: 'attack', on: true });
      // Wait on real conditions (a hit event delivered and an effect drawn), not a fixed sleep. The solo
      // transport delivers between frames, so tick in small steps and yield; effects expire quickly, so
      // sample the scene-child peak rather than the final count.
      const t0 = performance.now();
      let ticks = 0;
      while ((!(seen.hit > 0 && seen.drawn > 0 && hurt + Math.max(0, lastHp - foe.hp) > 0)) && performance.now() - t0 < 15000) {
        hurt += Math.max(0, lastHp - foe.hp); sawLos = pin() || sawLos; lastHp = foe.hp;
        for (let i = 0; i < 5; i++) { m.tick(0.05); ticks++; }
        await new Promise((r) => setTimeout(r, 50));
        peak = Math.max(peak, g.scene.children.length - before);
      }
      hurt += Math.max(0, lastHp - foe.hp);
      g.targeting.update(0.1); g.targeting.updateFrame(g.targeting.describe(g.target), g.posOf(g.target));
      return { ...seen, ticks, ms: Math.round(performance.now() - t0), target: g.target, attacking: g.attackOn, line: document.querySelector('.tg-frame')?.innerText.replace(/\s+/g, ' '), added: peak, foeHurt: hurt, losSpot: sawLos, foeDist: Math.hypot(foe.pos.x - me.pos.x, foe.pos.z - me.pos.z) };
    });
    console.log('    combat:', JSON.stringify(res));
    if (!res.losSpot) throw new Error(`no spot with line of sight within range of the soldier at ${JSON.stringify(res)}`);
    if (!(res.hit > 0)) throw new Error(`no hit events reached the client within the timeout: ${JSON.stringify(res)}`);
    // `added` (peak scene-child growth) is diagnostic only: other objects entering and leaving the scene (aliens,
    // pets, pooled effects) can cancel it out; `drawn` counts the effects themselves.
    if (!(res.drawn > 0)) throw new Error(`attacks drew no effects (drawn/added): ${JSON.stringify(res)}`);
    if (!res.target || !res.attacking) throw new Error(`target/attack state did not reach the client: ${JSON.stringify(res)}`);
    if (!(res.foeHurt > 0)) throw new Error('the auto-attack did no damage');
    // Real input: wheel zoom, hold right mouse + D strafes without turning, A turns in place, Esc clears the target.
    const st = () => page.evaluate(() => { const g = window.starfall.game, s = g.soldier; return { x: s.pos.x, z: s.pos.z, yaw: s.yaw, first: s.rig.firstPerson, target: g.target }; });
    await page.mouse.move(640, 300);
    for (let i = 0; i < 25; i++) await page.mouse.wheel(0, -100);
    await page.waitForTimeout(700);
    if (!(await st()).first) throw new Error('wheel did not zoom to first person');
    await page.mouse.wheel(0, 100);
    await page.waitForTimeout(500);
    if ((await st()).first) throw new Error('wheel did not zoom back out');
    const a = await st();
    await page.mouse.move(640, 360);
    await page.mouse.down({ button: 'right' });
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(500);
    await page.keyboard.up('KeyD');
    await page.mouse.up({ button: 'right' });
    const b = await st();
    if (Math.hypot(b.x - a.x, b.z - a.z) < 1) throw new Error('right mouse + D did not strafe');
    if (Math.abs(Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw))) > 0.01) throw new Error('A/D turned the character while the right button was held');
    await page.keyboard.down('KeyA');
    await page.waitForTimeout(400);
    await page.keyboard.up('KeyA');
    if (Math.abs(Math.atan2(Math.sin((await st()).yaw - b.yaw), Math.cos((await st()).yaw - b.yaw))) < 0.3) throw new Error('A did not turn in place');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    if ((await st()).target) throw new Error('Esc did not clear the target');
    await page.waitForTimeout(1000);
  });

  // Melee and ranged (N.2a): an Arc Blade swing (arc effect, view model, third-person swing) and the settle readout of a ranged weapon.
  await scenario(browser, 'solo-melee', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match;
      m.teams[g.team].tech.add('armory'); // unlock the Arc Blade for the team
      g.hud.pick({ primary: 'arcblade' });
    });
    await page.keyboard.press('Space');
    await fastForward(page, 30);
    const res = await page.evaluate(async () => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      if (!me?.alive) throw new Error('the soldier did not deploy');
      if (me.arsenal.cur !== 'arcblade') throw new Error(`holding ${me.arsenal.cur}, expected the arcblade`);
      const seen = { swings: 0, swingFx: 0 };
      const dg = g.drawSwing.bind(g); g.drawSwing = (...a) => { seen.swings++; return dg(...a); };
      const fx = g.effects.swing.bind(g.effects); g.effects.swing = (...a) => { seen.swingFx++; return fx(...a); };
      const foe = [...m.players.values()].find((q) => q.team !== me.team && q.role === 'soldier');
      if (!foe.alive) m.spawn(foe);
      foe.bot = null; me.bot = null;
      const pin = (radii) => {
        if (!foe.alive) m.spawn(foe);
        const eye = [me.pos.x, me.pos.y + 1.5, me.pos.z];
        for (const r of radii) for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2, x = me.pos.x + Math.cos(a) * r, z = me.pos.z + Math.sin(a) * r, y = m.terrain.heightAt(x, z) + 0.2;
          if (Math.abs(y - me.pos.y) < 1 && m.los(eye, [x, y + 1, z], me.id)) { foe.pos.x = x; foe.pos.y = y; foe.pos.z = z; foe.vel.x = foe.vel.z = 0; foe.hp = foe.maxHp = 5000; foe.spawnedAt = -99; return true; }
        }
        return false;
      };
      if (!pin([2.2, 2.6, 2.0, 3])) throw new Error('no spot in melee reach');
      g.net.send({ t: 'target', id: `p${foe.id}` });
      g.net.send({ t: 'attack', on: true });
      const t0 = performance.now();
      while (!seen.swings && performance.now() - t0 < 10000) { pin([2.2, 2.6, 2.0, 3]); for (let i = 0; i < 4; i++) m.tick(0.05); await new Promise((r) => setTimeout(r, 50)); }
      return { ...seen, hits: m.combat.stats.meleeHits, swingsMade: m.combat.stats.meleeSwings, foeHurt: foe.maxHp - foe.hp };
    });
    console.log('    melee:', JSON.stringify(res));
    if (!(res.swings > 0 && res.swingFx > 0)) throw new Error(`no swing was drawn: ${JSON.stringify(res)}`);
    if (!(res.foeHurt > 0)) throw new Error('the blade did no damage');
    // Third person: freeze the effects a moment after a swing so the arc is on the screenshot.
    await page.evaluate(() => { const g = window.starfall.game; g.effects.update = () => {}; });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(out, 'melee-swing.png') });
    // First person: the view model mid-swing.
    await page.evaluate(() => {
      const g = window.starfall.game, vm = g.soldier.viewModel, upd = vm.update.bind(vm);
      vm.swingT = 0.55; vm.swingHeavy = false;
      vm.update = (dt, sp, vis) => { vm.swingT = 0.55; upd(0, sp, vis); };
    });
    await page.mouse.move(640, 300);
    for (let i = 0; i < 25; i++) await page.mouse.wheel(0, -100);
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(out, 'melee-viewmodel.png') });
    // The ranged settle readout: with the pistol in hand and the target in range, running shows "Settling… (moving)".
    const settle = await page.evaluate(async () => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      g.soldier.viewModel.update = Object.getPrototypeOf(g.soldier.viewModel).update; // un-freeze
      g.soldier.select('pistol');
      await new Promise((r) => setTimeout(r, 300));
      return { cur: me.arsenal.cur };
    });
    if (settle.cur !== 'pistol') throw new Error(`could not switch to the pistol: ${JSON.stringify(settle)}`);
    await page.keyboard.down('KeyW');
    const seen = await page.evaluate(async () => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      const foe = [...m.players.values()].find((q) => q.team !== me.team && q.role === 'soldier');
      const t0 = performance.now(), out = { settling: false, text: '', attacks: m.combat.stats.settleBlocks };
      while (performance.now() - t0 < 4000 && !out.settling) {
        // keep the target 8 m ahead of where I run, in the open
        const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw);
        foe.pos.x = me.pos.x + fx * 8; foe.pos.z = me.pos.z + fz * 8; foe.pos.y = m.terrain.heightAt(foe.pos.x, foe.pos.z) + 0.2; foe.hp = foe.maxHp = 5000; foe.spawnedAt = -99; foe.vel.x = foe.vel.z = 0;
        g.net.send({ t: 'target', id: `p${foe.id}` }); g.net.send({ t: 'attack', on: true });
        for (let i = 0; i < 2; i++) m.tick(0.05);
        await new Promise((r) => setTimeout(r, 60));
        g.targeting.update(0.1); g.targeting.updateFrame(g.targeting.describe(g.target), g.posOf(g.target));
        out.settling = g.settling; out.text = document.querySelector('.tg-state')?.innerText || '';
      }
      out.blocked = m.combat.stats.settleBlocks - out.attacks;
      return out;
    });
    await page.keyboard.up('KeyW');
    console.log('    settle:', JSON.stringify(seen));
    if (!seen.settling || !/Settling/.test(seen.text)) throw new Error(`the target frame did not show the settle state: ${JSON.stringify(seen)}`);
    await page.screenshot({ path: path.join(out, 'ranged-settling.png') });
  });

  await scenario(browser, 'sprint-key', async (page) => {
    // N.7: two gears. Shift sprints (hold by default, toggle option); sprinting is faster, drains the stamina bar and the
    // meter refills once it is released; the server (the in-page match) agrees with the client's meter.
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(4000);
    await page.keyboard.press('Space');
    await fastForward(page, 60);
    await page.waitForTimeout(1500);
    const state = () => page.evaluate(() => {
      const g = window.starfall.game, me = g.net.match.players.get(g.myId);
      return { sprint: g.controls.sprint, mode: g.controls.sprintMode, v: g.stamina.st.v, sprinting: g.stamina.sprinting, speed: g.soldier.speed,
        server: me.sta ? me.sta.st.v : null, bar: document.getElementById('stamina-fill')?.style.width, cls: document.getElementById('stamina-bar')?.className };
    });
    // Hold / toggle key behaviour.
    const tap = async () => { await page.keyboard.down('ShiftLeft'); await page.waitForTimeout(80); const held = await state(); await page.keyboard.up('ShiftLeft'); await page.waitForTimeout(80); return { held, after: await state() }; };
    let r = await tap();
    if (r.held.mode !== 'hold' || !r.held.sprint || r.after.sprint) throw new Error(`sprint key should be hold by default: ${JSON.stringify(r)}`);
    await page.evaluate(() => window.starfall.game.controls.setSprintMode('toggle'));
    r = await tap();
    if (!r.after.sprint) throw new Error(`toggle mode: first press should leave sprinting on: ${JSON.stringify(r)}`);
    r = await tap();
    if (r.after.sprint) throw new Error(`toggle mode: second press should switch sprinting off: ${JSON.stringify(r)}`);
    await page.evaluate(() => window.starfall.game.controls.setSprintMode('hold'));
    // Jog: W alone costs nothing.
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(1500);
    const jog = await state();
    // Sprint: W + Shift is faster and drains the bar.
    await page.keyboard.down('ShiftLeft');
    await page.waitForTimeout(1800);
    const sprint = await state();
    await page.screenshot({ path: path.join(out, 'sprint-bar.png') });
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyW');
    // Release: the meter refills after the delay.
    await page.waitForTimeout(3500);
    const rest = await state();
    console.log('    jog', JSON.stringify(jog), '\n    sprint', JSON.stringify(sprint), '\n    rest', JSON.stringify(rest));
    if (jog.v < 99 || jog.sprinting) throw new Error(`jogging should be free: ${JSON.stringify(jog)}`);
    if (!sprint.sprinting || sprint.speed < jog.speed * 1.25) throw new Error(`sprinting should be faster than the jog: ${JSON.stringify({ jog, sprint })}`);
    if (sprint.v > 85) throw new Error(`sprinting should drain the bar: ${JSON.stringify(sprint)}`);
    if (Math.abs(sprint.server - sprint.v) > 12) throw new Error(`client and server meters disagree: ${JSON.stringify(sprint)}`);
    if (rest.v < sprint.v + 15) throw new Error(`the meter should refill after the sprint: ${JSON.stringify({ sprint, rest })}`);
  });

  // U.1: the minimap shows you as a big own-colour arrow with a view cone, turns and zooms by key and button, remembers the
  // options, and clear of the combat buttons. Run on a desktop and a phone-sized touch viewport.
  const minimapCheck = async (page, tag) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.evaluate(() => localStorage.removeItem('starfall.minimap'));
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(4000);
    await page.keyboard.press('Space');
    await fastForward(page, 20);
    await page.waitForTimeout(400);
    const probe = () => page.evaluate(() => {
      const c = document.getElementById('minimap'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let own = 0, ring = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 250) continue;
        if (d[i] > 20 && d[i] < 90 && d[i + 1] > 215 && d[i + 2] > 230) own++;   // the cyan arrow fill
        if (d[i] > 245 && d[i + 1] > 245 && d[i + 2] > 245) ring++;            // its white halo
      }
      const R = (q) => { const e = document.querySelector(q); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
      return { own, ring, w: c.getBoundingClientRect().width, map: R('#minimap'), btns: [R('#mm-orient'), R('#mm-zoom')], toggles: [...document.querySelectorAll('.ab-toggle')].map((b) => { const r = b.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; }),
        prefs: JSON.parse(localStorage.getItem('starfall.minimap') || 'null'), label: [document.getElementById('mm-orient').textContent, document.getElementById('mm-zoom').textContent] };
    });
    const a = await probe();
    console.log('    ' + tag, JSON.stringify({ own: a.own, ring: a.ring, w: a.w, label: a.label }));
    if (a.own < 40 || a.ring < 20) throw new Error(tag + ': your marker is not drawn on the minimap: ' + JSON.stringify({ own: a.own, ring: a.ring }));
    const hit = (p, q) => p && q && p.l < q.r && q.l < p.r && p.t < q.b && q.t < p.b;
    // The map is a circle: compare with the circle, not its square (the combat buttons may sit in the square's empty corner).
    const cx = (a.map.l + a.map.r) / 2, cy = (a.map.t + a.map.b) / 2, rad = (a.map.r - a.map.l) / 2;
    for (const t of a.toggles) {
      const nx = Math.max(t.l, Math.min(cx, t.r)), ny = Math.max(t.t, Math.min(cy, t.b));
      if (Math.hypot(nx - cx, ny - cy) < rad) throw new Error(tag + ': a combat button overlaps the minimap: ' + JSON.stringify({ t, map: a.map }));
      for (const o of a.btns) if (hit(t, o)) throw new Error(tag + ': a combat button overlaps a minimap button: ' + JSON.stringify({ t, o }));
    }
    if (hit(a.btns[0], a.btns[1])) throw new Error(tag + ': the minimap buttons overlap');
    await page.screenshot({ path: path.join(out, 'minimap-' + tag + '-fixed.png') });
    // Keys: M turns the map with you, O zooms; both are remembered.
    await page.keyboard.press('KeyM');
    await page.keyboard.press('KeyO');
    await page.waitForTimeout(300);
    const b = await probe();
    if (b.prefs?.orient !== 'rotate' || b.prefs?.zoom !== 1) throw new Error(tag + ': M / O did not change and save the options: ' + JSON.stringify(b.prefs));
    if (b.own < 40) throw new Error(tag + ': the marker vanished on the turned, zoomed map');
    await page.screenshot({ path: path.join(out, 'minimap-' + tag + '-rotate-zoom.png') });
    // Buttons do the same; then a reload keeps the choice.
    await page.click('#mm-zoom');
    await page.click('#mm-orient');
    const c = await probe();
    if (c.prefs?.orient !== 'fixed' || c.prefs?.zoom !== 2) throw new Error(tag + ': the minimap buttons did not work: ' + JSON.stringify(c.prefs));
  };
  await scenario(browser, 'minimap', (page) => minimapCheck(page, 'desktop'));
  await scenario(browser, 'minimap-mobile', (page) => minimapCheck(page, 'mobile'), { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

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
