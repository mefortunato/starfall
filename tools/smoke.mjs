// Browser smoke test: starts the dev server, then drives the real client in headless Chromium
// through the main paths: solo as a soldier, solo as a commander placing a building, the end
// screen, and the online path through the server. Fails on any page error or console error
// and saves screenshots for a person (or agent) to look at.
//
//   node tools/smoke.mjs [--out smoke-out] [--port 3199] [--jobs N] [--only a,b] [--phone] [--artifacts] [--sharp] [--list] [--retry N [--retry-ok]]
//
// Desktop-first: the phone and touch scenarios (`*-phone`, `*-mobile`, `*-landscape`) run only with --phone or when named in --only.
//
// Scenarios run in --jobs parallel worker processes (default min(cpus, 3)), each with its own server ports (base port + 10 per
// worker), its own Chromium and its own state directory under <out>/.w<N>; results print in the order the scenarios are declared,
// then a summary with per-scenario times. `--jobs 1` is the old serial run. `--list` prints the scenario names.
// `--retry N` reruns failed scenarios alone (up to N times) and marks the ones that then pass FLAKY (still a failure unless --retry-ok).
// `--artifacts` also refreshes the tracked screenshots under artifacts/ (by default those go to <out>/ only, so a run leaves the working tree clean).
// The 3D picture is drawn at a third of the usual resolution (the HUD is not): machines without a GPU render it on the CPU. `--sharp` draws it in full,
// for screenshots to judge the look by.
// The scheduler and the report live in tools/smoke-run.mjs; this file holds the scenarios and runs them when started with --worker.
//
// Needs Playwright with Chromium (`npm i -D playwright && npx playwright install chromium`
// if it isn't available). Cloud sessions have it preinstalled.

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs, { mkdirSync, readFileSync, rmSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prepareView, openAndMeasure, describeProblems, measure, findProblems } from './hud-audit-lib.mjs';
import { formatResultLine } from './gate-lib.mjs';
import { Match } from '../shared/game/match.js';
import { saveRecording } from './record.mjs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const isWorker = args.includes('--worker');
if (!isWorker) {
  const { runSmoke } = await import('./smoke-run.mjs');
  process.exit(await runSmoke(args, import.meta.url));
}
const out = path.resolve(opt('out', 'smoke-out'));
const port = Number(opt('port', 3199));
const base = `http://localhost:${port}`;
const stateDir = path.resolve(opt('state-dir', out)); // per-worker scratch (feedback data, sqlite files): workers never share it
const artifactsDir = args.includes('--artifacts') ? path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'artifacts', 'stepU4') : path.join(out, 'stepU4');
mkdirSync(out, { recursive: true });
mkdirSync(stateDir, { recursive: true });
const feedbackDir = path.join(stateDir, 'feedback-data'); // reports sent by the feedback scenario land here, not in ./data
rmSync(feedbackDir, { recursive: true, force: true });

let chromium;
try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch {
  console.error('Playwright is not installed: npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port), FEEDBACK_DIR: feedbackDir, ONLINE_MAP: 'passes' }, stdio: ['ignore', 'pipe', 'pipe'] });
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });
const stop = () => { try { server.kill(); } catch { /* already gone */ } };
process.on('exit', stop);
process.on('SIGTERM', () => process.exit(143)); // the orchestrator stops a worker this way; the exit handler then stops its servers

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(base)).ok) return; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`server did not start:\n${serverLog}`);
}

const failures = [];
const SCENARIO_LIMIT_MS = 360000; // a hang guard: the longest take 4 minutes without a GPU
const PIXEL_RATIO = args.includes('--sharp') ? 1 : 0.33;   // 3D only: quality.js reads devicePixelRatio, the HUD is laid out by the browser
const WAIT_FRAMES = 4, WAIT_FRAMES_MS = 12000;   // a fixed wait also lets the page draw this many frames, for at most this long
const only = opt('only', '');   // --only <scenario[,scenario]> runs just those scenarios
async function scenario(browser, name, fn, pageOpts = { viewport: { width: 1280, height: 720 } }, expected = null) { // expected: regexp of console errors the scenario causes on purpose
  if (only && !only.split(',').includes(name)) return;
  const t0 = Date.now();
  const page = await browser.newPage(pageOpts);
  await page.addInitScript((ratio) => {
    if (ratio < 1) Object.defineProperty(window, 'devicePixelRatio', { get: () => ratio });
    window.__frames = 0; const raf = window.requestAnimationFrame.bind(window), tick = () => { window.__frames++; raf(tick); }; raf(tick);
  }, PIXEL_RATIO);
  // The scenarios wait fixed times for the HUD to follow. With slow frames that time holds no frame at all: wait for a few as well.
  const sleep = page.waitForTimeout.bind(page), frames = () => page.evaluate(() => window.__frames).catch(() => null);
  page.waitForTimeout = async (ms) => {
    const from = ms >= 200 ? await frames() : null;
    await sleep(ms);
    for (const end = Date.now() + WAIT_FRAMES_MS; from !== null && Date.now() < end;) { const n = await frames(); if (n === null || n < from || n >= from + WAIT_FRAMES) break; await sleep(50); }
  };
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !expected?.test(m.text())) errors.push(`console: ${m.text()}`); });
  // One scenario can neither hang the run nor take the later ones down: a hard per-scenario limit, and closing the page never throws.
  let timer;
  try {
    await Promise.race([fn(page), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`scenario exceeded ${SCENARIO_LIMIT_MS / 1000} s`)), SCENARIO_LIMIT_MS); })]);
  } catch (e) {
    errors.push(`scenario threw: ${e.message}`);
  }
  clearTimeout(timer);
  await page.screenshot({ path: path.join(out, `${name}.png`), timeout: 5000 }).catch(() => {});
  await Promise.race([page.close().catch(() => {}), new Promise((r) => setTimeout(r, 10000))]);
  const ms = Date.now() - t0;
  console.log(`${errors.length ? 'FAIL' : 'ok  '} ${name} (${(ms / 1000).toFixed(1)}s)${errors.length ? `\n  ${errors.slice(0, 8).join('\n  ')}` : ''}`);
  console.log(formatResultLine({ name, ok: !errors.length, ms, errors: errors.slice(0, 8) }));
  if (errors.length) failures.push(name);
}

// Prefs go into localStorage. The first-run tips are marked as seen unless a scenario asks for them (R0.4), so the
// overlay never covers the screen the other scenarios drive.
const setPrefs = (page, prefs) => page.evaluate((p) => {
  for (const [k, v] of Object.entries({ tips: { soldier: 1, commander: 1 }, ...p })) localStorage.setItem(`starfall.${k}`, JSON.stringify(v));
}, prefs);
// Deploys the solo soldier with the deploy key. Waits until the game has joined its match and shows the deploy sheet instead of a fixed
// 3 to 4 s: under load (parallel workers, other sessions) the page can take longer than that to join, and a key pressed before that is ignored.
const deployKey = async (page) => {
  await page.waitForFunction(() => { const g = window.starfall?.game; return !!(g && g.myId != null && g.net?.match?.players?.get(g.myId) && g.mode === 'dead'); }, null, { timeout: 60000 });
  await page.keyboard.press('Space');
};
// The landing page: one page at a time (play, soldier, gear, guide, news, settings). Open the one a control is on before using it.
const menuView = (page, id) => page.click(`#menu-nav .ui-tab[data-tab="${id}"]`);
/** The Soldier page's two tabs: character, profession. */
const menuTab = async (page, id) => { await menuView(page, 'soldier'); await page.click(`#menu-tabs .ui-tab[data-tab="${id}"]`); };
const openWorkshop = async (page) => { await menuView(page, 'gear'); await page.click('#gear-tabs .ui-tab[data-tab="stash"]'); };
// The loadout pickers (deploy sheet, services screen) are two tabs: primary weapon and extras.
// The deploy sheet shows all three pickers at once: only the services screen has tabs to open.
const shopTab = async (page, id, root = '') => { const tab = page.locator(`${root} .shop-tabs .ui-tab[data-tab="${id}"]`.trim()); if (await tab.count()) await tab.click(); };
/** A soldier without a bought gun starts with the unit's blade in hand: draw the pistol (its key, V). */
// Only a Deadeye has guns, from rank I of its extra (DESIGN §17.20): scenarios that shoot join with DEADEYE in their prefs and open the ranks
// through the match's own rule (level and buildings), as `n` promotions at once.
const DEADEYE = { profession: 'deadeye' };
const openRanks = (page, n = 3) => page.evaluate((k) => {
  const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId), level = m.pperks.level, tech = m.teams[me.team].tech;
  for (const id of ['armory', 'nanolab']) tech.add(id);
  m.pperks.level = (p) => (p === me ? 20 : level(p));
  for (let i = 0; i < 100 && m.extras.rank(me) < k; i++) m.tick(0.05);
  m.pperks.level = level;
  if (m.extras.rank(me) < k) throw new Error(`rank ${k} did not open: ${JSON.stringify(m.extras.who(me))}`);
}, n);
const drawPistol = async (page) => {
  await openRanks(page, 1);
  await page.waitForFunction(() => window.starfall.game.soldier.arsenal.items.includes('pistol'), null, { timeout: 8000 });
  await page.waitForTimeout(300);
  const slot = await page.evaluate(() => Object.entries(window.starfall.game.actionBar.layout).find(([, id]) => /pistol$/.test(id || ''))?.[0]); // the key of the slot it landed on
  if (!slot) throw new Error('the pistol is not on the action bar');
  await page.keyboard.press(/\d/.test(slot) ? `Digit${slot}` : `Key${slot}`);
  await page.waitForFunction(() => { const g = window.starfall.game; return g.net.match.players.get(g.myId)?.arsenal?.cur === 'pistol'; }, null, { timeout: 8000 });
};
const fastForward = (page, seconds) => page.evaluate((s) => {
  const m = window.starfall.game.net.match;
  for (let i = 0; i < s * 20 && !m.over; i++) m.tick(0.05);
}, seconds);

// Test hook (C.1: there is one construction mode, no instant builds): completes every open construction site of the in-page solo match,
// like the tests' finishSites helper (tests/helpers/sites.js). Placement, the build message and the site rules are still the real ones.
const finishSites = (page) => page.evaluate(() => {
  const m = window.starfall.game.net.match;
  for (const s of m.construction.sites()) { s.progress = 1; m.completeStructure(s); }
});

try {
  await waitForServer();
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

  await scenario(browser, 'profession-picker', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(base);
    await page.waitForSelector('#prof-picker .prof-card', { state: 'attached', timeout: 30000 });
    const n = await page.locator('#prof-picker .prof-card').count();
    if (n < 7) throw new Error(`profession picker shows ${n} cards, expected 7`);
    await page.screenshot({ path: path.join(out, 'profession-picker.png') });
    // N.8b: the Pairing panel follows race and profession: core, niche and a flagged mismatch.
    const pairing = async (race, prof) => {
      await menuTab(page, 'character');
      await page.click(`.race-card:nth-child(${['terran', 'graven', 'lumen', 'kestrel'].indexOf(race) + 1})`);
      await menuTab(page, 'profession');
      await page.click(`#prof-picker .prof-card[data-prof="${prof}"]`);
      return page.evaluate(() => { const el = document.getElementById('pairing'); return { hidden: el.hidden, text: el.innerText, tier: el.dataset.tier, warn: !!el.querySelector('.pair-warn') }; });
    };
    let pr = await pairing('lumen', 'lifewright');
    if (pr.hidden || !/Wired Healer/.test(pr.text) || !/Natural fit/i.test(pr.text) || pr.warn) throw new Error(`core pairing panel wrong: ${JSON.stringify(pr)}`);
    pr = await pairing('kestrel', 'lifewright');
    if (!/Quickhands/.test(pr.text) || !/Specialist/i.test(pr.text) || !/0\.7 s/.test(pr.text) || pr.warn) throw new Error(`niche pairing panel wrong: ${JSON.stringify(pr)}`);
    await page.screenshot({ path: path.join(out, 'pairing-niche.png') });
    pr = await pairing('kestrel', 'aegis');
    if (!pr.warn || !/Kiting Tank/.test(pr.text) || !/187 hp/.test(pr.text)) throw new Error(`mismatch pairing panel has no warning: ${JSON.stringify(pr)}`);
    await page.screenshot({ path: path.join(out, 'pairing-mismatch.png') });
    pr = await pairing('terran', 'aegis');
    if (!/Balanced/i.test(pr.text)) throw new Error(`terran pairing panel wrong: ${JSON.stringify(pr)}`);
    await menuTab(page, 'character');
    await page.click('.race-card:nth-child(4)');
    await menuTab(page, 'profession');
    await page.click('#prof-picker .prof-card[data-prof="deadeye"]');
    await menuView(page, 'play');
    await page.click('#role-pick .opt:nth-child(2)');
    await menuTab(page, 'character');
    await menuTab(page, 'profession');
    if (!(await page.locator('#prof-picker').isVisible())) throw new Error('a commander should be able to pick a profession');
    if (!(await page.locator('#prof-commander').isVisible())) throw new Error('the commander note is missing');
    await page.screenshot({ path: path.join(out, 'profession-commander.png') });
    await menuView(page, 'play');
    await page.click('#role-pick .opt:nth-child(1)');
    await page.click('#play-solo');
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    const r = await page.evaluate(() => { const g = window.starfall.game; return { prof: g.roster.get(g.myId)?.prof, badge: document.querySelector('.prof-badge')?.innerText }; });
    if (r.prof !== 'deadeye') throw new Error(`chosen profession did not reach the roster: ${JSON.stringify(r)}`);
    await page.waitForTimeout(1500);
    if (!/Deadeye/.test(await page.evaluate(() => document.querySelector('.prof-badge')?.innerText || ''))) throw new Error('the HUD shows no profession badge');
    await deployKey(page); // the loadout screen covers the battle HUD until you deploy
    await page.click('.prof-badge');
    const inMatch = await page.evaluate(() => document.querySelector('.prof-pair-panel')?.innerText || '');
    if (!/Skirmisher/.test(inMatch) || !/Natural fit/i.test(inMatch)) throw new Error(`the profession panel does not show the pairing: ${inMatch}`);
    await page.screenshot({ path: path.join(out, 'pairing-in-match.png') });
  });

  // N.8b: the pairing panel on a phone-sized menu: visible, inside the viewport width, not overlapping the pickers.
  await scenario(browser, 'pairing-mobile', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(base);
    await page.waitForSelector('#prof-picker .prof-card', { state: 'attached', timeout: 30000 });
    await menuTab(page, 'character');
    await page.click('.race-card:nth-child(4)');
    await menuTab(page, 'profession');
    await page.click('#prof-picker .prof-card[data-prof="aegis"]');
    const r = await page.evaluate(() => {
      const box = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right }; };
      return { p: box('#pairing'), tabs: box('#menu-tabs'), form: box('#menu .menu-foot'), w: innerWidth, sw: document.querySelector('.panel').scrollWidth, cw: document.querySelector('.panel').clientWidth, warn: !!document.querySelector('#pairing .pair-warn') };
    });
    if (!r.warn) throw new Error('mobile: no mismatch warning');
    if (r.p.left < 0 || r.p.right > r.w + 1 || r.sw > r.cw + 1) throw new Error(`mobile: pairing panel overflows: ${JSON.stringify(r)}`);
    // the pairing sits between the tabs (race and profession pickers) and the footer
    if (r.p.top < r.tabs.bottom - 1 || r.p.bottom > r.form.top + 1) throw new Error(`mobile: pairing panel overlaps the pickers or the buttons: ${JSON.stringify(r)}`);
    await page.locator('#pairing').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(out, 'pairing-mobile.png') });
  }, { viewport: { width: 390, height: 844 }, hasTouch: true });

  // Q.2: the soldier model (soldier-kit.js) is the default body of every soldier. The picker shows it, a solo match uses it for me and for a
  // remote bot of each faction, `?oldchar` brings the old model back, and a failed asset load falls back to the old one by itself.
  if (!existsSync(path.join(root, 'client/public/models/soldier/body.sfm'))) console.log(formatResultLine({ name: 'qchar-spike', skipped: true }), '\nskip qchar-spike: client/public/models/soldier/body.sfm is missing');
  else await scenario(browser, 'qchar-spike', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true, race: 'terran' });
    await page.evaluate(() => localStorage.setItem('starfall.race', 'terran'));
    await page.goto(base);
    await menuView(page, 'soldier');
    await page.waitForSelector('[data-mode="qchar-faction"]', { timeout: 30000 });
    await page.waitForTimeout(3000);
    if (await page.evaluate(() => document.querySelector('[data-mode="qchar-faction"]').hidden)) throw new Error('the picker does not default to the new soldier model');
    // the development preview controls (A/B gait comparison, Idle/Jog/Sprint/Slow, model switch) are gone from the release picker
    const dev = await page.evaluate(() => document.querySelectorAll('.preview-look, [data-mode="qchar-use"], [data-mode="auto"], [data-mode="slow"]').length);
    if (dev) throw new Error(`${dev} development preview controls still in the race picker`);
    await page.screenshot({ path: path.join(out, 'qchar-picker.png') });
    // Q.4: every race card, in both factions, builds a soldier of its own (caption from the race data, proportions and plates differ)
    const names = await page.evaluate(() => [...document.querySelectorAll('.race-card b')].map((b) => b.textContent));
    if (names.length !== 4) throw new Error(`expected 4 race cards, found ${names.length}`);
    for (const faction of ['Aurex', 'The Unbound']) {
      for (let i = 0; i < 4; i++) {
        await page.evaluate((i) => document.querySelectorAll('.race-card')[i].click(), i);
        await page.waitForTimeout(1800);
        const note = await page.textContent('[data-mode="qchar-note"]');
        if (!note?.startsWith(names[i])) throw new Error(`race picker caption for ${names[i]} (${faction}): "${note}"`);
        if (i === 3) await page.screenshot({ path: path.join(out, `qchar-picker-${faction === 'Aurex' ? 'aurex' : 'unbound'}.png`) });
      }
      await page.click('[data-mode="qchar-faction"]');
      await page.waitForTimeout(500);
    }
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    // the models are loaded before the match starts: every soldier is complete from the first frame, with no stand-in before it
    const first = await page.evaluate(() => [...window.starfall.game.bodies.values()].map((b) => b.character).filter((c) => !c.shown || !c.q || !c.q.scene.children.some((o) => o.userData.qrole === 'armour')).length);
    if (first) throw new Error(`${first} soldiers were not complete when the match appeared`);
    await deployKey(page);
    await fastForward(page, 15);
    await page.waitForFunction(() => [...window.starfall.game.bodies.values()].some((b) => b.character.q), null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    const st = await page.evaluate(() => {
      const g = window.starfall.game, bodies = [...g.bodies.entries()];
      const remote = bodies.filter(([id, b]) => id !== g.myId);
      return { mine: !!g.myBody.q, remote: remote.length, remoteQ: remote.filter(([, b]) => b.character.q).length, factions: [...new Set(remote.filter(([, b]) => b.character.q).map(([, b]) => b.character.q.faction))] };
    });
    if (!st.mine) throw new Error('my own body is not the Quaternius soldier by default');
    if (!st.remote || st.remoteQ < st.remote) throw new Error(`remote bots: ${st.remoteQ} of ${st.remote} render with the Quaternius body`);
    // Q.4: every soldier has a seeded look that matches its race, and the first-person arms exist for my own
    const looks = await page.evaluate(() => {
      const g = window.starfall.game;
      return { races: [...g.bodies.values()].map((b) => ({ race: b.character.race.id, look: b.character.qlook && { race: b.character.qlook.race, style: b.character.qlook.style, helm: b.character.qlook.helm } })), arms: !!g.soldier.viewModel.arms };
    });
    if (looks.races.some((r) => !r.look || r.look.race !== r.race)) throw new Error(`a soldier without a look of its race: ${JSON.stringify(looks.races)}`);
    if (!looks.arms) throw new Error('no first-person arms in the view model');
    await page.screenshot({ path: path.join(out, 'qchar-solo.png') });
    // Q.4b: the body and helm picked in the race picker ride the join: my own soldier and a second human who joins the match both show
    // the chosen look to this client, and a bot keeps its seeded pick (no look on its roster entry)
    await page.evaluate(() => { localStorage.setItem('starfall.qbody', 'female'); localStorage.setItem('starfall.qhelm', 'open'); });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await fastForward(page, 3);
    const chosen = await page.evaluate(async () => {
      const g = window.starfall.game, m = g.net.match;
      const other = m.addClient(() => {});
      m.message(other, { t: 'join', name: 'Second', race: 'graven', team: g.team, role: 'soldier', look: { body: 'f', helm: 'bruteOpen' } });
      for (let i = 0; i < 40; i++) { m.tick(0.05); await new Promise((r) => setTimeout(r, 0)); }
      await new Promise((r) => setTimeout(r, 1500));
      const mine = g.roster.get(g.myId), theirs = g.roster.get(other.player.id), body = g.bodies.get(other.player.id);
      const bot = [...g.roster.values()].find((p) => p.bot);
      return { mine: mine.look, myQ: g.myBody.qlook && { body: g.myBody.qlook.body, open: g.myBody.qlook.open }, theirs: theirs?.look, theirQ: body?.character.qlook && { body: body.character.qlook.body, helm: body.character.qlook.helm }, botLook: bot?.look ?? null };
    });
    if (chosen.mine?.body !== 'f' || !chosen.myQ || chosen.myQ.body !== 'female' || !chosen.myQ.open) throw new Error(`my chosen look is not what I see: ${JSON.stringify(chosen)}`);
    if (chosen.theirs?.helm !== 'bruteOpen' || chosen.theirQ?.body !== 'female' || chosen.theirQ?.helm !== 'bruteOpen') throw new Error(`another player's chosen look is not what I see: ${JSON.stringify(chosen)}`);
    if (chosen.botLook) throw new Error(`a bot carries a chosen look: ${JSON.stringify(chosen)}`);
    await page.evaluate(() => { localStorage.removeItem('starfall.qbody'); localStorage.removeItem('starfall.qhelm'); });
    // the switch back to the old model, and the fallback when the files are missing
    await page.goto(`${base}/?solo&oldchar`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await fastForward(page, 10);
    await page.waitForTimeout(1500);
    const old = await page.evaluate(() => [...window.starfall.game.bodies.values()].filter((b) => b.character.q).length + (window.starfall.game.myBody.q ? 1 : 0));
    if (old) throw new Error('?oldchar still builds Quaternius bodies');
    await page.route('**/models/q/**', (r) => r.abort());
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await fastForward(page, 10);
    await page.waitForTimeout(2500);
    const fb = await page.evaluate(() => { const g = window.starfall.game; return { q: [...g.bodies.values()].filter((b) => b.character.q).length + (g.myBody.q ? 1 : 0), old: [...g.bodies.values()].filter((b) => b.character.model).length + (g.myBody.model ? 1 : 0) }; });
    if (fb.q) throw new Error('missing Quaternius files but a body claims to use them');
    if (!fb.old) throw new Error('missing Quaternius files: no body fell back to the old model');
  }, { viewport: { width: 1280, height: 720 } }, /Failed to load resource/);  // the aborted Quaternius requests are the point of the last step

  await scenario(browser, 'solo-soldier', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true, ...DEADEYE }); // headless Chromium gives bogus mouse deltas under pointer lock
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(4000);
    await page.screenshot({ path: path.join(out, 'deploy-sheet.png') }); // people choose when to deploy
    await page.keyboard.press('Space');
    await fastForward(page, 60);
    // Tab combat is gone: no buttons for it, and nothing of it on the bar.
    const old = await page.evaluate(() => ({ toggles: document.querySelectorAll('.ab-toggle, .aim-toggle').length, slotted: Object.values(window.starfall.game.actionBar.layout).filter((id) => /basic\.(persist|autotarget|attack)/.test(id || '')) }));
    if (old.toggles || old.slotted.length) throw new Error(`leftovers of tab combat on the HUD: ${JSON.stringify(old)}`);
    await drawPistol(page);
    // Fight: look at an enemy and hold the left button; `hit` and `shot` events must arrive and draw effects.
    const res = await page.evaluate(async () => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      if (!me?.alive) throw new Error('the soldier did not deploy');
      const seen = { hit: 0, shot: 0, drawn: 0 };
      for (const k of ['onHit', 'onShot', 'drawAttack']) {
        const orig = g[k].bind(g), key = k === 'onHit' ? 'hit' : k === 'onShot' ? 'shot' : 'drawn';
        g[k] = (...a) => { seen[key]++; return orig(...a); };
      }
      // The client helpers must not throw (Tab, Esc), whatever they pick.
      g.targeting.cycle(1); g.targeting.cycle(-1); g.targeting.cycle(1, 'friendly'); g.targeting.clear();
      const foe = [...m.players.values()].find((q) => q.team !== me.team && q.role === 'soldier');
      if (!foe.alive) m.spawn(foe);
      foe.bot = null; // hold still
      // Keep the target in range with a clear line of sight, alive and tanky (bots/knockback can move it).
      // The ring search matters: a fixed offset can land behind a rock, outpost wall or ridge (no line of
      // sight, so no shot can land), which is what made this scenario flaky.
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
        const s = g.soldier, e = s.eye({ set(a, b, c) { return [a, b, c]; } }), dx = foe.pos.x - e[0], dz = foe.pos.z - e[2];
        s.yaw = Math.atan2(-dx, -dz); s.rig.pitch = s.pitch = Math.atan2(foe.pos.y + 1.1 - e[1], Math.hypot(dx, dz)); // look at its chest
        return !!best;
      };
      let sawLos = pin();
      let hurt = 0, lastHp = foe.hp;
      const before = g.scene.children.length;
      let peak = 0;
      g.targeting.select(`p${foe.id}`); // mark it (as Tab would)
      const button = (type) => (type === 'mousedown' ? g.canvas : window).dispatchEvent(new MouseEvent(type, { button: 0, bubbles: true, cancelable: true }));
      button('mousedown');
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
      button('mouseup');
      hurt += Math.max(0, lastHp - foe.hp);
      g.targeting.update(0.1); g.targeting.updateFrame(g.targeting.describe(g.target), g.posOf(g.target));
      return { ...seen, ticks, ms: Math.round(performance.now() - t0), target: g.target, engaged: g.engaged, fighting: g.inCombat, line: document.querySelector('.tg-frame')?.innerText.replace(/\s+/g, ' '), added: peak, foeHurt: hurt, losSpot: sawLos, foeDist: Math.hypot(foe.pos.x - me.pos.x, foe.pos.z - me.pos.z) };
    });
    console.log('    combat:', JSON.stringify(res));
    if (!res.losSpot) throw new Error(`no spot with line of sight within range of the soldier at ${JSON.stringify(res)}`);
    if (!(res.hit > 0)) throw new Error(`no hit events reached the client within the timeout: ${JSON.stringify(res)}`);
    // `added` (peak scene-child growth) is diagnostic only: other objects entering and leaving the scene (aliens,
    // pets, pooled effects) can cancel it out; `drawn` counts the effects themselves.
    if (!(res.drawn > 0)) throw new Error(`attacks drew no effects (drawn/added): ${JSON.stringify(res)}`);
    if (!res.target || !res.fighting || res.engaged !== res.target) throw new Error(`mark/fight state did not reach the client: ${JSON.stringify(res)}`);
    if (!(res.foeHurt > 0)) throw new Error('the shots did no damage');
    // Real input: the wheel zooms out to third person and back in, D strafes without turning, the mouse turns, Esc clears the mark.
    const st = () => page.evaluate(() => { const g = window.starfall.game, s = g.soldier; return { x: s.pos.x, z: s.pos.z, yaw: s.yaw, first: s.rig.firstPerson, target: g.target }; });
    await page.mouse.move(640, 300);
    for (let i = 0; i < 3; i++) await page.mouse.wheel(0, 100);
    await page.waitForTimeout(500);
    if ((await st()).first) throw new Error('the wheel should zoom out to third person');
    for (let i = 0; i < 8; i++) await page.mouse.wheel(0, -100);
    await page.waitForFunction(() => window.starfall.game.soldier.rig.firstPerson, null, { timeout: 8000 });
    const a = await st();
    await page.keyboard.down('KeyD');
    await page.waitForTimeout(1300);
    const b = await st();
    await page.keyboard.up('KeyD');
    if (Math.hypot(b.x - a.x, b.z - a.z) < 1) throw new Error('D did not strafe');
    if (Math.abs(Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw))) > 0.01) throw new Error('D turned the character');
    await page.mouse.move(740, 300);
    if (Math.abs((await st()).yaw - b.yaw) < 0.05) throw new Error('the mouse did not turn the soldier');
    await page.evaluate(() => window.starfall.game.targeting.self()); // (the enemy may have run out of sight: myself is always valid)
    if (!(await st()).target) throw new Error('could not mark myself');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    const esc = await st();
    if (esc.target) throw new Error(`Esc did not clear the mark: ${JSON.stringify(esc)}`);
    await page.waitForTimeout(1000);
  });

  // DESIGN §16.9: Tab marks an enemy and attacks nobody; the next Tab goes to the other one; the fight's red plate
  // follows whom I last hit, not the mark.
  await scenario(browser, 'tab-mark', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo&nofog`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await fastForward(page, 30);
    // Two frozen enemies in front of the soldier, in the open; every other enemy soldier far away.
    const setup = () => page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      if (!me?.alive) throw new Error('the soldier did not deploy');
      me.bot = null;
      const foes = [...m.players.values()].filter((q) => q.team !== me.team && q.role === 'soldier');
      if (foes.length < 2) throw new Error('need two enemy soldiers');
      const eye = [me.pos.x, me.pos.y + 1.5, me.pos.z], yaw = g.soldier.yaw;
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const spot = (ahead, side) => {
        for (const k of [0, 2, -2, 4, -4, 6, -6]) {
          const x = me.pos.x + fx * (ahead + k) + rx * side, z = me.pos.z + fz * (ahead + k) + rz * side, y = m.terrain.heightAt(x, z) + 0.2;
          if (m.los(eye, [x, y + 1, z], me.id)) return { x, y, z };
        }
        return null;
      };
      const where = [spot(11, -3), spot(15, 4)];
      if (!where[0] || !where[1]) return false;
      foes.forEach((f, i) => {
        if (!f.alive) m.spawn(f);
        f.bot = null; f.vel.x = f.vel.z = 0; f.hp = f.maxHp = 5000; f.spawnedAt = -99;
        const w = where[i] ?? { x: me.pos.x + 400 + i * 20, y: m.terrain.heightAt(me.pos.x + 400 + i * 20, me.pos.z), z: me.pos.z };
        f.pos.x = w.x; f.pos.y = w.y; f.pos.z = w.z;
      });
      window.__foes = foes.slice(0, 2).map((f) => `p${f.id}`);
      return true;
    });
    if (!(await setup())) throw new Error('no open spots in front of the soldier');
    const state = () => page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      g.targeting.update(0.1); g.targeting.updateFrame(...[g.target, g.engaged].flatMap((id) => [g.targeting.describe(id), g.posOf(id)]));
      return {
        foes: window.__foes, mark: g.target, engaged: g.engaged, server: m.combat.engagedOf(me), serverMark: m.combat.targetOf(me), hp: window.__foes.map((id) => m.combat.resolve(id).obj.hp),
        brackets: !document.querySelector('.tg-brackets').hidden, plates: ['aim', 'fight'].map((k) => [...document.querySelectorAll(`.hb-plate.${k}`)].some((n) => !n.hidden && n.offsetParent !== null)),
      };
    });
    const settle = async () => { await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 4; i++) m.tick(0.05); }); await setup(); await page.waitForTimeout(250); };
    const tabTo = async (id) => { for (let i = 0; i < 8; i++) { await page.keyboard.press('Tab'); await page.waitForTimeout(80); if ((await state()).mark === id) return; } };
    await settle();
    await tabTo((await state()).foes[0]);
    await settle();
    let s = await state();
    console.log('    marked:', JSON.stringify(s));
    if (s.mark !== s.foes[0] || s.serverMark !== s.foes[0]) throw new Error(`Tab did not mark the first enemy: ${JSON.stringify(s)}`);
    if (s.server || s.engaged || s.hp.some((h) => h < 5000)) throw new Error(`marking must not attack: ${JSON.stringify(s)}`);
    if (!s.brackets || s.plates[1]) throw new Error(`a mark alone shows brackets, no fight plate: ${JSON.stringify(s)}`);
    await tabTo(s.foes[1]);
    // I hit the first one while the second is marked: both kinds of marks show.
    await page.evaluate(() => { const m = window.starfall.game.net.match; m.combat.fight(m.players.get(window.starfall.game.myId), window.__foes[0]); });
    await settle();
    s = await state();
    console.log('    fighting the other:', JSON.stringify(s));
    if (s.mark !== s.foes[1]) throw new Error(`Tab did not reach the second enemy: ${JSON.stringify(s)}`);
    if (s.engaged !== s.foes[0]) throw new Error(`the enemy I fight did not reach the client: ${JSON.stringify(s)}`);
    if (!s.brackets || !s.plates[0] || !s.plates[1]) throw new Error(`the mark's brackets and plate and the fight's red plate should all show: ${JSON.stringify(s)}`);
    await page.screenshot({ path: path.join(out, 'target-marks.png') });
  });

  // HP bars over characters (a bar for every visible one, a targeted one is bigger and framed) and the team window.
  const hpbarsCheck = async (page, tag) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await fastForward(page, 30);
    for (let i = 0; i < 6 && !(await page.evaluate(() => window.starfall.game.mode === 'soldier')); i++) { await page.keyboard.press('Space'); await page.waitForTimeout(1200); }
    await page.waitForFunction(() => window.starfall.game.mode === 'soldier' && window.starfall.game.soldier.alive, null, { timeout: 15000 });
    const setup = () => page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      if (!me?.alive) throw new Error('the soldier did not deploy');
      me.bot = null;
      const foes = [...m.players.values()].filter((q) => q.team !== me.team && q.role === 'soldier');
      const eye = [me.pos.x, me.pos.y + 1.5, me.pos.z], yaw = g.soldier.yaw;
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const spot = (ahead, side) => {
        for (const k of [0, 2, -2, 4, -4, 6, -6]) {
          const x = me.pos.x + fx * (ahead + k) + rx * side, z = me.pos.z + fz * (ahead + k) + rz * side, y = m.terrain.heightAt(x, z) + 0.2;
          if (m.los(eye, [x, y + 1, z], me.id)) return { x, y, z };
        }
        return null;
      };
      const where = [spot(11, -3), spot(15, 4)];
      if (!where[0] || !where[1]) return false;
      foes.forEach((f, i) => {
        if (!f.alive) m.spawn(f);
        f.bot = null; f.vel.x = f.vel.z = 0; f.hp = Math.round(f.maxHp * (i === 0 ? 0.6 : 1)); f.spawnedAt = -99;
        const w = where[i] ?? { x: me.pos.x + 400 + i * 20, y: m.terrain.heightAt(me.pos.x + 400 + i * 20, me.pos.z), z: me.pos.z };
        f.pos.x = w.x; f.pos.y = w.y; f.pos.z = w.z;
      });
      window.__foes = foes.slice(0, 2).map((f) => `p${f.id}`);
      return true;
    });
    if (!(await setup())) throw new Error('no open spots in front of the soldier');
    const settle = async () => {
      await setup();
      await page.evaluate(() => new Promise((r) => {
        const m = window.starfall.game.net.match;
        for (let i = 0; i < 4; i++) m.tick(0.05);
        requestAnimationFrame(() => requestAnimationFrame(r));
      }));
      await page.waitForTimeout(100);
    };
    const read = () => page.evaluate(() => {
      const box = (n) => { const r = n.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; };
      const vis = (sel) => [...document.querySelectorAll(sel)].filter((n) => !n.hidden && n.offsetParent !== null);
      const plate = (k) => {
        const n = vis(`.hb-plate.${k}`)[0];
        if (!n) return null;
        const r = n.querySelector('.hb-range');
        return { ...box(n), border: getComputedStyle(n).borderTopColor, text: n.querySelector('.hb-phead').innerText.replace(/\s+/g, ' ') + ' ' + n.querySelector('.hb-pbar').innerText, range: r && !r.hidden ? r.dataset.state : null };
      };
      const t = window.starfall.game.targeting, wr = window.starfall.game.soldier.arsenal?.cur;
      const bar = vis('.hb')[0];
      return { plain: vis('.hb').length, bar: bar ? box(bar.querySelector('.hb-track')) : null, aim: plate('aim'), fight: plate('fight'), oldPlates: document.querySelectorAll('.tg-plate').length, weapon: wr, ranges: { ...t.ranges } };
    });
    await settle();
    let s = await read();
    console.log(`    ${tag} plain:`, JSON.stringify(s));
    if (s.plain < 2 || !s.bar) throw new Error(`a persistent bar should show over each visible enemy: ${JSON.stringify(s)}`);
    if (s.aim || s.fight) throw new Error(`no plate without a target: ${JSON.stringify(s)}`);
    await page.screenshot({ path: path.join(out, `hpbars-${tag}-plain.png`) });
    // The aim: a bigger framed plate with the name and numbers; the other enemy keeps its thin bar.
    await page.evaluate(() => window.starfall.game.targeting.select(window.__foes[0]));
    await settle();
    for (let i = 0; i < 12 && !(s = await read()).aim?.range; i++) await settle(); // the badge needs an answer from the match
    console.log(`    ${tag} aim:`, JSON.stringify(s));
    if (!s.aim || s.aim.w < s.bar.w * 1.5 || !/\d+ \/ \d+/.test(s.aim.text) || !/target/i.test(s.aim.text)) throw new Error(`the aimed enemy needs a bigger plate with name and numbers: ${JSON.stringify(s)}`);
    if (s.plain < 1) throw new Error(`the other enemy should keep its thin bar: ${JSON.stringify(s)}`);
    if (s.oldPlates) throw new Error('the old name plates should be gone');
    // The weapon-range badge: shown for an enemy in sight, and the same state as the measurement behind it.
    if (!s.aim.range || s.aim.range !== s.ranges.aim) throw new Error(`the aimed enemy's plate needs a weapon-range badge: ${JSON.stringify(s)}`);
    await page.screenshot({ path: path.join(out, `hpbars-${tag}-aim.png`) });
    // Fighting the marked one: the plate turns to the fight style (red).
    const fight = () => page.evaluate(() => { const m = window.starfall.game.net.match; m.combat.fight(m.players.get(window.starfall.game.myId), window.__foes[0]); });
    await fight(); await settle();
    for (let i = 0; i < 12 && !(s = await read()).fight?.range; i++) { await fight(); await settle(); } // the badge needs an answer from the match
    console.log(`    ${tag} fight:`, JSON.stringify(s));
    if (!s.fight || s.aim || !/fighting/i.test(s.fight.text) || s.fight.border === 'rgb(255, 255, 255)') throw new Error(`the fighting target needs its own (red) plate: ${JSON.stringify(s)}`);
    if (!s.fight.range || s.fight.range !== s.ranges.fight) throw new Error(`the fighting target's plate needs a weapon-range badge: ${JSON.stringify(s)}`);
    await page.screenshot({ path: path.join(out, `hpbars-${tag}-fight.png`) });
    // The option: off removes the thin bars, the plate stays.
    await page.evaluate(() => window.starfall.game.targeting.bars.setOptions({ on: false }));
    await fight(); await settle();
    s = await read();
    if (s.plain !== 0 || !s.fight) throw new Error(`with the option off only the targeted plate remains: ${JSON.stringify(s)}`);
    await page.evaluate(() => window.starfall.game.targeting.bars.setOptions({ on: true }));
  };
  await scenario(browser, 'hpbars', (page) => hpbarsCheck(page, 'desktop'));
  await scenario(browser, 'hpbars-phone', (page) => hpbarsCheck(page, 'phone'), { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  const teamWindowCheck = async (page, tag) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await fastForward(page, 20);
    for (let i = 0; i < 6 && !(await page.evaluate(() => window.starfall.game.mode === 'soldier')); i++) { await page.keyboard.press('Space'); await page.waitForTimeout(1200); }
    await page.waitForFunction(() => window.starfall.game.mode === 'soldier', null, { timeout: 15000 });
    if (tag === 'phone') await page.click('.tw-panel .tw-btn:last-child'); // collapsed on a phone until opened
    await page.waitForFunction(() => document.querySelectorAll('.tw-row:not([hidden])').length >= 2, null, { timeout: 10000 });
    const st = await page.evaluate(() => {
      const g = window.starfall.game;
      const mates = [...g.roster.values()].filter((r) => r.team === g.team && r.role !== 'commander').length;
      const rows = [...document.querySelectorAll('.tw-row')].filter((n) => !n.hidden);
      const panel = document.querySelector('.tw-panel').getBoundingClientRect();
      const frame = document.querySelector('.tg-frame').getBoundingClientRect();
      return { mates, rows: rows.length, first: rows[0]?.className, ids: rows.map((n) => n.dataset.id), left: Math.round(panel.left), frameRight: Math.round(frame.right), top: Math.round(panel.top), bottom: Math.round(panel.bottom), vh: innerHeight };
    });
    console.log(`    ${tag} team:`, JSON.stringify(st));
    if (st.rows !== st.mates || st.mates < 2) throw new Error(`the team window should list every teammate: ${JSON.stringify(st)}`);
    if (!/\bme\b/.test(st.first)) throw new Error('my own row comes first');
    if (st.left < st.frameRight) throw new Error(`the team window overlaps the target frame: ${JSON.stringify(st)}`);
    await page.screenshot({ path: path.join(out, `team-window-${tag}.png`) });
    const mate = st.ids[1];
    // Aiming needs line of sight (the match checks it); on a lane map a teammate is often behind a cliff, so bring it beside me.
    await page.evaluate((id) => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId), q = m.players.get(Number(id.slice(1)));
      if (me && q) { q.pos.x = me.pos.x + 3; q.pos.z = me.pos.z + 3; q.pos.y = m.terrain.heightAt(q.pos.x, q.pos.z); }
    }, mate);
    await page.waitForTimeout(200);
    await page.click(`.tw-row[data-id="${mate}"]`);
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => { const g = window.starfall.game; return { aim: g.target, lit: document.querySelector('.tw-row.aim, .tw-row.fight')?.dataset.id, plate: !!document.querySelector('.hb-plate:not([hidden])') }; });
    console.log(`    ${tag} click:`, JSON.stringify(after));
    if (after.aim !== mate || after.lit !== mate) throw new Error(`clicking a name should aim that teammate and light its row: ${JSON.stringify(after)}`);
    await page.screenshot({ path: path.join(out, `team-window-${tag}-aimed.png`) });
    const squad = await page.evaluate(() => window.starfall.game.squads.mine());
    await page.click('.tw-squad');
    await page.waitForFunction((was) => window.starfall.game.squads.mine() === 1 - was, squad, { timeout: 5000 });
    await page.screenshot({ path: path.join(out, `team-window-${tag}-squad.png`) });
    // The hp sort is remembered.
    await page.click('.tw-panel .tw-btn:first-of-type');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('starfall.teamwindow')));
    if (saved?.sort !== 'hp') throw new Error(`the sort should be saved: ${JSON.stringify(saved)}`);
  };
  await scenario(browser, 'team-window', (page) => teamWindowCheck(page, 'desktop'));
  await scenario(browser, 'team-window-phone', (page) => teamWindowCheck(page, 'phone'), { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  // U.2 (Track U) movable HUD windows: drag the combat log next to the team window, it snaps flush within the gap, the place is
  // saved and survives a reload, Alt turns snapping off, and Reset layout (Controls screen) restores the default place.
  await scenario(browser, 'hud-windows', async (page) => {
    const { SNAP } = await import('../client/src/hud-windows-data.js');
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    const enter = async () => {
      await page.goto(`${base}/?solo`);
      await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
      await deployKey(page);
      await fastForward(page, 20);
      for (let i = 0; i < 6 && !(await page.evaluate(() => window.starfall.game.mode === 'soldier')); i++) { await page.keyboard.press('Space'); await page.waitForTimeout(1200); }
      await page.waitForFunction(() => window.starfall.game.mode === 'soldier', null, { timeout: 15000 });
      await page.evaluate(() => window.starfall.game.combatText.toggleLog(true));
      await page.waitForFunction(() => document.querySelectorAll('.tw-row:not([hidden])').length >= 2 && window.starfall.hudWindows.rectOf('team-window'), null, { timeout: 10000 });
      await page.waitForTimeout(400);
    };
    const rects = () => page.evaluate(() => { const w = window.starfall.hudWindows; return { log: w.rectOf('combat-log'), team: w.rectOf('team-window'), floating: w.isFloating('combat-log') }; });
    const dragNextToTeam = async (alt) => {
      const look = () => page.evaluate(() => { const w = window.starfall.hudWindows; return { log: w.rectOf('combat-log'), team: w.rectOf('team-window'), h: w.handlePoint('combat-log') }; });
      let st = await look();
      for (let i = 0; i < 10; i++) { // the log shifts when a HUD row comes or goes: press only once the pointer is on its handle
        await page.mouse.move(st.h.x, st.h.y);
        const now = await look(), still = Math.hypot(now.h.x - st.h.x, now.h.y - st.h.y) < 1;
        st = now;
        if (still) break;
      }
      const dx = st.team.l - 7 - st.log.r, dy = st.team.t + 100 - st.log.t; // drop 7 px left of the team window, 100 px lower (clear of the toasts at the top)
      if (alt) await page.keyboard.down('Alt');
      await page.mouse.down();
      await page.mouse.move(st.h.x + dx / 2, st.h.y + dy / 2, { steps: 6 });
      await page.mouse.move(st.h.x + dx, st.h.y + dy, { steps: 6 });
      await page.screenshot({ path: path.join(out, alt ? 'hud-windows-alt-drag.png' : 'hud-windows-drag.png') });
      st.pre = await rects(); // the team window may move up when kill feed rows fade: judge the snap against what it snapped to
      await page.mouse.up();
      if (alt) await page.keyboard.up('Alt');
      await page.waitForTimeout(250);
      return st;
    };
    await enter();
    const before = await rects();
    if (before.floating) throw new Error('the log starts in its region');
    await page.screenshot({ path: path.join(out, 'hud-windows-before.png') });
    const dragged = await dragNextToTeam(false);
    const after = await rects();
    const gap = dragged.pre.team.l - dragged.pre.log.r;
    const rows = Math.min(dragged.pre.team.b, dragged.pre.log.b) - Math.max(dragged.pre.team.t, dragged.pre.log.t); // they face each other
    console.log('    hud-windows snapped:', JSON.stringify({ gap, rows, floating: after.floating }));
    if (!after.floating) throw new Error('a dragged window leaves its region');
    if (Math.abs(gap - SNAP.gap) > 1 || rows < 20) throw new Error(`the log should attach flush to the team window (gap ${SNAP.gap}): gap ${gap}, shared rows ${rows}`);
    await page.screenshot({ path: path.join(out, 'hud-windows-snapped.png') });
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('starfall.hudlayout')));
    if (!saved?.classes?.desktop?.['combat-log']?.ax) throw new Error(`the place should be saved per viewport class: ${JSON.stringify(saved)}`);
    // reload: it stands in the same place (a toast on screen pushes a window aside while it shows: wait for a quiet moment)
    await enter();
    await page.waitForFunction(() => !document.querySelector('#toasts')?.childElementCount, null, { timeout: 20000, polling: 50 }).catch(() => {});
    await page.waitForTimeout(150);
    const again = await rects();
    if (!again.floating || Math.abs(again.log.l - after.log.l) > 1.5 || Math.abs(again.log.t - after.log.t) > 1.5) throw new Error(`the moved log should persist: ${JSON.stringify(after.log)} -> ${JSON.stringify(again.log)}`);
    // Reset layout in the Controls screen restores the default
    await page.keyboard.press('F10');
    await page.click('text=Reset layout');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const reset = await rects();
    // Back in its region (docked, at the region's left edge). Not the same top as `before`: that was another solo match (the seed
    // steps on each reload), and the left-region panels stacked above the log (target frame, fields list, modules) differ between matches.
    if (reset.floating || Math.abs(reset.log.l - before.log.l) > 1.5) throw new Error(`Reset layout should restore the default place: ${JSON.stringify(before.log)} -> ${JSON.stringify(reset.log)}`);
    if (await page.evaluate(() => localStorage.getItem('starfall.hudlayout')) !== '{"v":1,"classes":{}}') throw new Error('reset clears the saved layout');
    // Alt disables snapping
    const altDrag = await dragNextToTeam(true);
    const altGap = altDrag.pre.team.l - altDrag.pre.log.r;
    console.log('    hud-windows alt gap:', altGap);
    if (Math.abs(altGap - SNAP.gap) < 1.5) throw new Error('with Alt held the window should not snap');
  });

  // U.2 Deploy screen: the chosen spawn point is marked on the deploy map and the minimap (with a label), the map pans to it,
  // hovering or focusing an option shows it, picking on the map works, and the marker is gone after deploying.
  const startSolo = async (page, prefs = {}) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true, ...prefs });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
  };
  const deployMapCheck = async (page, tag) => {
    await startSolo(page);
    await page.evaluate(() => { // two Field Relays on the way to the front, ready at once
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId), s = m.teams[me.team].stronghold, dir = s.x > 0 ? -1 : 1;
      m.addStructure(me.team, 'beacon', s.x + dir * 110, s.z, 0, 1);
      m.addStructure(me.team, 'beacon', s.x + dir * 60, s.z + 120, 0, 1);
    });
    await page.waitForFunction(() => window.starfall.game.spawnPoints().length >= 3, null, { timeout: 10000 });
    await page.waitForTimeout(800);
    const read = () => page.evaluate(() => {
      const hud = window.starfall.game.hud, st = hud.deployMap.state();
      const c = document.querySelector('.dm-canvas');
      let px = null;
      if (c && st.deploy) { const d = c.getContext('2d').getImageData(Math.round(st.deploy.x), Math.round(st.deploy.y), 1, 1).data; px = [d[0], d[1], d[2]]; }
      const r = c?.getBoundingClientRect();
      return { ...st, px, caption: document.querySelector('.dm-caption')?.textContent, spawnAt: hud.spawnAt, on: document.querySelector('.spawns .item.on')?.dataset.spawn, box: r ? { l: r.left, r: r.right, w: r.width, vw: innerWidth } : null };
    });
    const gold = (p) => p && Math.abs(p[0] - 255) < 40 && Math.abs(p[1] - 210) < 40 && Math.abs(p[2] - 74) < 60;
    const buttons = page.locator('.spawns button.item');
    await page.waitForFunction(() => document.querySelectorAll('.spawns button.item').length >= 3, null, { timeout: 15000 }).catch(() => {});
    if ((await buttons.count()) < 3) throw new Error('the deploy screen should list the stronghold and two relays');
    await page.locator('.dm-canvas').scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    let s = await read();
    console.log(`    ${tag} default:`, JSON.stringify({ id: s.id, name: s.name, label: s.label, deploy: s.deploy, minimap: s.minimap, px: s.px, caption: s.caption }));
    if (!s.active || !s.deploy?.inside || !gold(s.px)) throw new Error(`the first spawn point needs a gold marker on the deploy map: ${JSON.stringify(s)}`);
    if (!s.minimap?.inside) throw new Error(`the minimap needs the marker too: ${JSON.stringify(s.minimap)}`);
    if (!s.name || s.label !== s.name || !s.caption.includes(s.name)) throw new Error(`label and caption should name the spawn point: ${s.label} / ${s.caption}`);
    if (!s.box || s.box.l < -1 || s.box.r > s.box.vw + 1 || s.box.w < 100) throw new Error(`the deploy map must fit the screen: ${JSON.stringify(s.box)}`);
    const first = s.id;
    // Pointing at (desktop) or focusing (phone, no hover) another option moves the marker to it before it is picked.
    const second = await buttons.nth(1).getAttribute('data-spawn');
    if (tag === 'desktop') await buttons.nth(1).hover(); else await buttons.nth(1).focus();
    await page.waitForTimeout(1500); // the map pans and zooms to it
    s = await read();
    console.log(`    ${tag} hover:`, JSON.stringify({ id: s.id, hover: s.hover, label: s.label, view: s.view, world: s.world, px: s.px, spawnAt: s.spawnAt }));
    if (String(s.id) !== second || String(s.hover) !== second) throw new Error(`hovering an option should highlight it: ${JSON.stringify(s)}`);
    if (!/ 1$/.test(s.label) || !gold(s.px) || !s.minimap) throw new Error(`the hovered relay needs its marker and label: ${JSON.stringify(s)}`);
    if (Math.abs(s.view.cx - s.world.x) > 2 || Math.abs(s.view.cz - s.world.z) > 2) throw new Error(`the map should have panned to the point: ${JSON.stringify({ view: s.view, world: s.world })}`);
    if (String(s.spawnAt) === second) throw new Error('hovering must not pick');
    await page.screenshot({ path: path.join(out, `deploy-map-${tag}-hover.png`) });
    if (tag === 'desktop') await page.mouse.move(5, 5); else await buttons.nth(1).blur();
    await page.waitForTimeout(300);
    s = await read();
    if (s.id !== first) throw new Error(`without the pointer the pick shows again: ${s.id} !== ${first}`);
    // Pick the second relay by clicking its option, then the stronghold by clicking its spot on the map.
    await buttons.nth(2).click();
    await page.waitForTimeout(1500);
    s = await read();
    const third = s.spawnAt;
    if (!third || s.id !== third || s.on !== String(third) || !/ 2$/.test(s.label) || !gold(s.px)) throw new Error(`the picked relay should be marked: ${JSON.stringify(s)}`);
    await page.screenshot({ path: path.join(out, `deploy-map-${tag}-picked.png`) });
    const px = await page.evaluate(() => {
      const dm = window.starfall.game.hud.deployMap, v = dm.view, p = dm.point(dm.points[0].id);
      const dx = p.x - v.cx, dz = p.z - v.cz, lx = dx * v.cos - dz * v.sin, lz = dx * v.sin + dz * v.cos;
      return [(lx / v.span + 1) / 2, (lz / v.span + 1) / 2];
    });
    if (px[0] > 0.05 && px[0] < 0.95 && px[1] > 0.05 && px[1] < 0.95) {
      await page.locator('.dm-canvas').click({ position: { x: px[0] * s.box.w, y: px[1] * s.box.w } });
      await page.waitForTimeout(600);
      s = await read();
      if (s.spawnAt !== first) throw new Error(`clicking the stronghold on the map should pick it: ${JSON.stringify({ spawnAt: s.spawnAt, first })}`);
    }
    // Deploy at the second relay: the marker is gone and the soldier stands there.
    await buttons.nth(2).click();
    await page.waitForTimeout(300);
    const target = await page.evaluate(() => { const hud = window.starfall.game.hud, p = hud.deployMap.point(hud.spawnAt); return { x: p.x, z: p.z }; });
    await page.keyboard.press('Space');
    await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 4; i++) m.tick(0.05); });
    await fastForward(page, 20);
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => { const g = window.starfall.game, hud = g.hud, me = g.net.match.players.get(g.myId); return { mode: g.mode, state: hud.deployMap.state(), sheet: document.getElementById('respawn').hidden, canvas: !!document.querySelector('.dm-canvas'), pos: me ? { x: me.pos.x, z: me.pos.z } : null }; });
    console.log(`    ${tag} after:`, JSON.stringify({ mode: after.mode, active: after.state.active, deploy: after.state.deploy, minimap: after.state.minimap, sheet: after.sheet, pos: after.pos, target }));
    if (after.mode === 'dead' || !after.sheet || after.canvas || after.state.active || after.state.deploy || after.state.minimap) throw new Error(`the marker should be cleared after deploying: ${JSON.stringify(after)}`);
    const dist = Math.hypot(after.pos.x - target.x, after.pos.z - target.z);
    if (dist > 80) throw new Error(`the soldier should appear at the chosen relay, but is ${Math.round(dist)} m from it`);
  };
  await scenario(browser, 'deploy-map', (page) => deployMapCheck(page, 'desktop'));
  await scenario(browser, 'deploy-map-phone', (page) => deployMapCheck(page, 'phone'), { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  // U.2 Loadout: each weapon card names its special attacks, and the detail panel gives cost, cooldown, cast, range and what
  // the race x profession pairing changes; hover or focus (desktop) and the info button (touch) choose the weapon explained.
  const loadoutSpecialsCheck = async (page, tag) => {
    await startSolo(page, DEADEYE);
    await page.locator('#respawn-body .shop').first().scrollIntoViewIfNeeded();
    const cards = await page.evaluate(() => [...document.querySelectorAll('#respawn-body .cell')].map((c) => ({ name: c.querySelector('b')?.textContent, spec: c.querySelector('small.spec')?.textContent, info: !!c.querySelector('.info'), title: c.querySelector('.item')?.title?.length || 0 })));
    console.log(`    ${tag} cards:`, JSON.stringify(cards));
    if (cards.length < 9) throw new Error(`expected 3 units, the guns and the extras as cards, got ${cards.length}`);
    for (const c of cards) if (!c.spec || !c.info || !c.title) throw new Error(`card without its special-attack line, info button or tooltip: ${JSON.stringify(c)}`);
    if (!cards.some((c) => /Burst Volley, Suppress/.test(c.spec))) throw new Error('the carbine card should name its specials');
    const rec = await page.evaluate(() => { const r = window.starfall.game.actionBar.records; return { point: r['scatter.pointblank'].cooldown, concuss: r['scatter.concuss'].cooldown, aimed: r['rail.aimed'].cast }; });
    const detail = page.locator('.spec-detail');
    const card = (name) => page.locator('#respawn-body .cell', { hasText: name });
    const explain = async (name) => {
      if (tag === 'desktop') await card(name).hover(); else await card(name).locator('.info').tap();
      await page.waitForTimeout(300);
      return detail.textContent();
    };
    await shopTab(page, 'primary', '#respawn'); // the guns are in their own tab
    await page.waitForTimeout(200);
    let text = await explain('Scattergun');
    console.log(`    ${tag} scatter:`, JSON.stringify(text));
    for (const want of ['Scattergun: special attacks', 'Point Blank', 'Concussive Blast', `Cooldown: ${rec.point} s`, `Cooldown: ${rec.concuss} s`, 'Cost: 1 round', 'Cast: instant', 'Range:', 'Your pairing:']) if (!text.includes(want)) throw new Error(`the Scattergun explanation lacks "${want}": ${text}`);
    await detail.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(out, `loadout-specials-${tag}.png`) });
    const box = await page.evaluate(() => { const r = document.querySelector('.spec-detail').getBoundingClientRect(); return { l: r.left, r: r.right, vw: innerWidth }; });
    if (box.l < -1 || box.r > box.vw + 1) throw new Error(`the explanation overflows the screen: ${JSON.stringify(box)}`);
    text = await explain('Rail Lance'); // a cast with a break rule
    if (!text.includes(`Cast: ${rec.aimed} s (`) || !/breaks/.test(text)) throw new Error(`Aimed Shot should explain its cast: ${text}`);
    await shopTab(page, 'unit', '#respawn'); // the race's three units: one weapon and one style each
    await page.waitForTimeout(200);
    const units = await page.locator('#respawn-body .shop.units .cell').allTextContents();
    if (units.length !== 3 || !['Quick', 'Steady', 'Crushing'].every((s, i) => units[i].includes(s))) throw new Error(`expected three units, quick to crushing: ${JSON.stringify(units)}`);
    await page.screenshot({ path: path.join(out, `loadout-units-${tag}.png`) });
    if (tag === 'desktop') await page.locator('#respawn-body .shop.units .cell').nth(2).hover(); else await page.locator('#respawn-body .shop.units .cell').nth(2).locator('.info').tap();
    await page.waitForTimeout(300);
    text = await detail.textContent();
    if (!/Lunge/.test(text) || !/Stagger/.test(text) || !/breaks a guard/.test(text)) throw new Error(`the top unit's explanation lacks its strikes: ${text}`);
    await shopTab(page, 'extras', '#respawn'); // the extras are in their own tab
    await page.waitForTimeout(200);
    text = await explain('Frag Grenade'); // an extra
    if (!/Throw Grenade/.test(text) || !/1 grenade/.test(text)) throw new Error(`the grenade explanation lacks Throw Grenade: ${text}`);
    if (!/Your pairing: \w+ \w+/.test(text)) throw new Error(`no pairing line: ${text}`);
  };
  await scenario(browser, 'loadout-specials', (page) => loadoutSpecialsCheck(page, 'desktop'));
  await scenario(browser, 'loadout-specials-phone', (page) => loadoutSpecialsCheck(page, 'phone'), { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  // U.2 Stronghold services: the buttons are a header that stays put. On a desktop the whole screen fits with no scroll bar (the
  // weapon pickers are two tabs); on a phone the weapon list scrolls under the header and the buttons do not move.
  const servicesStickyCheck = async (page, tag) => {
    await startSolo(page);
    await deployKey(page);
    await fastForward(page, 6);
    // a deploy key pressed during the respawn wait is queued; press it again if the soldier is somehow still down
    if (!(await page.evaluate(() => { const g = window.starfall.game; return !!g.net.match.players.get(g.myId)?.alive; }))) { await page.keyboard.press('Space'); await fastForward(page, 2); }
    await page.waitForFunction(() => { const g = window.starfall.game; return !!g.net.match.players.get(g.myId)?.alive && g.mode !== 'dead'; }, null, { timeout: 15000 });
    await page.evaluate(() => window.starfall.game.net.send({ t: 'svc', on: true }));
    await page.waitForTimeout(800);
    if (!(await page.locator('.svc-panel:not([hidden]) .svc-actions').count())) throw new Error('the services screen did not open');
    const measure = () => page.evaluate(() => {
      const p = document.querySelector('.svc-panel').getBoundingClientRect(), sc = document.querySelector('.svc-scroll');
      const btns = [...document.querySelectorAll('.svc-actions button')].map((b) => { const r = b.getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), r: Math.round(r.right), text: b.textContent }; });
      return { panel: { t: Math.round(p.top), b: Math.round(p.bottom), l: Math.round(p.left), r: Math.round(p.right) }, scrollTop: sc.scrollTop, scrollMax: sc.scrollHeight - sc.clientHeight, btns, vw: innerWidth, vh: innerHeight };
    });
    const before = await measure();
    console.log(`    ${tag} before:`, JSON.stringify(before));
    if (before.btns.length < 3) throw new Error(`expected apply, gear and close buttons: ${JSON.stringify(before.btns)}`);
    if (tag === 'desktop') {
      if (before.scrollMax > 0) throw new Error(`the services screen should fit without scrolling: ${before.scrollMax} px over`);
      if (before.panel.t < 0 || before.panel.b > before.vh || before.panel.l < 0 || before.panel.r > before.vw) throw new Error(`the services screen is off the screen: ${JSON.stringify(before)}`);
      for (const tab of ['extras', 'unit', 'primary']) {
        await shopTab(page, tab, '.svc-panel');
        await page.waitForTimeout(200);
        const m = await measure();
        if (m.scrollMax > 0) throw new Error(`the ${tab} tab of the services screen scrolls: ${m.scrollMax} px over`);
        if (JSON.stringify(m.panel) !== JSON.stringify(before.panel)) throw new Error(`the services screen changed size with the ${tab} tab: ${JSON.stringify(before.panel)} -> ${JSON.stringify(m.panel)}`);
      }
      await page.screenshot({ path: path.join(out, `services-sticky-${tag}-top.png`) });
      await page.locator('.svc-actions button', { hasText: 'Close' }).click();
      await page.waitForTimeout(400);
      if (await page.locator('.svc-panel:not([hidden])').count()) throw new Error('the Close button did not close the services screen');
      return;
    }
    if (before.scrollMax <= 0) throw new Error('the weapon list should be taller than its area, so the test can scroll it');
    await page.screenshot({ path: path.join(out, `services-sticky-${tag}-top.png`) });
    await page.evaluate(() => { document.querySelector('.svc-scroll').scrollTop = 9999; });
    await page.waitForTimeout(200);
    const after = await measure();
    console.log(`    ${tag} after:`, JSON.stringify(after));
    if (after.scrollTop <= 0) throw new Error('the list did not scroll');
    for (const [i, b] of after.btns.entries()) {
      const o = before.btns[i];
      if (b.t !== o.t || b.b !== o.b) throw new Error(`button "${b.text}" moved when the list scrolled: ${o.t} -> ${b.t}`);
      if (b.t < after.panel.t || b.b > after.panel.b || b.l < 0 || b.r > after.vw || b.t < 0 || b.b > after.vh) throw new Error(`button "${b.text}" is not fully visible: ${JSON.stringify(b)} in ${JSON.stringify(after.panel)} / ${after.vw}x${after.vh}`);
    }
    await page.screenshot({ path: path.join(out, `services-sticky-${tag}-scrolled.png`) });
    // The buttons still work with the list scrolled: close it.
    await page.locator('.svc-actions button', { hasText: 'Close' }).click();
    await page.waitForTimeout(400);
    if (await page.locator('.svc-panel:not([hidden])').count()) throw new Error('the Close button did not close the services screen');
  };
  await scenario(browser, 'services-sticky', (page) => servicesStickyCheck(page, 'desktop'));
  await scenario(browser, 'services-sticky-phone', (page) => servicesStickyCheck(page, 'phone'), { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  // The title menu, the deploy sheet and the gear window fit a 1280 x 720 screen without a scroll bar, in every tab, and keep
  // their size when you switch tabs (the services screen is checked by services-sticky).
  await scenario(browser, 'no-scroll', async (page) => {
    // Elements that would show a scroll bar: content taller than the box (2 px slack) in a box that scrolls or clips.
    const overflowing = (root) => page.evaluate((sel) => [...document.querySelectorAll(`${sel}, ${sel} *`)].filter((e) => {
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height || e.closest('.ui-tab-pane[hidden]')) return false;
      const cs = getComputedStyle(e);
      if (cs.webkitLineClamp && cs.webkitLineClamp !== 'none') return false; // a deliberately clamped blurb (full text in its tooltip)
      return /(auto|scroll|hidden)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 2 && e.clientHeight > 40;
    }).map((e) => `${e.tagName.toLowerCase()}#${e.id}.${[...e.classList].join('.')} ${e.scrollHeight}/${e.clientHeight}`), root);
    const box = (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), r: Math.round(r.right), vw: innerWidth, vh: innerHeight }; }, sel);
    const inView = (b, what) => { if (b.t < 0 || b.l < 0 || b.b > b.vh || b.r > b.vw) throw new Error(`${what} is off the screen: ${JSON.stringify(b)}`); };
    const tabsFit = async (root, tabSel, what) => {
      let first = null;
      for (const id of await page.evaluate((s) => [...document.querySelectorAll(s)].map((b) => b.dataset.tab), tabSel)) {
        await page.click(`${tabSel}[data-tab="${id}"]`);
        await page.waitForTimeout(250);
        const bad = await overflowing(root);
        if (bad.length) throw new Error(`${what}, ${id} tab, needs a scroll bar: ${bad.join(', ')}`);
        const b = await box(root);
        inView(b, `${what} (${id} tab)`);
        if (first && (b.t !== first.t || b.b !== first.b)) throw new Error(`${what} changed size with the ${id} tab: ${JSON.stringify(first)} -> ${JSON.stringify(b)}`);
        first ??= b;
        await page.screenshot({ path: path.join(out, `no-scroll-${what.replace(/\W+/g, '-')}-${id}.png`) });
      }
    };
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(base);
    await page.waitForSelector('#prof-picker .prof-card', { state: 'attached', timeout: 30000 });
    await page.waitForTimeout(500);
    await menuView(page, 'soldier');
    await tabsFit('#menu .panel', '#menu-tabs .ui-tab', 'menu');
    await menuView(page, 'play');
    await page.waitForTimeout(250);
    const front = await overflowing('#menu .panel');
    if (front.length) throw new Error(`the Play page needs a scroll bar: ${front.join(', ')}`);
    await page.goto(`${base}/?solo`);
    await page.waitForSelector('#respawn:not([hidden]) .shop', { timeout: 60000 });
    await page.evaluate(() => { // the most crowded deploy sheet a match usually has: five Field Relays beside the War Hall
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId), s = m.teams[me.team].stronghold, dir = s.x > 0 ? -1 : 1;
      for (const [dx, dz] of [[110, 0], [60, 120], [150, -80], [200, 60], [90, -140]]) m.addStructure(me.team, 'beacon', s.x + dir * dx, s.z + dz, 0, 1);
    });
    await page.waitForFunction(() => document.querySelectorAll('#respawn .spawns .item').length >= 6, null, { timeout: 10000 });
    await tabsFit('#respawn', '#respawn .shop-tabs .ui-tab', 'deploy sheet');
    await deployKey(page);
    await fastForward(page, 5);
    await page.keyboard.press('KeyI');
    await page.waitForSelector('.gw-panel .gw-tabs', { timeout: 60000 }); // without a GPU and beside two other workers it can take more than 10 s
    await tabsFit('.gw-panel', '.gw-panel .gw-tabs .ui-tab', 'gear window');
  });

  // N.9 Recall Beacon: the loadout entry on the respawn screen, buying it, the hotbar action, the channel bar and the arrival.
  await scenario(browser, 'recall-beacon', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    await page.evaluate(() => { const g = window.starfall.game, m = g.net.match; m.teams[g.team].tech.add('nanolab'); m.players.get(g.myId).credits = 900; });
    await page.waitForSelector('button[data-recall]', { timeout: 15000 }).catch(() => {}); // the window redraws on a timer: wait for it instead of a fixed 600 ms (the old flake under load)
    const btn = page.locator('button[data-recall]');
    if ((await btn.count()) !== 1) throw new Error('the Recall Beacon entry is missing from the loadout window');
    await shopTab(page, 'extras', '#respawn'); // consumables are on the Extras tab
    await btn.click(); // locked at first (no Nano Lab yet): a toast
    await page.evaluate(() => { const g = window.starfall.game, m = g.net.match; m.teams[g.team].tech.add('nanolab'); g.hud.respawnKey = ''; });
    await page.waitForTimeout(400);
    await page.locator('button[data-recall]').click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(out, 'recall-loadout.png') });
    // The match recomputes tech from the built structures, so give the team its Nano Lab again just before the spawn.
    await page.evaluate(() => { const g = window.starfall.game, m = g.net.match; m.teams[g.team].tech.add('nanolab'); m.players.get(g.myId).credits = 900; });
    await page.keyboard.press('Space');
    await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 2; i++) m.tick(0.05); });
    await fastForward(page, 30);
    // The match recomputes tech from the built structures at any tick, so buy in one step: tech, credits and the want together (the soldier is at its stronghold, which buys at once).
    // The message is read on a later tick, and the tech may be recomputed before it: ask again until it is bought.
    for (let k = 0; k < 8; k++) {
      if (await page.evaluate(() => { const g = window.starfall.game, m = g.net.match; return m.recall.n(m.players.get(g.myId)) === 1; })) break;
      await page.evaluate(() => { const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId); if (me?.alive) { m.teams[me.team].tech.add('nanolab'); me.credits = 900; g.net.send({ t: 'recall', op: 'want', on: true }); } });
      await page.waitForTimeout(400);
    }
    await page.waitForTimeout(800); // the action list and the bar follow the buy a moment later
    const pre = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      if (!me?.alive) throw new Error('the soldier did not deploy');
      const s = m.teams[me.team].stronghold;
      const n = m.recall.n(me);
      // 140 m from the stronghold, nobody hurt us: out of combat.
      me.pos.x = s.x + 140; me.pos.z = s.z; me.pos.y = m.terrain.heightAt(me.pos.x, me.pos.z) + 0.2; me.lastHurt = -99;
      for (const q of m.players.values()) if (q.team !== me.team) { q.hp = q.maxHp; }
      return { n, actions: g.actionBar.server.has('item.recall'), slot: Object.entries(g.actionBar.layout).find(([, id]) => id === 'item.recall')?.[0] ?? null, carried: g.systems.find((x) => x.id === 'recall').state.n };
    });
    console.log('    before:', JSON.stringify(pre));
    if (pre.n !== 1 || !pre.actions || pre.carried !== 1 || !pre.slot) throw new Error(`the beacon was not bought or listed on the action bar: ${JSON.stringify(pre)}`);
    await page.evaluate(() => window.starfall.game.net.send({ t: 'action', id: 'item.recall' }));
    await page.waitForTimeout(300);
    await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 40; i++) m.tick(0.05); });
    await page.waitForTimeout(600);
    const mid = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      return { channeling: m.recall.channeling(me), bar: !g.actionBar.castEl.hidden, fx: g.systems.find((x) => x.id === 'recall').state.channels };
    });
    console.log('    channel:', JSON.stringify(mid));
    if (!mid.channeling || !mid.bar) throw new Error(`the channel or its cast bar did not start: ${JSON.stringify(mid)}`);
    await page.screenshot({ path: path.join(out, 'recall-channel.png') });
    await fastForward(page, 6);
    await page.waitForTimeout(500);
    const post = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId), s = m.teams[me.team].stronghold;
      return { dist: Math.round(Math.hypot(me.pos.x - s.x, me.pos.z - s.z)), n: m.recall.n(me), channeling: m.recall.channeling(me) };
    });
    console.log('    after:', JSON.stringify(post));
    if (post.channeling || post.n !== 0 || post.dist > 40) throw new Error(`the recall did not bring the soldier home: ${JSON.stringify(post)}`);
    await page.screenshot({ path: path.join(out, 'recall-arrival.png') });
  });

  // N.6a gathering: ore seams on the map, the prompt at one, the E key starts the gather channel, the carry bar, a full pack
  // (slow, no sprint), and delivery at the stronghold paying the team's flux.
  await scenario(browser, 'gathering', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo&nofog`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 2; i++) m.tick(0.05); });
    await fastForward(page, 30);
    const at = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      if (!me?.alive) throw new Error('the soldier did not deploy');
      const seam = m.gathering.seams.find((s) => s.side === me.team && s.kind === 'safe');
      me.pos.x = seam.x; me.pos.z = seam.z; me.pos.y = m.terrain.heightAt(seam.x, seam.z) + 0.2; me.lastHurt = -99;
      g.soldier.pos.set(seam.x, me.pos.y, seam.z);
      for (const q of m.players.values()) if (q.team !== me.team) { q.hp = q.maxHp; q.pos.x = -seam.x; q.pos.z = -seam.z; }
      return { id: seam.id, seams: m.gathering.seams.length, client: g.systems.find((x) => x.id === 'gathering').state.seams };
    });
    console.log('    at the seam:', JSON.stringify(at));
    if (at.client !== at.seams || at.seams < 8) throw new Error(`the client does not know the seams: ${JSON.stringify(at)}`);
    await page.waitForTimeout(700);
    const prompt = await page.evaluate(() => { const v = window.starfall.game.systems.find((x) => x.id === 'gathering'); return { ...v.state, text: document.querySelector('.gth-prompt')?.textContent }; });
    console.log('    prompt:', JSON.stringify(prompt));
    if (!prompt.prompt) throw new Error(`no gather prompt at the seam: ${JSON.stringify(prompt)}`);
    await page.screenshot({ path: path.join(out, 'gathering-prompt.png') });
    await page.keyboard.press('KeyE');
    // the channel lasts a few seconds: look as soon as it shows
    await page.waitForFunction(() => { const g = window.starfall.game, m = g.net.match; return m.actions.casting(m.players.get(g.myId)) && !g.actionBar.castEl.hidden; }, null, { timeout: 10000 }).catch(() => {});
    const mid = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      return { cast: !!m.actions.casting(me), bar: !g.actionBar.castEl.hidden, carry: m.gathering.carryOf(me) };
    });
    console.log('    channel:', JSON.stringify(mid));
    if (!mid.cast || !mid.bar) throw new Error(`the gather channel or its cast bar did not start: ${JSON.stringify(mid)}`);
    // the work shows on the soldier: the pick is in the own hands (systems/work.js)
    await page.waitForFunction(() => { const g = window.starfall.game, T = g.soldier.viewModel.tool; return !!T?.visible && g.systems.find((x) => x.id === 'work').state.some((j) => j.id === g.myId && j.kind === 'mine'); }, null, { timeout: 6000 })
      .catch(() => { throw new Error('no pick in the hands while gathering'); });
    await page.screenshot({ path: path.join(out, 'gathering-pick.png') });
    await fastForward(page, 4.5);
    await page.waitForTimeout(500);
    const got = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      return { carry: m.gathering.carryOf(me), client: g.systems.find((x) => x.id === 'gathering').state.carry, bar: !document.querySelector('.gth-carry').hidden };
    });
    console.log('    gathered:', JSON.stringify(got));
    if (got.carry < 20 || got.client !== got.carry || !got.bar) throw new Error(`the load did not arrive: ${JSON.stringify(got)}`);
    await page.screenshot({ path: path.join(out, 'gathering-carry.png') });
    // A full pack: slowed, no sprint (server and the client's gate).
    const full = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      m.gathering.setCarry(me, 100);
      return { speed: m.statsOf(me).speed, sprint: m.reduce('canSprint', true, me) };
    });
    await page.waitForTimeout(700);
    const gate = await page.evaluate(() => { const g = window.starfall.game; return { carryFull: g.carryFull, stepped: g.stamina.step(0.05, true, 5), stats: g.stats?.speed }; });
    console.log('    full:', JSON.stringify({ ...full, ...gate }));
    if (!(full.speed < 0.9) || full.sprint !== false || !gate.carryFull || gate.stepped !== false) throw new Error(`a full pack is not slowed or can sprint: ${JSON.stringify({ full, gate })}`);
    await page.screenshot({ path: path.join(out, 'gathering-full.png') });
    // Delivery at the stronghold.
    const before = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId), s = m.teams[me.team].stronghold;
      me.pos.x = s.x + 15 + 4; me.pos.z = s.z; me.pos.y = m.terrain.heightAt(me.pos.x, me.pos.z) + 0.2;
      return m.teams[me.team].flux;
    });
    await fastForward(page, 0.5);
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      return { flux: m.teams[me.team].flux, carry: m.gathering.carryOf(me), delivered: m.gathering.stats.delivered };
    });
    console.log('    delivered:', JSON.stringify({ before, ...after }));
    if (after.carry !== 0 || after.delivered < 100) throw new Error(`the load was not delivered: ${JSON.stringify({ before, after })}`);
    // A bigger ore pack, bought at the stronghold services with credits.
    await page.evaluate(() => { const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId); me.credits = 600; me.lastHurt = -99; g.soldier.pos.set(me.pos.x, me.pos.y, me.pos.z); });
    await page.waitForTimeout(1200);
    await page.keyboard.press('KeyE');
    await page.waitForSelector('.svc-buy-pack:not([disabled])', { timeout: 15000 });
    await page.screenshot({ path: path.join(out, 'gathering-pack.png') });
    await page.evaluate(() => document.querySelector('.svc-buy-pack').click());
    await page.waitForFunction(() => window.starfall.game.systems.find((x) => x.id === 'gathering').state.cap === 150, null, { timeout: 10000 });
    await page.keyboard.press('Escape');
    // A depot set up by the soldier beside a far seam.
    await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      const home = m.teams[me.team].stronghold, far = (s) => Math.hypot(s.x - home.x, s.z - home.z);
      const seam = m.gathering.seams.filter((s) => s.side === me.team && s.kind === 'flank').sort((a, b) => far(b) - far(a))[0];
      me.pos.x = seam.x + 3; me.pos.z = seam.z; me.pos.y = m.terrain.heightAt(me.pos.x, me.pos.z) + 0.2; me.credits = 600;
      g.soldier.pos.set(me.pos.x, me.pos.y, me.pos.z);
    });
    await fastForward(page, 1);
    await page.waitForSelector('.gth-depot', { timeout: 15000 });
    await page.screenshot({ path: path.join(out, 'gathering-depot.png') });
    await page.keyboard.press('Alt+KeyB');
    await page.waitForTimeout(500);
    await fastForward(page, 4);
    await page.waitForTimeout(500);
    const depot = await page.evaluate(() => { const g = window.starfall.game, m = g.net.match; return { placed: m.soldierDepot.stats.placed, credits: Math.floor(m.players.get(g.myId).credits), seen: [...g.structures.values()].some((s) => s.data.type === 'depot' && s.data.team === g.team) }; });
    console.log('    depot:', JSON.stringify(depot));
    if (depot.placed < 1 || !depot.seen) throw new Error(`the depot site was not set up: ${JSON.stringify(depot)}`);
    await page.screenshot({ path: path.join(out, 'gathering-depot-site.png') });
  });

  // §17.21 war room: the commander opens production at the Machine Works, trains and orders units with the mouse, sees a starfall and calls an
  // assault at a forward relay; the advisor, production card, unit list and assault chip are on screen.
  // §17.26 to §17.29: the lodestone and the wiretap as a soldier, then the feint, the false order and the Last Stand as the commander.
  await scenario(browser, 'gambits', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 0, size: 3, nolock: true });
    await page.goto(`${base}/?solo&nofog`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 2; i++) m.tick(0.05); });
    await fastForward(page, 20);
    const sys = (id) => page.evaluate((k) => window.starfall.game.systems.find((x) => x.id === k).state, id);
    const need = (ok, what, v) => { if (!ok) throw new Error(`${what}: ${JSON.stringify(v)}`); };
    /** Puts my soldier at (x, z), looking at (lx, lz), and keeps everybody else far away. */
    const stand = (x, z, lx, lz) => page.evaluate(([x, z, lx, lz]) => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId), y = m.terrain.heightAt(x, z) + 0.1;
      if (!me.alive) m.spawn(me);
      me.hp = me.maxHp = 5000; me.lastHurt = -99;
      Object.assign(me.pos, { x, y, z }); g.soldier.pos.set(x, y, z); g.soldier.vel.set(0, 0, 0);
      g.soldier.yaw = me.yaw = Math.atan2(-(lx - x), -(lz - z)); g.soldier.pitch = -0.12;
      for (const q of m.players.values()) if (q !== me && q.pos) { q.pos.x = m.map.bases[q.team].x * 1.05; q.pos.z = m.map.bases[q.team].z * 1.05; }
    }, [x, z, lx, lz]);
    // A star is coming and a stone lies in front of me, an enemy turret farther on.
    const spot = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, e = m.teams[1].stronghold, k = (d) => ({ x: e.x * d, z: e.z * d });
      for (let i = 0; i < 4000 && !m.starfall.next; i++) m.tick(0.05);
      const at = k(0.5), gun = m.addStructure(1, 'beacon', k(0.42).x, k(0.42).z, 0, 1);
      m.starfall.next.at = m.time + 22; Object.assign(m.starfall.next.spots[0], k(0.55));
      m.lodestone.add(at.x, at.z);
      return { at, gun: { id: gun.id, x: gun.x, z: gun.z } };
    });
    await stand(spot.at.x + 1.5, spot.at.z, spot.gun.x, spot.gun.z);
    await page.waitForTimeout(900);
    let lode = await sys('lodestone');
    console.log('    lodestone:', JSON.stringify(lode));
    need(/Take/.test(lode.prompt ?? '') && lode.stones.length > 0, 'a prompt at the stone', lode);
    await page.screenshot({ path: path.join(out, 'gambits-stone.png') });
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.starfall.game.systems.find((x) => x.id === 'lodestone').state.heavy, null, { timeout: 15000 });
    await page.waitForTimeout(1500);
    lode = await sys('lodestone');
    need(/Throw/.test(lode.prompt ?? '') && /dragging/.test(lode.chip ?? '') && lode.stones.some((s) => s.star >= 0), 'the star is caught', lode);
    await page.screenshot({ path: path.join(out, 'gambits-carry.png') });
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => !window.starfall.game.systems.find((x) => x.id === 'lodestone').state.heavy, null, { timeout: 15000 });
    await page.evaluate((gun) => { const m = window.starfall.game.net.match, s = m.lodestone.stones().find((q) => q.live); Object.assign(s, { x: gun.x + 4, z: gun.z }); }, spot.gun);
    await page.evaluate((id) => { const g = window.starfall.game, m = g.net.match; for (let i = 0; i < 800 && m.starfall.next; i++) m.tick(0.05); if (m.structures.has(id)) throw new Error('the star should have broken the relay'); }, spot.gun.id);
    // An enemy relay to tap.
    const relay = await page.evaluate(() => { const g = window.starfall.game, m = g.net.match, e = m.teams[1].stronghold, s = m.addStructure(1, 'beacon', e.x * 0.3, e.z * 0.3, 0, 1); return { id: s.id, x: s.x, z: s.z }; });
    await stand(relay.x + 5, relay.z, relay.x, relay.z);
    await page.waitForTimeout(700);
    need(/Tap/.test((await sys('wiretap')).prompt ?? ''), 'a prompt at the relay', await sys('wiretap'));
    await page.keyboard.press('KeyE');
    await page.waitForFunction((id) => window.starfall.game.net.match.wiretap.on(id), relay.id, { timeout: 25000 });
    await page.evaluate(() => { const m = window.starfall.game.net.match, b = m.teams[0].stronghold; m.setOrder(1, { kind: 'attack', x: b.x * 0.8, z: b.z * 0.8, sid: null }); });
    await fastForward(page, 10);
    await page.waitForTimeout(600);
    const tap = await sys('wiretap');
    console.log('    wiretap:', JSON.stringify(tap));
    need(tap.mine.length === 1 && tap.panel && tap.lines.length > 0 && tap.boxes === 1, 'their orders come in', tap);
    await page.screenshot({ path: path.join(out, 'gambits-wiretap.png') });

    // §17.30: a brood gland to take, an enemy building to smear it on, and the raid that follows.
    await stand(relay.x + 30, relay.z, relay.x, relay.z);
    await page.evaluate(([x, z]) => { const m = window.starfall.game.net.match; m.scent.add(x, z); }, [relay.x + 29, relay.z]);
    await page.waitForTimeout(700);
    need(/gland/.test((await sys('scent')).prompt ?? ''), 'a prompt at the gland', await sys('scent'));
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => { const s = window.starfall.game.systems.find((x) => x.id === 'scent').state; return s.glands.some((g) => g.held === window.starfall.game.myId); }, null, { timeout: 15000 });
    const hut = await page.evaluate(([x, z]) => { const m = window.starfall.game.net.match, s = m.addStructure(1, 'depot', x, z, 0, 1); return { id: s.id, x: s.x, z: s.z }; }, [relay.x + 60, relay.z]);
    await stand(hut.x - 5.4, hut.z, hut.x, hut.z);
    await page.waitForTimeout(700);
    need(/Smear/.test((await sys('scent')).prompt ?? ''), 'a prompt at the building', await sys('scent'));
    await page.keyboard.press('KeyE');
    await page.waitForFunction((id) => window.starfall.game.net.match.scent.marks().some((k) => k.sid === id), hut.id, { timeout: 20000 });
    await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 20000 && !(m.escalation.raidAt - m.time < 20); i++) { if (!m.scent.marks().length) { m.scent.add(0, 0); break; } m.tick(0.05); } });
    await stand(hut.x - 16, hut.z, hut.x, hut.z);
    await page.waitForTimeout(1200);
    const reek = await sys('scent');
    console.log('    scent:', JSON.stringify(reek));
    // the enemy's bots may have smeared a building of ours meanwhile: then it splits up
    need(reek.marks.some(([sid, by]) => sid === hut.id && by === 0) && reek.raid?.to[1] === 1 && /for the enemy|for both sides/.test(reek.chip ?? ''), 'the raid is announced', reek);
    await page.screenshot({ path: path.join(out, 'gambits-scent.png') });

    // The commander's side.
    await page.goto(base);
    await setPrefs(page, { role: 'commander', team: 0, size: 3 });
    await page.goto(`${base}/?solo&nofog`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    await fastForward(page, 5);
    const own = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, b = m.teams[0].stronghold, e = m.teams[1].stronghold, k = (d, s) => [b.x + (e.x - b.x) * d - s, b.z + (e.z - b.z) * d + s];
      m.teams[0].flux = 3000;
      const who = [...m.players.values()].filter((p) => p.team === 0 && p.role === 'soldier');
      for (let i = 0; i < 4; i++) m.feint.record(0, { pts: Array.from({ length: 60 }, (_, j) => [...k(0.35 + j * 0.005, i * 6), m.map.bases[0].facing + Math.PI]), race: who[i % who.length].race, unit: 1 + i % 3, pid: who[i % who.length].id, weapon: ['blade', 'carbine', 'breaker', 'arcblade'][i] });
      const r = m.addStructure(0, 'beacon', ...k(0.2, 0), 0, 1);
      m.addStructure(0, 'sentry', ...k(0.07, 0), 0, 1); m.addStructure(0, 'sentry', ...k(0.07, 9), 0, 1);
      return { sid: r.id, see: k(0.42, 10) };
    });
    await page.keyboard.press('KeyJ');
    await fastForward(page, 14);
    await page.evaluate(([x, z]) => { const g = window.starfall.game; g.commanderCtl.height = 45; g.commanderCtl.focus(x, z); }, own.see);
    await page.waitForTimeout(900);
    const fnt = await sys('feint');
    console.log('    feint:', JSON.stringify(fnt));
    need(fnt.on && fnt.echoes.length >= 3 && fnt.echoes.every((e) => e.holo) && fnt.button, 'J should send the Echoes', fnt);
    await page.screenshot({ path: path.join(out, 'gambits-echoes.png') });
    // A tap on my relay that my people have found: the False order button, then a click on the ground.
    await page.evaluate((sid) => {
      const g = window.starfall.game, m = g.net.match, s = m.structures.get(sid), foe = [...m.players.values()].find((p) => p.team === 1 && p.role === 'soldier'), me = [...m.players.values()].find((p) => p.team === 0 && p.role === 'soldier');
      for (const p of [foe, me]) { if (!p.alive) m.spawn(p); p.hp = p.maxHp = 9999; }
      Object.assign(foe.pos, { x: s.x + 4.5, z: s.z }); m.wiretap.plant(foe); foe.pos.x += 80;
      for (let i = 0; i < 40; i++) { Object.assign(me.pos, { x: s.x - 3.6, z: s.z }); m.tick(0.05); }
    }, own.sid);
    await page.waitForTimeout(500);
    let wire = await sys('wiretap');
    need(wire.found.length === 1 && wire.button, 'a False order button', wire);
    await page.keyboard.press('KeyK');
    await page.waitForTimeout(150);
    need((await sys('wiretap')).picking, 'K should ask for a place', await sys('wiretap'));
    const view = page.viewportSize();
    await page.mouse.move(view.width * 0.5, view.height * 0.45);
    await page.waitForTimeout(400);
    await page.mouse.click(view.width * 0.5, view.height * 0.45);
    await page.waitForTimeout(400);
    wire = await page.evaluate(() => ({ lies: window.starfall.game.net.match.wiretap.stats.lies[0], order: window.starfall.game.net.match.teams[0].order }));
    need(wire.lies === 1, 'the click should send the false order', wire);
    // The stronghold is worn down: three cards. They stand for 6 s of match time and the shield for 7, less than a screenshot and a click can
    // take without a GPU: the match is held (manual ticks still run) so that neither runs out under the test.
    await page.evaluate(() => window.starfall.game.net.setPaused(true));
    await page.evaluate(() => { const g = window.starfall.game, m = g.net.match, s = m.teams[0].stronghold; s.hp = s.maxHp * 0.6; m.dirty.add(s.id); m.tick(0.05); g.commanderCtl.height = 70; g.commanderCtl.focus(s.x, s.z); });
    await page.waitForFunction(() => window.starfall.game.systems.find((x) => x.id === 'laststand').state.picker, null, { timeout: 15000 });
    let last = await sys('laststand');
    need(last.picker, 'the Last Stand cards', last);
    await page.screenshot({ path: path.join(out, 'gambits-laststand.png') });
    await page.locator('.gmb-stand [data-stand="reserves"]').click();
    await page.waitForTimeout(700);
    last = await sys('laststand');
    console.log('    last stand:', JSON.stringify(last));
    need(!last.picker && last.gone[0].includes('reserves') && last.domes[0] && last.chip, 'the shield should be up', last);
    await page.screenshot({ path: path.join(out, 'gambits-shield.png') });
    await page.evaluate(() => window.starfall.game.net.setPaused(false));
  });

  await scenario(browser, 'war-room', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'commander', team: 0, size: 3 });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(2500);
    await fastForward(page, 5);
    const sys = (id) => page.evaluate((k) => window.starfall.game.systems.find((x) => x.id === k).state, id);
    const advisor = await sys('advisor');
    console.log('    advisor:', JSON.stringify(advisor));
    if (!(await page.locator('.wr-advisor .wr-tip').first().isVisible()) || !advisor.tips?.length || advisor.phase !== 'economy') throw new Error(`the advisor should speak at the start: ${JSON.stringify(advisor)}`);
    const works = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, b = m.teams[g.team].stronghold, e = m.teams[1 - g.team].stronghold, l = Math.hypot(e.x - b.x, e.z - b.z);
      const at = (d, side = 0) => [b.x + (e.x - b.x) / l * d - (e.z - b.z) / l * side, b.z + (e.z - b.z) / l * d + (e.x - b.x) / l * side];
      m.teams[g.team].flux = 3000;
      const s = m.addStructure(g.team, 'works', ...at(42, 6), 0, 1);
      m.addStructure(g.team, 'siege', ...at(-34), 0, 1); m.addStructure(g.team, 'beacon', ...at(170), 0, 1); m.refreshTech(g.team);
      return { id: s.id, x: s.x, z: s.z };
    });
    await fastForward(page, 0.5);
    await page.evaluate((w) => { const g = window.starfall.game; g.commanderCtl.height = 60; g.commanderCtl.focus(w.x, w.z); g.commanderCtl.selected = w.id; }, works);
    await page.waitForTimeout(700);
    for (const job of ['train.warden', 'train.skimmer']) { await page.locator(`.wr-prod [data-job="${job}"]`).click(); await page.waitForTimeout(250); }
    await page.screenshot({ path: path.join(out, 'war-room-production.png') });
    const prod = await sys('production');
    if (prod.q[0]?.[1].length !== 2) throw new Error(`two jobs should be queued: ${JSON.stringify(prod)}`);
    await fastForward(page, 32);
    await page.waitForTimeout(700);
    // Drag a box over the whole view: both units are selected, and nothing else is.
    await page.evaluate(() => { const g = window.starfall.game, u = g.net.match.warband.of(g.team)[0]; g.commanderCtl.height = 70; g.commanderCtl.focus(u.pos.x, u.pos.z); });
    await page.waitForTimeout(400);
    const view = page.viewportSize();
    await page.mouse.move(view.width * 0.4, view.height * 0.2);
    await page.mouse.down();
    await page.mouse.move(view.width * 0.7, view.height * 0.72, { steps: 6 });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(out, 'war-room-box.png') });
    await page.mouse.up();
    let band = await sys('warband');
    console.log('    band:', JSON.stringify(band));
    if (band.mine.length !== 2 || band.selected.length !== 2 || !band.panel) throw new Error(`the drag box should select both units: ${JSON.stringify(band)}`);
    await page.mouse.move(view.width * 0.55, view.height * 0.35);
    await page.waitForTimeout(150);
    await page.mouse.click(view.width * 0.55, view.height * 0.35, { button: 'right' });
    await page.waitForTimeout(300);
    const orders = await page.evaluate(() => { const g = window.starfall.game; return g.net.match.warband.of(g.team).map((u) => u.order?.k ?? null); });
    console.log('    orders:', JSON.stringify(orders));
    if (!orders.every((k) => k === 'advance' || k === 'escort')) throw new Error(`a right-click should order both units: ${JSON.stringify(orders)}`);
    await page.keyboard.press('Alt+1');
    await page.keyboard.press('Escape');
    if ((await sys('warband')).selected.length) throw new Error('Escape should clear the selection');
    await page.keyboard.press('Shift+1');
    if ((await sys('warband')).selected.length !== 2) throw new Error('Shift+1 should recall the group');
    if (await page.evaluate(() => !!window.starfall.game.commanderCtl.placing)) throw new Error('the group keys must not start placing a building');
    await page.waitForTimeout(500);
    // A close look at each kind of unit, both factions side by side.
    await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, u = m.warband.of(g.team)[0], v = g.systems.find((x) => x.id === 'warband');
      const c = m.warband.spawn(g.team, 'crawler', m.teams[g.team].stronghold), p = { x: u.pos.x + 7, z: u.pos.z };
      Object.assign(c.pos, p, { y: m.terrain.heightAt(p.x, p.z) }); c.post = p;
      g.commanderCtl.height = 35; g.commanderCtl.focus(u.pos.x + 3, u.pos.z); void v;
    });
    await fastForward(page, 0.4);
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(out, 'war-room-units.png') });
    // The assault: M calls it at the forward relay.
    await page.keyboard.press('KeyM');
    await fastForward(page, 1);
    await page.waitForTimeout(400);
    const called = await sys('assault');
    console.log('    assault:', JSON.stringify(called));
    if (called.ph !== 1 || !called.chip || !called.ring || !called.button) throw new Error(`M should call an assault: ${JSON.stringify(called)}`);
    await page.evaluate(() => { const g = window.starfall.game, a = g.systems.find((x) => x.id === 'assault').state; g.commanderCtl.height = 120; g.commanderCtl.focus(a.x, a.z); });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(out, 'war-room-assault.png') });
    // The first starfall lands.
    await page.evaluate(() => { const g = window.starfall.game, m = g.net.match; for (let i = 0; i < 4000 && !m.starfall.next; i++) m.tick(0.05); });
    await page.waitForTimeout(500);
    const warn = await sys('starfall');
    if (!warn.warn) throw new Error(`a starfall should be announced: ${JSON.stringify(warn)}`);
    await fastForward(page, warn.warn.in + 1);
    await page.waitForTimeout(2200);
    const fall = await sys('starfall');
    console.log('    starfall:', JSON.stringify(fall));
    if (fall.rocks.length !== 2) throw new Error(`two rocks should be on the ground: ${JSON.stringify(fall)}`);
    await page.evaluate((r) => { const g = window.starfall.game; g.commanderCtl.height = 45; g.commanderCtl.focus(r.x, r.z); }, fall.rocks[0]);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(out, 'war-room-starfall.png') });
  });

  // N.6b workers: the commander hires Haulers from the build bar, selects one by clicking, right-clicks a seam to send it gathering,
  // and the team is paid for what it delivers; the panel and the minimap show them.
  await scenario(browser, 'workers', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'commander', team: 1, size: 3 });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    await fastForward(page, 5);
    const btn = page.locator('#cmd-build .wk-hire');
    if ((await btn.count()) !== 1) throw new Error('there is no Hire button in the commander build bar');
    await page.evaluate(() => { const g = window.starfall.game; g.net.match.teams[g.team].flux = 900; });
    await page.waitForTimeout(400);
    await btn.click();
    await fastForward(page, 3);
    await btn.click();
    await fastForward(page, 1);
    await page.waitForTimeout(700);
    const hired = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, v = g.systems.find((x) => x.id === 'workers');
      const b = g.commanderCtl.target, s = m.teams[g.team].stronghold;
      g.commanderCtl.focus(s.x, s.z);
      return { server: m.workers.count(g.team), client: v.state, panel: document.querySelector('.wk-panel')?.textContent };
    });
    console.log('    hired:', JSON.stringify(hired));
    if (hired.server !== 2 || hired.client.mine !== 2 || !hired.client.panel || !hired.client.button) throw new Error(`two workers should be hired and shown: ${JSON.stringify(hired)}`);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(out, 'workers-hired.png') });
    // Click the first worker on screen: it becomes the selection.
    const spot = await page.evaluate(() => {
      const g = window.starfall.game, v = g.systems.find((x) => x.id === 'workers'), e = [...v.debug.ents.values()].find((q) => q.mine && q.show !== false);
      const p = e && g.project(e.x, e.y + 0.9, e.z);
      return p && { x: p.x, y: p.y, num: e.num };
    });
    if (!spot) throw new Error('no own worker is on screen');
    await page.mouse.move(spot.x, spot.y);
    await page.mouse.click(spot.x, spot.y);
    await page.waitForTimeout(300);
    let selected = await page.evaluate(() => window.starfall.game.systems.find((x) => x.id === 'workers').state.selected);
    if (selected.length !== 1) throw new Error(`clicking a worker should select it: ${JSON.stringify(selected)}`);
    // Right-click the nearest safe seam: that worker is ordered to gather there.
    const seam = await page.evaluate(() => {
      // The safe seam with no own soldier close by: a soldier under the cursor takes the right-click (follow), and on a lane map
      // the bots gather ore in the same tight ground.
      const g = window.starfall.game, m = g.net.match;
      const mates = [...m.players.values()].filter((p) => p.team === g.team && p.role === 'soldier' && p.alive);
      const clear = (q) => Math.min(Infinity, ...mates.map((p) => Math.hypot(p.pos.x - q.x, p.pos.z - q.z)));
      const s = m.gathering.seams.filter((q) => q.side === g.team && q.kind === 'safe').sort((a, b) => clear(b) - clear(a))[0];
      g.commanderCtl.focus(s.x, s.z);
      return { id: s.id, x: s.x, z: s.z };
    });
    await page.waitForTimeout(500);
    const at = await page.evaluate((s) => { const p = window.starfall.game.project(s.x, window.starfall.game.terrain.heightAt(s.x, s.z), s.z); return p && { x: p.x, y: p.y }; }, seam);
    await page.mouse.move(at.x, at.y);
    await page.waitForTimeout(150);
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await page.waitForTimeout(300);
    const ordered = await page.evaluate(() => { const g = window.starfall.game, m = g.net.match; return m.workers.of(g.team).map((w) => w.order?.k ?? 'auto'); });
    console.log('    orders:', JSON.stringify(ordered));
    if (ordered.filter((k) => k === 'gather').length !== 1) throw new Error(`exactly the selected worker should be sent to gather: ${JSON.stringify(ordered)}`);
    await fastForward(page, 150);
    await page.waitForTimeout(600);
    const done = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, s = m.workers.stats.byTeam[g.team];
      return { delivered: s.delivered, deliveries: s.deliveries, gathered: s.gathered, states: g.systems.find((x) => x.id === 'workers').state.states, panel: document.querySelector('.wk-panel')?.textContent };
    });
    console.log('    after 150 s:', JSON.stringify(done));
    if (done.deliveries < 2 || done.delivered < 100) throw new Error(`the workers should have delivered ore: ${JSON.stringify(done)}`);
    await page.screenshot({ path: path.join(out, 'workers-working.png') });
    // A close look at one of them (the model, the selection ring).
    await page.evaluate(() => {
      const g = window.starfall.game, v = g.systems.find((x) => x.id === 'workers'), e = [...v.debug.ents.values()].find((q) => q.mine);
      g.commanderCtl.height = 38; g.commanderCtl.focus(e.x, e.z);
    });
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(out, 'workers-closeup.png') });
    await page.locator('#minimap').screenshot({ path: path.join(out, 'workers-minimap.png') });
  });

  // N.6c construction sites: a placed structure is a site that stalls ("Needs a builder") until hired workers build it, the commander's
  // selection box offers Send workers and Cancel site (50% back), and a worker finishes it.
  await scenario(browser, 'construction', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'commander', team: 1, size: 3 });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    await fastForward(page, 5);
    const placed = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match;
      m.teams[g.team].flux = 900;
      const spot = m.teams[g.team].ai.place('sentry');
      g.net.send({ t: 'build', type: 'sentry', x: spot.x, z: spot.z, rot: spot.rot });
      return { spot, opening: [...m.structures.values()].filter((s) => s.team === g.team).map((s) => `${s.type}${s.progress >= 1 ? '' : '*'}`) };
    });
    console.log('    placed:', JSON.stringify(placed));
        if (!placed.opening.includes('extractor') || !placed.opening.includes('sentry')) throw new Error(`the opening base should be pre-built: ${placed.opening}`);
    await fastForward(page, 6);
    await page.evaluate(() => { const g = window.starfall.game, s = [...g.structures.values()].find((q) => q.data.team === g.team && q.data.progress < 1); g.commanderCtl.focus(s.data.x, s.data.z); g.commanderCtl.height = 60; g.commanderCtl.selected = s.data.id; });
    await page.waitForTimeout(3000);
    const stalled = await page.evaluate(() => {
      const g = window.starfall.game, v = g.systems.find((x) => x.id === 'construction'), m = g.net.match;
      return { client: v.state, server: m.construction.sites().map((s) => ({ id: s.id, p: s.progress, stalled: m.construction.stalled(s.id) })), box: document.getElementById('cmd-selected')?.textContent };
    });
    console.log('    stalled:', JSON.stringify(stalled));
    if (stalled.server.length !== 1 || !stalled.server[0].stalled || stalled.server[0].p > 0) throw new Error(`the site should stand stalled at 0%: ${JSON.stringify(stalled.server)}`);
    if (stalled.client.labels !== 1 || !stalled.client.sites.some((r) => r.stall === 1)) throw new Error(`the client should label the stalled site: ${JSON.stringify(stalled.client)}`);
    if (!/Needs a builder/.test(stalled.box) || !/Cancel site/.test(stalled.box) || !/Send workers/.test(stalled.box)) throw new Error(`the selection box should offer the site actions: ${stalled.box}`);
    await page.screenshot({ path: path.join(out, 'construction-stalled.png') });
    // Hire two workers: they help the site by themselves, and the commander can send them with the button as well.
    await page.locator('#cmd-build .wk-hire').click();
    await fastForward(page, 3);
    await page.locator('#cmd-build .wk-hire').click();
    await fastForward(page, 2);
    await page.waitForTimeout(500);
    await page.evaluate(() => [...document.querySelectorAll('#cmd-selected button')].find((b) => /Send workers/.test(b.textContent)).click()); // the selection box is rebuilt every frame: click in one go
    await fastForward(page, 4);
    await page.waitForTimeout(500);
    const working = await page.evaluate(() => {
      const g = window.starfall.game, v = g.systems.find((x) => x.id === 'construction'), m = g.net.match, s = m.construction.sites()[0];
      return { client: v.state, builders: s ? m.construction.builders(s.id) : null, progress: s?.progress ?? 1, orders: m.workers.of(g.team).map((w) => w.order?.k ?? 'auto') };
    });
    console.log('    building:', JSON.stringify(working));
    if (working.progress >= 1) throw new Error('the site finished before the builders were seen working');
    await page.screenshot({ path: path.join(out, 'construction-building.png') });
    await fastForward(page, 50);
    await page.waitForTimeout(500);
    const done = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, st = m.construction.stats;
      const mine = [...m.structures.values()].filter((s) => s.team === g.team && s.type === 'sentry');
      return { finished: st.finished, byWorkers: st.finishedByWorkers, sentries: mine.map((s) => s.progress), labels: g.systems.find((x) => x.id === 'construction').state.labels };
    });
    console.log('    after 50 s:', JSON.stringify(done));
    if (done.byWorkers < 1 || done.sentries.some((p) => p < 1) || done.labels !== 0) throw new Error(`a worker should have finished the site: ${JSON.stringify(done)}`);
    // A second site, cancelled from the selection box: half the price comes back.
    const cancel = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match;
      m.teams[g.team].flux = 600;
      let spot = null, type = null;
      for (type of ['sentry', 'pylon', 'wall', 'armory']) if ((spot = m.teams[g.team].ai.place(type))) break;
      m.workers.order(g.team, null, { k: 'hold' }); // nobody takes it before the click
      g.net.send({ t: 'build', type, x: spot.x, z: spot.z, rot: spot.rot });
      return { flux: 600 };
    });
    await fastForward(page, 1);
    await page.evaluate(() => { const g = window.starfall.game, s = [...g.structures.values()].find((q) => q.data.team === g.team && q.data.progress < 1); g.commanderCtl.focus(s.data.x, s.data.z); g.commanderCtl.selected = s.data.id; });
    await page.waitForTimeout(600);
    const before = await page.evaluate(() => { const g = window.starfall.game; return g.net.match.teams[g.team].flux; });
    await page.evaluate(() => [...document.querySelectorAll('#cmd-selected button')].find((b) => /Cancel site/.test(b.textContent)).click());
    await fastForward(page, 1);
    const after = await page.evaluate(() => { const g = window.starfall.game, m = g.net.match; return { flux: m.teams[g.team].flux, open: m.construction.openSites(g.team).length, cancelled: m.construction.stats.cancelled }; });
    console.log('    cancel:', JSON.stringify({ cancel, before, after }));
    if (after.open !== 0 || after.cancelled !== 1 || after.flux < before + 14) throw new Error(`cancelling should remove the site and refund half: ${JSON.stringify({ before, after })}`);
  });

  // Repairing finished buildings with E: the prompt at a damaged sentry, holding the key repairs it with the welder in the hands; at a damaged
  // stronghold a short press still opens the services and holding the key repairs.
  await scenario(browser, 'repair', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo&nofog`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 2; i++) m.tick(0.05); });
    await fastForward(page, 30);
    const damage = (type) => page.evaluate((type) => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      if (!me?.alive) throw new Error('the soldier did not deploy');
      m.workers.order(me.team, null, { k: 'hold' });
      m.teams[me.team].flux = 900;
      for (const q of m.players.values()) if (q !== me) { q.pos.x = -200; q.pos.z = -200; } // nobody interrupts or helps
      const s = [...m.structures.values()].find((q) => q.team === me.team && q.type === type && q.progress >= 1);
      s.hp = s.maxHp * 0.7; m.dirty.add(s.id); // above the half that calls a Last Stand
      const d = Math.hypot(s.x, s.z) || 1, r = { sentry: 3.5, stronghold: 14 }[type];
      me.pos.x = s.x - s.x / d * r; me.pos.z = s.z - s.z / d * r; me.pos.y = m.terrain.heightAt(me.pos.x, me.pos.z) + 0.2; me.vel.x = me.vel.z = 0; me.lastHurt = -99;
      g.soldier.pos.set(me.pos.x, me.pos.y, me.pos.z);
      g.soldier.yaw = Math.atan2(-(s.x - me.pos.x), -(s.z - me.pos.z));
      return { id: s.id, by: m.construction.stats.repairedBySoldiers };
    }, type);
    const look = (id) => page.evaluate((id) => {
      const g = window.starfall.game, m = g.net.match, s = m.structures.get(id), me = m.players.get(g.myId);
      return { hp: s.hp, cast: m.actions.casting(me)?.id ?? null, prompt: g.systems.find((x) => x.id === 'construction').state.text, tool: !!g.soldier.viewModel.tool?.visible, services: !document.querySelector('.svc-panel').hidden };
    }, id);
    const sentry = await damage('sentry');
    await page.waitForFunction(() => /Hold to repair/.test(window.starfall.game.systems.find((x) => x.id === 'construction').state.text ?? ''), null, { timeout: 8000 })
      .catch(async () => { throw new Error(`no repair prompt at the damaged sentry: ${JSON.stringify(await look(sentry.id))}`); });
    await page.screenshot({ path: path.join(out, 'repair-prompt.png') });
    await page.keyboard.down('KeyE');
    await page.waitForFunction(({ by }) => { const g = window.starfall.game; return g.net.match.construction.stats.repairedBySoldiers > by + 5 && g.soldier.viewModel.tool?.visible; }, sentry, { timeout: 12000 })
      .catch(async () => { throw new Error(`holding E did not repair the sentry with the tool in hand: ${JSON.stringify(await look(sentry.id))}`); });
    await page.screenshot({ path: path.join(out, 'repair-sentry.png') });
    console.log('    sentry:', JSON.stringify(await look(sentry.id)));
    await page.keyboard.up('KeyE');
    await fastForward(page, 3);
    const base2 = await damage('stronghold');
    await page.waitForFunction(() => /Hold to repair/.test(window.starfall.game.systems.find((x) => x.id === 'construction').state.text ?? '') && !document.querySelector('.svc-prompt').hidden, null, { timeout: 8000 })
      .catch(async () => { throw new Error(`the damaged stronghold should offer both: ${JSON.stringify(await look(base2.id))}`); });
    await page.screenshot({ path: path.join(out, 'repair-stronghold.png') });
    // both key events in one go: a slow frame between them must not turn the short press into a long one
    const press = (type) => page.evaluate((type) => { window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyE', key: 'e', bubbles: true })); }, type);
    await page.evaluate(() => { for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyE', key: 'e', bubbles: true })); });
    await page.waitForFunction(() => !document.querySelector('.svc-panel').hidden, null, { timeout: 8000 })
      .catch(async () => { throw new Error(`a short press should open the services: ${JSON.stringify(await look(base2.id))}`); });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('.svc-panel').hidden, null, { timeout: 8000 });
    const { by } = await damage('stronghold');
    await page.waitForFunction(() => window.starfall.game.systems.find((x) => x.id === 'construction').state.prompt, null, { timeout: 8000 });
    await press('keydown');
    await page.waitForFunction((by) => window.starfall.game.net.match.construction.stats.repairedBySoldiers > by + 20, by, { timeout: 12000 })
      .catch(async () => { throw new Error(`holding E did not repair the stronghold: ${JSON.stringify(await look(base2.id))}`); });
    const held = await look(base2.id);
    await press('keyup');
    console.log('    stronghold:', JSON.stringify(held));
    if (held.services) throw new Error('holding E at the stronghold should not open the services');
  });

  // N.6d: the Ore Depot: key 0 picks it in the
  // commander's build bar, a placed depot is a site a worker builds, then a worker delivers its ore there (not at the far stronghold).
  await scenario(browser, 'economy-depot', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'commander', team: 1, size: 3 });
    await page.goto(base);
    await menuView(page, 'play');
    await page.click('#play-solo');
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    const mode = await page.evaluate(() => { const m = window.starfall.game.net.match; return { seams: window.starfall.game.placementContext().seams.length, opening: m.construction.stats.opening }; });
    console.log('    match:', JSON.stringify(mode));
    if (!mode.seams) throw new Error(`the one economy should have ore seams: ${JSON.stringify(mode)}`);
    await page.keyboard.press('Digit0');
    const picking = await page.evaluate(() => window.starfall.game.commanderCtl.placing?.type ?? null);
    await page.keyboard.press('Escape');
    if (picking !== 'depot') throw new Error(`key 0 should pick the depot: ${picking}`);
    // Place one beside the team's quietest flank seam (farthest from brood camps and nests: on a lane map the lanes pass them)
    // with match.build (the rules the build message and the ghost use), then a worker builds it.
    const placed = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, team = g.team;
      m.teams[team].flux = 2000;
      const threats = [...(m.map.camps ?? []), ...(m.map.nests ?? [])];
      const quiet = (q) => Math.min(...threats.map((t) => Math.hypot(t.x - q.x, t.z - q.z)));
      const seams = m.gathering.seams.filter((q) => q.side === team && q.kind === 'flank').sort((a, b) => quiet(b) - quiet(a));
      for (const q of seams) for (let i = 0; i < 36; i++) {
        const a = i * 0.7, r = 9 + (i % 3) * 5, s = m.build(team, 'depot', q.x + Math.sin(a) * r, q.z + Math.cos(a) * r, 0);
        if (typeof s === 'object') return { id: s.id, x: s.x, z: s.z, seam: q.id, site: !!s.site };
      }
      return null;
    });
    console.log('    depot:', JSON.stringify(placed));
    if (!placed?.site) throw new Error('a depot site should be placed near a seam');
    await page.locator('#cmd-build .wk-hire').click();
    await fastForward(page, 3);
    // This checks the depot, not the map's danger: on a lane map the only route to a seam can pass a brood camp or a nest, whose
    // beasts chase a worker home and break the site. Every wild beast and Vey is removed (and again as nests and camps refill).
    const quietFor = async (seconds) => {
      for (let t = 0; t < seconds; t += 5) {
        await page.evaluate(() => { const al = window.starfall.game.net.match.aliens; for (const a of [...al.list()]) al.despawn(a); });
        await fastForward(page, Math.min(5, seconds - t));
      }
    };
    await page.evaluate((d) => { const g = window.starfall.game, m = g.net.match; m.workers.order(g.team, null, { k: 'build', sid: d.id }); }, placed);
    await quietFor(70);
    await page.evaluate((d) => { const g = window.starfall.game, m = g.net.match; m.workers.order(g.team, null, { k: 'gather', seam: d.seam }); g.commanderCtl.focus(d.x, d.z); g.commanderCtl.height = 45; g.commanderCtl.selected = d.id; }, placed);
    await quietFor(60);
    await page.waitForTimeout(1200);
    const res = await page.evaluate((d) => {
      const g = window.starfall.game, m = g.net.match, s = m.structures.get(d.id);
      return { progress: s?.progress ?? null, depot: m.gathering.stats.points.depot, view: !!g.structures.get(d.id), box: document.getElementById('cmd-selected')?.textContent };
    }, placed);
    console.log('    after:', JSON.stringify(res));
    if (res.progress !== 1 || !res.view) throw new Error(`the worker should have finished the depot: ${JSON.stringify(res)}`);
    if (!(res.depot.worker > 0)) throw new Error(`the worker should deliver at the depot: ${JSON.stringify(res.depot)}`);
    await page.screenshot({ path: path.join(out, 'economy-depot.png') });
  });

  // R.1 redeploy: next to the stronghold the prompt shows, Alt+E opens the destination sheet, picking a Field Relay starts the
  // channel (bar), and after it the soldier stands at the relay with the same gear.
  const redeployCheck = async (page, tag) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 2; i++) m.tick(0.05); });
    await fastForward(page, 30);
    const setup = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      if (!me?.alive) throw new Error('the soldier did not deploy');
      const s = m.teams[me.team].stronghold, dir = s.x > 0 ? -1 : 1;
      const relay = m.addStructure(me.team, 'beacon', s.x + dir * 110, s.z, 0, 1);
      const relay2 = m.addStructure(me.team, 'beacon', s.x + dir * 70, s.z + 45, 0, 1);
      me.credits = 400; me.lastHurt = -99;
      for (const q of m.players.values()) if (q.team !== me.team) q.hp = q.maxHp;
      const x = s.x + 17, z = s.z;
      me.pos.x = x; me.pos.z = z; me.pos.y = m.terrain.heightAt(x, z) + 0.2;
      g.soldier.pos.set(x, me.pos.y, z);
      return { relay: relay.id, relay2: relay2.id, items: me.arsenal.items.join() };
    });
    await page.waitForTimeout(800);
    await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 4; i++) m.tick(0.05); });
    await page.waitForTimeout(500);
    await page.keyboard.press('Alt+KeyE');
    await page.waitForTimeout(400);
    const btn = page.locator(`.rdp-panel button[data-to="${setup.relay}"]`);
    if ((await btn.count()) !== 1) throw new Error('the Field Relay is not listed in the redeploy sheet');
    // The sheet shows the deploy screen's map with the spawn markers; clicking a point on it selects that destination.
    const rdMap = () => page.evaluate(() => {
      const g = window.starfall.game, st = g.systems.find((x) => x.id === 'redeploy').state, c = document.querySelector('.rdp-panel .dm-canvas');
      const r = c?.getBoundingClientRect(), m = st.map;
      let px = null;
      if (c && m?.deploy) { const d = c.getContext('2d').getImageData(Math.round(m.deploy.x), Math.round(m.deploy.y), 1, 1).data; px = [d[0], d[1], d[2]]; }
      return { selected: st.selected, id: m?.id, label: m?.label, active: m?.active, inside: m?.deploy?.inside, minimap: m?.minimap, px, caption: document.querySelector('.rdp-panel .dm-caption')?.textContent, on: document.querySelector('.rdp-list .item.on')?.dataset.to, box: r ? { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width, vw: innerWidth, vh: innerHeight } : null, ids: (m?.canvasSize ? [...document.querySelectorAll('.rdp-list .item')].map((e) => e.dataset.to) : []) };
    });
    await page.waitForTimeout(800);
    let rd = await rdMap();
    console.log(`    ${tag} map:`, JSON.stringify(rd));
    const gold = (p) => p && Math.abs(p[0] - 255) < 40 && Math.abs(p[1] - 210) < 40 && Math.abs(p[2] - 74) < 60;
    if (!rd.active || !rd.inside || !gold(rd.px)) throw new Error(`the redeploy sheet needs the deploy map with a gold marker on the selected spawn point: ${JSON.stringify(rd)}`);
    if (rd.minimap) throw new Error('the redeploy map must not draw on the minimap');
    if (!rd.label || !rd.caption?.includes(rd.label) || String(rd.selected) !== String(rd.id) || rd.on !== String(rd.selected)) throw new Error(`label, caption, list and map should agree: ${JSON.stringify(rd)}`);
    if (!rd.box || rd.box.l < -1 || rd.box.r > rd.box.vw + 1 || rd.box.b > rd.box.vh + 1 || rd.box.w < 100) throw new Error(`the redeploy map must fit the screen: ${JSON.stringify(rd.box)}`);
    const other = String(rd.selected) === String(setup.relay) ? setup.relay2 : setup.relay;
    const at = await page.evaluate((id) => {
      const dm = window.starfall.game.systems.find((x) => x.id === 'redeploy'), m = window.starfall.game.hud && dm.map, v = m.view, p = m.point(id);
      const dx = p.x - v.cx, dz = p.z - v.cz, lx = dx * v.cos - dz * v.sin, lz = dx * v.sin + dz * v.cos;
      return [(lx / v.span + 1) / 2, (lz / v.span + 1) / 2];
    }, other);
    await page.screenshot({ path: path.join(out, `redeploy-sheet${tag === 'desktop' ? '' : '-' + tag}.png`) });
    if (at[0] > 0.04 && at[0] < 0.96 && at[1] > 0.04 && at[1] < 0.96) {
      await page.locator('.rdp-panel .dm-canvas').click({ position: { x: at[0] * rd.box.w, y: at[1] * rd.box.w } });
      await page.waitForTimeout(900);
      rd = await rdMap();
      if (String(rd.selected) !== String(other) || rd.on !== String(other)) throw new Error(`clicking a spawn point on the redeploy map should select it and mark its list entry: ${JSON.stringify({ rd, other })}`);
      await page.screenshot({ path: path.join(out, `redeploy-map-${tag}-picked.png`) });
    } else console.log(`    ${tag}: other relay outside the map view, click skipped`, JSON.stringify(at));
    await page.locator(`.rdp-panel button[data-to="${setup.relay}"]`).scrollIntoViewIfNeeded();
    await btn.click();
    // the channel lasts a few seconds: look as soon as it shows
    await page.waitForFunction(() => { const g = window.starfall.game, m = g.net.match; return m.redeploy.channeling(m.players.get(g.myId)) && !document.querySelector('.rdp-bar').hidden; }, null, { timeout: 10000 }).catch(() => {});
    const mid = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      return { channeling: m.redeploy.channeling(me), bar: !document.querySelector('.rdp-bar').hidden };
    });
    console.log('    channel:', JSON.stringify(mid));
    if (!mid.channeling || !mid.bar) throw new Error(`the redeploy channel or its bar did not start: ${JSON.stringify(mid)}`);
    await page.screenshot({ path: path.join(out, 'redeploy-channel.png') });
    await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 80; i++) m.tick(0.05); });
    await page.waitForTimeout(600);
    const post = await page.evaluate((r) => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId), s = m.structures.get(r);
      return { dist: Math.round(Math.hypot(me.pos.x - s.x, me.pos.z - s.z)), mine: Math.round(Math.hypot(g.soldier.pos.x - s.x, g.soldier.pos.z - s.z)), channeling: m.redeploy.channeling(me), items: me.arsenal.items.join(), alive: me.alive };
    }, setup.relay);
    console.log('    after:', JSON.stringify(post));
    if (!post.alive || post.channeling || post.dist > 20 || post.mine > 25 || post.items !== setup.items) throw new Error(`the redeploy did not move the soldier to the relay: ${JSON.stringify(post)}`);
    await page.screenshot({ path: path.join(out, 'redeploy-arrival.png') });
  };
  await scenario(browser, 'redeploy', (page) => redeployCheck(page, 'desktop'));
  await scenario(browser, 'redeploy-phone', (page) => redeployCheck(page, 'phone'), { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  // P3.5: the field banner stack must not sit on the target frame, chat, hotbar, minimap, window list, capture bar or the other HUD blocks.
  const bannerClear = (page) => page.evaluate(() => {
    const box = document.querySelector('.fld-banners');
    const kids = [...(box?.children || [])];
    if (!kids.length) return { shown: 0, hits: [] };
    const rs = kids.map((k) => k.getBoundingClientRect());
    const hits = [];
    for (const sel of ['.tg-frame', '#chat', '#chat-log', '#chat-input', '.ab-root', '#minimap', '#mm-wrap', '#side', '.fld-list', '.fld-cap', '#topbar', '#perk-xp', '#perk-owned', '#killfeed', '#vitals', '#cmdbar', '.inv-cmd', '#toasts .toast', '.threat', '#threat-badge']) {
      for (const e of document.querySelectorAll(sel)) {
        if (e.hidden || e.closest('[hidden]')) continue;
        const cs = getComputedStyle(e);
        if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const b = e.getBoundingClientRect();
        if (b.width < 2 || b.height < 2 || (e.children.length === 0 && !e.textContent.trim() && sel.startsWith('#chat'))) continue;
        for (const r of rs) if (r.left < b.right - 1 && r.right > b.left + 1 && r.top < b.bottom - 1 && r.bottom > b.top + 1) hits.push(`${sel} ${Math.round(b.left)},${Math.round(b.top)} ${Math.round(b.width)}x${Math.round(b.height)}`);
      }
    }
    const first = rs[0], last = rs[rs.length - 1];
    return { shown: kids.length, hits: [...new Set(hits)], box: `${Math.round(first.left)},${Math.round(first.top)} to ${Math.round(first.right)},${Math.round(last.bottom)}`, inside: first.left >= 0 && first.right <= innerWidth && last.bottom <= innerHeight };
  });

  // P3.1/P3.2 Control Fields: the window list announces the opening window, the towers stand on the map, standing in an open zone
  // shows the capture bar, the bar fills while the enemy is away, and the flip turns the tower to our colour (and counts on the list).
  await scenario(browser, 'fields', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo&nofog`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 2; i++) m.tick(0.05); });
    // 100 s, in steps: the banner stands for a few real seconds, and a slow machine takes longer than that to run them in one go
    const warned = () => page.evaluate(() => window.starfall.game.systems.find((x) => x.id === 'fields').state.banners.includes('warn'));
    let warn = false;
    for (let t = 0; t < 100; t += 5) { await fastForward(page, 5); warn ||= await warned(); }
    await page.waitForTimeout(800);
    const ann = await page.evaluate(() => {
      const g = window.starfall.game, f = g.systems.find((s) => s.id === 'fields');
      return { n: f.list().length, windows: f.list().filter((x) => x.window === 'announced').length, state: f.state, text: document.querySelector('.fld-list')?.textContent || '' };
    });
    console.log('    announced:', JSON.stringify(ann));
    if (ann.n < 3 || ann.windows !== ann.n || !ann.state.listShown || !/opens/.test(ann.text)) throw new Error(`the opening window was not announced on the HUD: ${JSON.stringify(ann)}`);
    if (!warn && !ann.state.banners.includes('warn')) throw new Error(`no banner announced the opening window: ${JSON.stringify(ann.state.banners)}`);
    const bc = await bannerClear(page);
    console.log('    banner:', JSON.stringify(bc));
    if (bc.hits.length || !bc.inside) throw new Error(`the field banner overlaps the HUD: ${JSON.stringify(bc)}`);
    await page.screenshot({ path: path.join(out, 'fields-banner.png') });
    await fastForward(page, 82);
    await page.waitForTimeout(600);
    const setup = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId), f = m.map.fields[0];
      if (!me?.alive) throw new Error('the soldier did not deploy');
      const dx = me.team === 0 ? 14 : -14;
      const x = f.x + dx, z = f.z + 4;
      me.pos.x = x; me.pos.z = z; me.pos.y = m.terrain.heightAt(x, z) + 0.2;
      g.soldier.pos.set(x, me.pos.y, z);
      g.soldier.yaw = me.yaw = Math.atan2(-(f.x - x), -(f.z - z));
      g.soldier.pitch = 0.18;
      return { team: me.team, field: f.id };
    });
    // Keep the enemy out of the zone and the soldier alive while the bar fills (the real contest is the sim's job).
    const clear = () => page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId), f = m.map.fields[0];
      me.hp = me.maxHp;
      for (const q of m.players.values()) {
        if (q === me || q.role !== 'soldier' || !q.alive || !q.pos) continue;
        if (Math.hypot(q.pos.x - f.x, q.pos.z - f.z) < 60) { const b = m.map.bases[q.team]; q.pos.x = b.x + 10; q.pos.z = b.z; q.pos.y = m.terrain.heightAt(q.pos.x, q.pos.z) + 0.2; }
      }
    });
    for (let i = 0; i < 3; i++) { await clear(); await page.evaluate(() => { const m = window.starfall.game.net.match; for (let k = 0; k < 20; k++) m.tick(0.05); }); }
    await page.waitForTimeout(900);
    const open = await page.evaluate(() => {
      const g = window.starfall.game, f = g.systems.find((s) => s.id === 'fields');
      return { windows: f.list().filter((x) => x.window === 'open').length, state: f.state, cap: document.querySelector('.fld-cap')?.textContent || '' };
    });
    console.log('    open:', JSON.stringify(open));
    if (open.windows < 3 || !open.state.capShown || !/Capture|capturing/i.test(open.cap)) throw new Error(`the open window or the capture bar is not shown: ${JSON.stringify(open)}`);
    await page.screenshot({ path: path.join(out, 'fields-zone.png') });
    // Up to 20 s, until the client's bar is well on its way: the match also runs by itself, so on a slow machine a fixed 20 s is past the flip.
    const bar = () => page.evaluate(() => window.starfall.game.systems.find((s) => s.id === 'fields').list()[0].progress);
    for (let i = 0; i < 40 && (await bar()) <= 0.3; i++) { await clear(); await page.evaluate(() => { const m = window.starfall.game.net.match; for (let k = 0; k < 10; k++) m.tick(0.05); }); }
    const mid = await page.evaluate(() => {
      const g = window.starfall.game, f = g.systems.find((s) => s.id === 'fields');
      const x = f.list()[0];
      return { progress: x.progress, team: x.progressTeam, owner: x.owner, cap: document.querySelector('.fld-cap')?.textContent || '' };
    });
    console.log('    after 20 s:', JSON.stringify(mid));
    if (!(mid.progress > 0.3) || mid.team !== setup.team) throw new Error(`the capture bar did not fill for our team: ${JSON.stringify(mid)}`);
    await page.screenshot({ path: path.join(out, 'fields-capturing.png') });
    const banners = () => page.evaluate(() => window.starfall.game.systems.find((s) => s.id === 'fields').state.banners);
    let capBanner = [], bc2 = null;   // the banner stands for a few real seconds: note it when it comes up
    for (let i = 0; i < 25; i++) {
      await clear(); await page.evaluate(() => { const m = window.starfall.game.net.match; for (let k = 0; k < 20; k++) m.tick(0.05); });
      if (!capBanner.includes('captured')) capBanner = await banners();
      if (capBanner.includes('captured')) for (let k = 0; k < 40 && !bc2?.shown; k++) {
        // once it has slid in: measured on the way it still crosses the line above
        await page.evaluate(() => Promise.all((document.querySelector('.fld-banners')?.getAnimations({ subtree: true }) || []).filter((x) => x.animationName === 'fld-in').map((x) => x.finished.catch(() => {}))));
        bc2 = await bannerClear(page); if (!bc2.shown) await new Promise((r) => setTimeout(r, 100));
      }
    }
    await page.waitForTimeout(800);
    const post = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, f = g.systems.find((s) => s.id === 'fields');
      return { owner: f.list()[0].owner, mine: g.team, server: m.fields.get(0).owner, held: m.fields.owned(g.team), text: document.querySelector('.fld-list')?.textContent || '' };
    });
    console.log('    captured:', JSON.stringify(post));
    if (post.owner !== post.mine || post.server !== post.mine) throw new Error(`the field did not flip to our team: ${JSON.stringify(post)}`);
    await page.screenshot({ path: path.join(out, 'fields-captured.png') });
    if (!capBanner.includes('captured')) throw new Error(`no captured banner after the flip: ${JSON.stringify(capBanner)}`);
    if (bc2.hits.length || !bc2.inside) throw new Error(`the field banners overlap the HUD after the capture: ${JSON.stringify(bc2)}`);
    // The towers are in the world: look at a different field from a distance for a screenshot.
    await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId), f = m.map.fields[1];
      const dx = f.x > 0 ? -60 : 60, x = f.x + dx, z = f.z;
      for (const q of m.players.values()) if (q !== me && q.pos && Math.hypot(q.pos.x - f.x, q.pos.z - f.z) < 90) q.pos.x = f.x + 400;
      me.pos.x = x; me.pos.z = z; me.pos.y = m.terrain.heightAt(x, z) + 0.2;
      g.soldier.pos.set(x, me.pos.y, z);
      g.soldier.yaw = me.yaw = Math.atan2(-(f.x - x), -(f.z - z));
      g.soldier.pitch = 0.2;
      me.hp = me.maxHp;
    });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(out, 'fields-tower.png') });
    // One tower of each type (the second field is re-typed in the client only), seen from the same spot: a distinct model each.
    const models = [];
    for (const ty of ['forward', 'flux', 'salvage', 'hive', 'uplink']) {
      const got = await page.evaluate((ty) => {
        const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId), f = m.map.fields[1], sys = g.systems.find((s) => s.id === 'fields');
        const w = JSON.parse(JSON.stringify(m.systemData('welcome', me).fields));
        w.f[1].ty = ty;
        w.o[1] = ty === 'flux' || ty === 'hive' ? -1 : me.team;
        sys.onWelcome(w);
        const dx = f.x > 0 ? -21 : 21, x = f.x + dx, z = f.z + 4;
        me.pos.x = x; me.pos.z = z; me.pos.y = m.terrain.heightAt(x, z) + 0.2;
        g.soldier.pos.set(x, me.pos.y, z);
        g.soldier.yaw = me.yaw = Math.atan2(-(f.x - x), -(f.z - z));
        g.soldier.pitch = 0.5;
        me.hp = me.maxHp;
        return sys.list().find((q) => q.n === 1)?.model;
      }, ty);
      models.push(got);
      await page.waitForTimeout(700);
      await page.screenshot({ path: path.join(out, `fields-tower-${ty}.png`), clip: { x: 340, y: 0, width: 600, height: 480 } });
    }
    console.log('    models:', models.join());
    if (models.join() !== 'forward,flux,salvage,hive,uplink') throw new Error(`the towers did not take their type's model: ${models.join()}`);
  });

  // P3.5 on a phone-sized touch screen: the banner stack and the window list fit and stay off the other HUD blocks.
  await scenario(browser, 'fields-phone', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 2; i++) m.tick(0.05); });
    await fastForward(page, 100);
    await page.waitForTimeout(800);
    const r = await page.evaluate(() => {
      const g = window.starfall.game, f = g.systems.find((s) => s.id === 'fields');
      const box = document.querySelector('.fld-list')?.getBoundingClientRect();
      return { banners: f.state.banners, list: box ? { l: Math.round(box.left), r: Math.round(box.right), b: Math.round(box.bottom) } : null, w: innerWidth, h: innerHeight };
    });
    const bc = await bannerClear(page);
    console.log('    phone:', JSON.stringify({ ...r, ...bc }));
    if (!r.banners.includes('warn') || !r.list || r.list.r > r.w) throw new Error(`the banner or window list is missing or off the phone screen: ${JSON.stringify(r)}`);
    if (bc.hits.length || !bc.inside) throw new Error(`the field banner overlaps the phone HUD: ${JSON.stringify(bc)}`);
    await page.screenshot({ path: path.join(out, 'fields-phone.png') });
  }, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  // P3.5: in the commander view the window list stays clear of the Modules panel (and the banner stack).
  await scenario(browser, 'fields-commander', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'commander', team: 'auto', size: 3 });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 2; i++) m.tick(0.05); });
    await fastForward(page, 100);
    await page.waitForTimeout(900);
    const r = await page.evaluate(() => {
      const rect = (sel) => { const e = document.querySelector(sel); if (!e || e.hidden) return null; const b = e.getBoundingClientRect(); return b.width ? { l: b.left, t: b.top, r: b.right, b: b.bottom } : null; };
      return { mode: window.starfall.game.mode, list: rect('.fld-list'), mods: rect('.inv-cmd'), banners: rect('.fld-banners'), bar: rect('#cmdbar'), mm: rect('#minimap') };
    });
    console.log('    commander:', JSON.stringify(r));
    const hit = (a, b) => a && b && a.l < b.r - 1 && a.r > b.l + 1 && a.t < b.b - 1 && a.b > b.t + 1;
    if (r.mode !== 'commander' || !r.list || !r.mods) throw new Error(`not in the commander view with the list and the Modules panel: ${JSON.stringify(r)}`);
    for (const k of ['mods', 'banners', 'bar', 'mm']) if (hit(r.list, r[k])) throw new Error(`the field list overlaps ${k}: ${JSON.stringify(r)}`);
    const bc = await bannerClear(page);
    if (bc.hits.length) throw new Error(`the field banner overlaps the commander HUD: ${JSON.stringify(bc)}`);
    await page.screenshot({ path: path.join(out, 'fields-commander.png') });
  });

  // P3.3 / P3.4 outposts and bonuses: the commander of the holding team builds on a pad (the ghost snaps onto it; a foreign field and the
  // rest of the zone refuse), the held-field bonuses and Bulwark show in the field list, the outpost collapses when the field flips.
  await scenario(browser, 'outposts', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'commander', team: 1, size: 3 });
    await page.goto(`${base}/?solo&nofog`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    await fastForward(page, 5);
    const setup = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, f = m.fields.get(0), pad = f.pads[0], other = m.fields.get(1);
      m.teams[g.team].flux = 3000;
      m.fields.capture(0, g.team, []);
      const ctx = g.placementContext();
      g.commanderCtl.height = 46; g.commanderCtl.focus(f.x, f.z);
      return { team: g.team, pad: { x: pad.x, z: pad.z }, field: f.name, type: f.type, zone: { x: f.x, z: f.z }, other: other.pads[0], hasPads: !!ctx.pads };
    });
    await page.waitForTimeout(600);
    const rules = await page.evaluate((s) => {
      const g = window.starfall.game, pr = g.fieldPads;
      return {
        snap: pr.rule(s.team, 'sentry', s.pad.x + 1.5, s.pad.z - 1),
        zone: pr.rule(s.team, 'sentry', s.zone.x, s.zone.z),
        foreign: pr.rule(s.team, 'sentry', s.other.x, s.other.z),
        wrong: pr.rule(s.team, 'extractor', s.pad.x, s.pad.z),
        away: pr.rule(s.team, 'sentry', 0, 0),
      };
    }, setup);
    console.log('    rules:', JSON.stringify(rules));
    if (!setup.hasPads || !rules.snap?.ok || Math.abs(rules.snap.x - setup.pad.x) > 0.1 || rules.zone?.ok !== false || rules.foreign?.ok !== false || rules.wrong?.ok !== false || rules.away !== null) throw new Error(`the pad rules are wrong on the client: ${JSON.stringify(rules)}`);
    await page.screenshot({ path: path.join(out, 'outposts-pads.png') });
    // Build a sentry and a relay on two pads through the real message.
    await page.evaluate((s) => {
      const g = window.starfall.game, f = g.net.match.fields.get(0);
      g.net.send({ t: 'build', type: 'sentry', x: s.pad.x + 1, z: s.pad.z, rot: 0 });
      g.net.send({ t: 'build', type: 'beacon', x: f.pads[1].x, z: f.pads[1].z, rot: 0 });
    }, setup);
    await finishSites(page);
    await fastForward(page, 30);
    await page.waitForTimeout(900);
    const built = await page.evaluate((s) => {
      const g = window.starfall.game, m = g.net.match, f = g.systems.find((x) => x.id === 'fields');
      const on = [...m.structures.values()].filter((q) => q.team === s.team && m.fieldOutposts.rules.on(q)).map((q) => q.type);
      return { on, spawn: m.spawnPoints(s.team).length, clientHas: [...g.structures.values()].filter((q) => q.data.team === s.team && g.fieldPads.on(q.data)).length, state: f.state, text: document.querySelector('.fld-list')?.textContent || '' };
    }, setup);
    console.log('    built:', JSON.stringify({ ...built, text: built.text.slice(0, 160) }));
    if (built.on.length !== 2 || built.clientHas !== 2 || built.spawn < 2) throw new Error(`the outpost was not built on the pads: ${JSON.stringify(built)}`);
    if (!/Bulwark/.test(built.text) || !/Dominance/.test(built.text)) throw new Error(`the field list lacks the Bulwark and dominance lines: ${built.text}`);
    await page.screenshot({ path: path.join(out, 'outposts-built.png') });
    // The field flips to the enemy: the outpost collapses on both sides.
    await page.evaluate((s) => { const m = window.starfall.game.net.match; m.fields.capture(0, 1 - s.team, []); }, setup);
    await fastForward(page, 1);
    await page.waitForTimeout(700);
    const gone = await page.evaluate((s) => {
      const g = window.starfall.game, m = g.net.match;
      return { server: [...m.structures.values()].filter((q) => q.team === s.team && m.fieldOutposts.rules.on(q)).length, client: [...g.structures.values()].filter((q) => q.data.team === s.team && g.fieldPads.on(q.data)).length };
    }, setup);
    console.log('    after the flip:', JSON.stringify(gone));
    if (gone.server !== 0 || gone.client !== 0) throw new Error(`the outpost did not collapse: ${JSON.stringify(gone)}`);
    await page.screenshot({ path: path.join(out, 'outposts-collapsed.png') });
  });

  // Q.11 village: the abandoned outposts are settlements from the Medieval Village MegaKit (merged meshes per material, within the
  // budget), a soldier can walk in through a doorway, and `?procvillage` keeps the procedural outposts (no kit meshes, no console errors).
  await scenario(browser, 'village', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    const count = () => page.evaluate(() => {
      const grp = window.starfall.game.scene.getObjectByName('outposts');
      let village = 0, meshes = 0, tris = 0;
      grp.traverse((o) => { if (!o.isMesh || o.isInstancedMesh) return; meshes++; if (o.name === 'kit:village') village++; tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
      return { village, meshes, tris: Math.round(tris), outposts: window.starfall.game.map.outposts.length };
    });
    await page.goto(`${base}/?solo&nofog`);
    await page.waitForFunction(() => window.starfall?.game?.net?.match, null, { timeout: 30000 });
    await page.waitForTimeout(3500);
    await page.keyboard.press('Space');
    for (let i = 0; i < 6 && !(await page.evaluate(() => window.starfall.game.mode === 'soldier')); i++) { await page.keyboard.press('Space'); await page.waitForTimeout(1200); }
    const after = await count();
    console.log('    village kit:', JSON.stringify(after));
    if (!after.outposts || after.village < after.outposts * 4) throw new Error(`the outposts are not drawn from the village kit: ${JSON.stringify(after)}`);
    if (after.meshes > after.outposts * 14) throw new Error(`more than 14 meshes per outpost: ${JSON.stringify(after)}`);
    // Stand in front of a doorway of the first outpost and look in.
    const door = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId), o = m.map.outposts[0];
      const j = o.pieces.find((p) => p.door), nx = Math.sin(j.yaw), nz = Math.cos(j.yaw);
      const cx = j.x + j.door.dx * Math.cos(j.yaw), cz = j.z - j.door.dx * Math.sin(j.yaw);
      const x = cx + nx * 5, z = cz + nz * 5;
      me.pos.x = x; me.pos.z = z; me.pos.y = m.terrain.heightAt(x, z) + 0.2; me.vel.x = me.vel.y = me.vel.z = 0; me.hp = me.maxHp;
      g.soldier.pos.set(x, me.pos.y, z);
      g.soldier.yaw = me.yaw = Math.atan2(-(cx - x), -(cz - z));
      g.soldier.pitch = 0;
      return { x, z, cx, cz, nx, nz };
    });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(out, 'village-door.png') });
    // Walk in through the real client movement path: hold forward.
    await page.keyboard.down('w');
    await page.waitForTimeout(1800);
    await page.keyboard.up('w');
    const inside = await page.evaluate((d) => {
      const g = window.starfall.game, p = g.soldier.pos;
      return { along: (p.x - d.cx) * d.nx + (p.z - d.cz) * d.nz };
    }, door);
    console.log('    along the doorway axis (outside is positive):', inside.along.toFixed(2));
    if (!(inside.along < -0.5)) throw new Error(`the soldier did not walk in through the doorway: ${JSON.stringify(inside)}`);
    await page.screenshot({ path: path.join(out, 'village-inside.png') });
    // The procedural fallback.
    await page.goto(`${base}/?solo&nofog&procvillage`);
    await page.waitForFunction(() => window.starfall?.game?.net?.match, null, { timeout: 30000 });
    await page.waitForTimeout(3500);
    const before = await count();
    console.log('    ?procvillage:', JSON.stringify(before));
    if (before.village !== 0 || before.meshes < before.outposts) throw new Error(`?procvillage did not keep the procedural outposts: ${JSON.stringify(before)}`);
    await page.screenshot({ path: path.join(out, 'village-procedural.png') });
  });

  // B.2 vision: the fog on the minimap, an enemy outside vision is hidden (body, dot) and one inside is shown, and a planted Scout
  // Beacon opens the fog around it (placement ghost, hotbar key, channel, beacon in the world).
  const visionStart = async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.evaluate(() => localStorage.removeItem('starfall.minimap'));
    await page.goto(`${base}/?solo&fog`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await fastForward(page, 20);
    await page.waitForTimeout(700);
  };
  // In-page helpers: a spot outside every vision source, the minimap/terrain brightness ratio, red enemy dots on the minimap.
  const visionHelpers = () => {
    const g = window.starfall.game, m = g.net.match, v = g.systems.find((x) => x.id === 'vision'), R = g.map.radius;
    const me = m.players.get(g.myId);
    const clear = (x, z, pad = 40) => !v.debug.sources.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + pad);
    const foes = [...m.players.values()].filter((q) => q.team !== me.team && q.role === 'soldier');
    const put = (q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; if (q.vel) { q.vel.x = 0; q.vel.z = 0; } };
    const shade = (x, z) => { // minimap brightness over the terrain image's brightness at a world point (1 = no fog)
      const mm = document.getElementById('minimap'), N = mm.width, [px, py] = g.hud.map(x, z, N);
      const a = mm.getContext('2d').getImageData(Math.round(px) - 1, Math.round(py) - 1, 3, 3).data;
      const bg = g.hud.mapBg, i = Math.round((x + R) / (2 * R) * bg.width), j = Math.round((z + R) / (2 * R) * bg.height);
      const b = bg.getContext('2d').getImageData(i - 1, j - 1, 3, 3).data;
      let s1 = 0, s2 = 0;
      for (let k = 0; k < a.length; k += 4) { s1 += a[k] + a[k + 1] + a[k + 2]; s2 += b[k] + b[k + 1] + b[k + 2]; }
      return s1 / Math.max(1, s2);
    };
    const redDot = (x, z) => { // enemy dot pixels (#ff3040) within a few pixels of the point
      const mm = document.getElementById('minimap'), N = mm.width, [px, py] = g.hud.map(x, z, N);
      const d = mm.getContext('2d').getImageData(Math.round(px) - 7, Math.round(py) - 7, 15, 15).data;
      let n = 0;
      for (let k = 0; k < d.length; k += 4) if (d[k] > 220 && d[k + 1] < 90 && d[k + 2] < 100) n++;
      return n;
    };
    const spots = () => { // points on the map's flank that nothing of the team sees
      const b = g.map.bases[me.team], len = Math.hypot(b.x, b.z) || 1, px = -b.z / len, pz = b.x / len, out = [];
      for (const side of [1, -1]) for (const d of [200, 260, 320, 140, 230]) { const x = px * d * side, z = pz * d * side; if (clear(x, z) && Math.hypot(x, z) < R - 80) out.push([x, z]); }
      return out;
    };
    const spot = () => spots()[0] ?? null;
    const medianShade = () => { const r = spots().map(([x, z]) => shade(x, z)).sort((a, b) => a - b); return r.length ? r[Math.floor(r.length / 2)] : null; };
    const fogAlpha = (x, z) => { const c = v.debug.fogCanvas; return c.getContext('2d').getImageData(Math.min(c.width - 1, Math.floor((x + R) / (2 * R) * c.width)), Math.min(c.height - 1, Math.floor((z + R) / (2 * R) * c.height)), 1, 1).data[3]; };
    return { g, m, v, R, me, foes, put, shade, redDot, spot, spots, medianShade, clear, fogAlpha };
  };
  const visionHelperSrc = `(${visionHelpers.toString()})()`;
  const inPage = (page, fn, arg = null) => page.evaluate(`(() => { const H = ${visionHelperSrc}; return (${fn.toString()})(H, ${JSON.stringify(arg)}); })()`);
  await scenario(browser, 'vision-fog', async (page) => {
    await visionStart(page);
    const a = await inPage(page, (H) => {
      const { g, v, me, spot } = H;
      if (!me?.alive) throw new Error('the soldier did not deploy');
      const p = spot(), b = g.map.bases[g.team];
      return { on: v.state.on, spot: p, sources: v.state.sources, shadeFog: H.medianShade(), alphaFog: p ? H.fogAlpha(p[0], p[1]) : null, alphaOwn: H.fogAlpha(g.soldier.pos.x, g.soldier.pos.z) };
    });
    console.log('    fog:', JSON.stringify(a));
    if (!a.on || !a.spot || a.sources < 2) throw new Error(`the fog is not on or has no dark spot: ${JSON.stringify(a)}`);
    if (!(a.shadeFog < 0.85 && a.alphaFog > 120 && a.alphaOwn < 10)) throw new Error(`the minimap should be darker outside vision: ${JSON.stringify(a)}`);
    await page.screenshot({ path: path.join(out, 'vision-fog-minimap.png') });
    // An enemy next to me is seen; the same enemy at the dark spot is hidden: not drawn, no dot, no frozen body.
    await inPage(page, (H) => { const { g, m, me, foes, put } = H; const q = foes[0]; q.alive = true; q.hp = q.maxHp;
      // Near me, but on a spot no own worker or structure marker sits on (those squares are drawn over the enemy's dot on the minimap).
      const own = [...(m.workers?.of?.(me.team) ?? [])].map((w) => w.pos ?? w), cover = [...m.structures.values()].filter((s) => s.team === me.team);
      const at = [[40, 25], [-40, 25], [40, -25], [-40, -25], [55, 0], [-55, 0], [0, 55], [0, -55]].map(([dx, dz]) => [g.soldier.pos.x + dx, g.soldier.pos.z + dz])
        .map((p) => ({ p, d: Math.min(1e9, ...own.map((w) => Math.hypot(w.x - p[0], w.z - p[1])), ...cover.map((s) => Math.hypot(s.x - p[0], s.z - p[1]) - 6)) }))
        .sort((a, b) => b.d - a.d)[0].p;
      window.__nearSpot = at;
      put(q, at[0], at[1]); });
    await page.waitForTimeout(900);
    // At the default zoom the whole map fits (~0.2 px/m): an enemy 50 m off sits ~10 px from you, under your own arrow, which is
    // drawn over everything (hud.drawMinimapSelf). Zoom in for this look (the enemy bot also walks at you meanwhile: back to its spot).
    await inPage(page, (H) => { const at = window.__nearSpot; H.put(H.foes[0], at[0], at[1]); H.g.hud.mapSetPrefs({ zoom: 2 }); });
    await page.waitForTimeout(250);
    const near = await inPage(page, (H) => { const { g, foes, redDot } = H, b = g.bodies.get(foes[0].id); const r = { hidden: b.hidden, visible: b.character.group.visible, dot: redDot(b.pos.x, b.pos.z) }; g.hud.mapSetPrefs({ zoom: 0 }); return r; });
    console.log('    enemy near:', JSON.stringify(near));
    if (near.hidden || !near.visible || near.dot < 3) throw new Error(`an enemy in vision should be drawn: ${JSON.stringify(near)}`);
    await inPage(page, (H) => { const { foes, put, spot } = H; const [x, z] = spot(); put(foes[0], x, z); });
    await page.waitForTimeout(1200);
    const far = await inPage(page, (H) => { const { g, v, foes, redDot, spot } = H, b = g.bodies.get(foes[0].id), [x, z] = spot(); return { hidden: b.hidden, visible: b.character.group.visible, dot: redDot(x, z), ghosts: v.state.ghosts, posOf: g.posOf(`p${foes[0].id}`) }; });
    console.log('    enemy far:', JSON.stringify(far));
    if (!far.hidden || far.visible || far.dot > 0 || far.posOf) throw new Error(`an enemy outside vision should be hidden: ${JSON.stringify(far)}`);
    if (far.ghosts < 1) throw new Error('a last-seen ghost should remain on the minimap');
    // Buy a beacon at the stronghold, go to the dark spot, plant by the hotbar key (the ghost first, then the confirm).
    await inPage(page, (H) => { const { g, me } = H; me.credits = 900; g.net.send({ t: 'scout', op: 'want', on: true }); });
    await page.waitForTimeout(900);
    const buy = await inPage(page, (H) => { const { g, v } = H; return { n: v.state.n, slot: Object.entries(g.actionBar.layout).find(([, id]) => id === 'item.scout')?.[0] ?? null, listed: g.actionBar.server.has('item.scout') }; });
    console.log('    bought:', JSON.stringify(buy));
    if (buy.n < 1 || !buy.listed || !buy.slot) throw new Error(`the Scout Beacon was not bought or put on the hotbar: ${JSON.stringify(buy)}`);
    const spotXZ = await inPage(page, (H) => { const { g, me, foes, spot, put } = H; const [x, z] = spot(); const fb = g.map.bases[1 - g.team]; for (const q of foes) put(q, fb.x, fb.z); put(me, x, z); me.lastHurt = -99; me.hp = me.maxHp; return [x, z]; }); // the enemy goes home: nothing breaks the channel
    await page.waitForTimeout(600);
    await page.mouse.move(640, 360);
    const key = /^\d$/.test(buy.slot) ? `Digit${buy.slot}` : `Key${buy.slot}`;
    await page.keyboard.press(key);
    await page.waitForTimeout(400);
    const ghost = await inPage(page, (H) => ({ placing: H.v.state.placing, hint: document.querySelector('.vz-hint')?.textContent ?? null, shown: !document.querySelector('.vz-hint')?.hidden }));
    console.log('    ghost:', JSON.stringify(ghost));
    if (!ghost.placing || !ghost.shown) throw new Error(`the placement ghost did not appear: ${JSON.stringify(ghost)}`);
    await page.screenshot({ path: path.join(out, 'vision-place-ghost.png') });
    const ownBefore = await inPage(page, (H) => H.v.state.own); // the team's bots plant beacons too (B.3)
    await page.keyboard.press(key);
    await page.waitForTimeout(300);
    await fastForward(page, 3);
    await page.waitForTimeout(700);
    const planted = await inPage(page, (H) => ({ own: H.v.state.own, n: H.v.state.n, placing: H.v.state.placing, toasts: [...document.querySelectorAll('#toasts .toast')].map((t) => t.textContent).slice(0, 3), server: H.m.vision?.beacons(H.me.team).length, dist: Math.hypot(H.g.soldier.pos.x - H.me.pos.x, H.g.soldier.pos.z - H.me.pos.z) }));
    console.log('    planted:', JSON.stringify(planted));
    if (planted.own < ownBefore + 1 || planted.n !== buy.n - 1 || planted.placing) throw new Error(`the beacon was not planted: ${JSON.stringify(planted)}`);
    // Walk home: the beacon keeps the fog open around it, and an enemy standing there is seen.
    await inPage(page, (H) => { const { g, me, put } = H; const b = g.map.bases[g.team]; put(me, b.x * 0.9, b.z * 0.9); });
    await inPage(page, (H, at) => { H.put(H.foes[0], at[0] + 35, at[1] + 10); }, spotXZ);
    await page.waitForTimeout(1500);
    const open = await inPage(page, (H, at) => ({ alpha: H.fogAlpha(at[0], at[1]), hidden: H.g.bodies.get(H.foes[0].id).hidden, visible: H.g.bodies.get(H.foes[0].id).character.group.visible }), spotXZ);
    console.log('    beacon opens the fog:', JSON.stringify(open));
    if (open.alpha > 40) throw new Error(`the fog should be open around the beacon: ${JSON.stringify(open)}`);
    if (open.hidden || !open.visible) throw new Error(`an enemy near the beacon should be seen: ${JSON.stringify(open)}`);
    await page.screenshot({ path: path.join(out, 'vision-fog-beacon.png') });
    await page.locator('#minimap').screenshot({ path: path.join(out, 'vision-minimap-beacon.png') });
  });
  // The commander sees the terrain fogged outside the team's vision (a shader uniform) and the same on the minimap; no placing.
  await scenario(browser, 'vision-commander', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'commander', team: 1, size: 3 });
    await page.goto(`${base}/?solo&fog`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3500);
    const s = await page.evaluate(() => {
      const g = window.starfall.game, v = g.systems.find((x) => x.id === 'vision'), u = g.world.groundMat.userData.uniforms;
      const mm = document.getElementById('minimap'), ctx = mm.getContext('2d');
      const lum = () => { g.hud.drawMinimap(); const d = ctx.getImageData(0, 0, mm.width, mm.height).data; let t = 0; for (let k = 0; k < d.length; k += 4) t += d[k] + d[k + 1] + d[k + 2]; return t; };
      const fogged = lum(); v.debug.noFog = true; const clear = lum(); v.debug.noFog = false;
      return { mode: g.mode, on: v.state.on, fogOn: u.uFogOn.value, sources: v.state.sources, minimap: fogged / clear };
    });
    console.log('    commander fog:', JSON.stringify(s));
    if (s.mode !== 'commander' || !s.on || s.fogOn !== 1 || s.sources < 1 || !(s.minimap < 0.9)) throw new Error(`the commander's view should be fogged: ${JSON.stringify(s)}`);
    await page.screenshot({ path: path.join(out, 'vision-commander.png') });
  });
  // The same on a phone-sized touch viewport: the fog shows on the small map.
  await scenario(browser, 'vision-phone', async (page) => {
    await visionStart(page);
    const r = await inPage(page, (H) => {
      const mm = document.getElementById('minimap'), ctx = mm.getContext('2d');
      const lum = () => { H.g.hud.drawMinimap(); const d = ctx.getImageData(0, 0, mm.width, mm.height).data; let s = 0; for (let k = 0; k < d.length; k += 4) s += d[k] + d[k + 1] + d[k + 2]; return s; };
      const fogged = lum(); H.v.debug.noFog = true; const clear = lum(); H.v.debug.noFog = false;
      return { on: H.v.state.on, shade: fogged / clear, w: mm.getBoundingClientRect().width, hint: !!document.querySelector('.vz-hint') };
    });
    console.log('    phone:', JSON.stringify(r));
    if (!r.on || !(r.shade < 0.85) || !r.hint) throw new Error(`the fog should show on the phone map: ${JSON.stringify(r)}`);
    await page.screenshot({ path: path.join(out, 'vision-phone.png') });
  }, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  // Camp creatures (Q.7b): a Brood camp is drawn with its own beasts (Sporecap, Gloomtoad, Gravelmaw, boss Hoarfur), a nest with Vey.
  await scenario(browser, 'camp-creatures', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo&nofog`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await page.evaluate(() => { const m = window.starfall.game.net.match; for (let i = 0; i < 2; i++) m.tick(0.05); });
    await page.waitForFunction(() => { const g = window.starfall.game; return g.mode === 'soldier' && g.net.match.players.get(g.myId)?.alive; }, null, { timeout: 30000 });
    await fastForward(page, 100);
    await page.waitForTimeout(800);
    await page.waitForTimeout(800);
    const face = (kind) => page.evaluate((kind) => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      const camp = kind === 'camp' ? m.camps.list()[0] : null, nest = kind === 'nest' ? m.map.nests.find((n) => n.kind === 'flank') : null;
      const c = camp ?? nest, dx = me.team === 0 ? -1 : 1;
      const x = c.x + dx * 18, z = c.z + 6;
      me.maxHp = me.hp = 1e5; me.pos.x = x; me.pos.z = z; me.pos.y = m.terrain.heightAt(x, z) + 0.2;
      g.soldier.pos.set(x, me.pos.y, z);
      g.soldier.yaw = me.yaw = Math.atan2(-(c.x - x), -(c.z - z)); g.soldier.pitch = 0.1;
      const types = [...new Set(m.aliens.list().filter((a) => (kind === 'camp' ? a.camp : a.nest) && Math.hypot(a.pos.x - c.x, a.pos.z - c.z) < 40).map((a) => a.type))];
      m.tick(0.05);
      return { at: [Math.round(x), Math.round(z)], site: [Math.round(c.x), Math.round(c.z)], types, hasCamps: kind === 'camp' ? m.camps.list().length : 0 };
    }, kind);
    const camp = await face('camp');
    console.log('    camp types:', JSON.stringify(camp));
    if (!camp.types.length || camp.types.some((t) => !['sporecap', 'gloomtoad', 'gravelmaw', 'hoarfur'].includes(t))) throw new Error(`a camp holds something other than camp creatures: ${JSON.stringify(camp)}`);
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(out, 'camp-creatures-camp.png') });
    const nest = await face('nest');
    console.log('    nest types:', JSON.stringify(nest));
    if (nest.types.some((t) => !['skitter', 'spitter', 'carapace', 'broodmother'].includes(t))) throw new Error(`a nest holds a camp creature: ${JSON.stringify(nest)}`);
    await page.waitForTimeout(3000);
    await page.screenshot({ path: path.join(out, 'camp-creatures-nest.png') });
  });

  // Melee and ranged (N.2a): an Arc Blade swing (arc effect, view model, third-person swing).
  await scenario(browser, 'solo-melee', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true, ...DEADEYE });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match;
      m.teams[g.team].tech.add('armory'); m.teams[g.team].tech.add('hold2'); // unlock the second unit (Arc Blade) for the team
      m.players.get(g.myId).credits = 900;
      g.hud.pick({ unit: 2, primary: null });
    });
    await page.keyboard.press('Space');
    await fastForward(page, 30);
    const res = await page.evaluate(async () => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      if (!me?.alive) throw new Error('the soldier did not deploy');
      if (me.arsenal.cur !== 'arcblade') throw new Error(`holding ${me.arsenal.cur}, expected the arcblade`);
      const seen = { swings: 0, swingFx: 0 }; // frames in which my body plays the unit's own swing, and its cutting part (the trail)
      const look = () => { const f = g.bodyOf(`p${g.myId}`)?.character?.fight; if (f?.move) seen.swings++; if (f?.cutting) seen.swingFx++; if (!done) requestAnimationFrame(look); };
      let done = false; look();
      const foe = [...m.players.values()].find((q) => q.team !== me.team && q.role === 'soldier');
      if (!foe.alive) m.spawn(foe);
      foe.bot = null; me.bot = null;
      let pinned = false; // reset the foe's hp once, so damage dealt between pins is kept (it used to be wiped each loop: flaky)
      const pin = (radii) => {
        if (!foe.alive) m.spawn(foe);
        const eye = [me.pos.x, me.pos.y + 1.5, me.pos.z];
        for (const r of radii) for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2, x = me.pos.x + Math.cos(a) * r, z = me.pos.z + Math.sin(a) * r, y = m.terrain.heightAt(x, z) + 0.2;
          if (Math.abs(y - me.pos.y) < 1 && m.los(eye, [x, y + 1, z], me.id)) { foe.pos.x = x; foe.pos.y = y; foe.pos.z = z; foe.vel.x = foe.vel.z = 0; if (!pinned) { foe.hp = foe.maxHp = 5000; pinned = true; } foe.spawnedAt = -99; return true; }
        }
        return false;
      };
      if (!pin([2.2, 2.6, 2.0, 3])) throw new Error('no spot in melee reach');
      const face = () => { const s = g.soldier, dx = foe.pos.x - me.pos.x, dz = foe.pos.z - me.pos.z; s.yaw = Math.atan2(-dx, -dz); s.rig.pitch = s.pitch = 0; };
      const button = (type) => (type === 'mousedown' ? g.canvas : window).dispatchEvent(new MouseEvent(type, { button: 0, bubbles: true, cancelable: true }));
      button('mousedown'); // held to the end: it keeps swinging
      const t0 = performance.now();
      // Count only this soldier's blade damage on the foe (the match's meleeHits counter includes every bot's swings, and the
      // foe's hp can be healed, regenerated or reset to its max by a stats refresh between looks).
      const mine = { hits: 0, dmg: 0 };
      const dp = m.damagePlayer.bind(m);
      m.damagePlayer = (v, dmg, a, w, ...rest) => { const n = dp(v, dmg, a, w, ...rest); if (v === foe && a === me && w === 'arcblade') { mine.hits++; mine.dmg += n; } return n; };
      while (!(seen.swings && seen.swingFx && mine.hits) && performance.now() - t0 < 10000) { pin([2.2, 2.6, 2.0, 3]); face(); for (let i = 0; i < 4; i++) m.tick(0.05); await new Promise((r) => setTimeout(r, 50)); }
      m.damagePlayer = dp; done = true;
      return { ...seen, myHits: mine.hits, myDamage: Math.round(mine.dmg * 10) / 10, foe: `${foe.race}.${foe.prof}`, swingsMade: m.combat.stats.meleeSwings };
    });
    console.log('    melee:', JSON.stringify(res));
    if (!(res.swings > 0 && res.swingFx > 0)) throw new Error(`no swing was drawn: ${JSON.stringify(res)}`);
    // Any foe, an Aegis in Iron Stance included, takes real blade damage (tests/aegis-melee.test.js).
    if (!(res.myHits > 0 && res.myDamage > 0)) throw new Error(`the blade did no damage: ${JSON.stringify(res)}`);
    await page.evaluate(() => { const g = window.starfall.game, me = g.net.match.players.get(g.myId); me.hp = me.maxHp = 1e6; }); // nobody steers this soldier: it must live to the end
    // The picture mid-swing, then the weapon at rest in the hand.
    await page.waitForFunction(() => { const g = window.starfall.game; return !!g.bodyOf(`p${g.myId}`)?.character?.fight?.move; }, null, { timeout: 10000 });
    await page.screenshot({ path: path.join(out, 'melee-swing.png') });
    await page.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup', { button: 0, bubbles: true })));
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(out, 'melee-viewmodel.png') });
  });

  await scenario(browser, 'actionbar-icons', async (page) => {
    // Every filled hotbar slot shows a drawn icon (not letters); opening the action book (N) names each slot above the bar.
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await fastForward(page, 20);
    await page.waitForFunction(() => document.querySelectorAll('.ab-slot:not(.empty)').length > 0, null, { timeout: 30000 }); // the bar comes with the first drawn frames, slow beside two other browsers
    const slots = () => page.evaluate(() => [...document.querySelectorAll('.ab-slot:not(.empty)')].map((el) => {
      const n = el.querySelector('.ab-name');
      return { slot: el.dataset.slot, svg: !!el.querySelector('.ab-icon svg'), letters: el.querySelector('.ab-icon').textContent.trim(), name: n.textContent, shown: getComputedStyle(n).display !== 'none' && n.getBoundingClientRect().height > 4 };
    }));
    const closed = await slots();
    const noIcon = closed.filter((s) => !s.svg || s.letters);
    if (noIcon.length) throw new Error(`slots without a drawn icon: ${JSON.stringify(noIcon)}`);
    if (closed.some((s) => s.shown)) throw new Error(`slot names should be hidden while the action book is closed: ${JSON.stringify(closed)}`);
    await page.keyboard.press('KeyN');
    await page.waitForFunction(() => document.querySelector('.ab-root')?.classList.contains('labels'), null, { timeout: 4000 });
    const open = await slots();
    if (open.some((s) => !s.shown || !s.name)) throw new Error(`every filled slot should be named while the action book is open: ${JSON.stringify(open)}`);
    await page.screenshot({ path: path.join(out, 'actionbar-names.png') });
    await page.keyboard.press('KeyN');
    await page.waitForFunction(() => !document.querySelector('.ab-root')?.classList.contains('labels'), null, { timeout: 4000 });
  });

  await scenario(browser, 'sprint-key', async (page) => {
    // N.7: two gears. Shift sprints (hold by default, toggle option); sprinting is faster, drains the stamina bar and the
    // meter refills once it is released; the server (the in-page match) agrees with the client's meter.
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await fastForward(page, 60);
    await page.waitForTimeout(3000);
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
    await page.waitForTimeout(3000);
    const jog = await state();
    // Sprint: W + Shift is faster and drains the bar.
    await page.keyboard.down('ShiftLeft');
    await page.waitForTimeout(1800);
    let sprint = await state();
    // The game clock runs slower than real time on a loaded machine: give the bar up to 8 s of sprinting to drain.
    for (let i = 0; i < 16 && sprint.v > 85; i++) { await page.waitForTimeout(500); sprint = await state(); }
    await page.screenshot({ path: path.join(out, 'sprint-bar.png') });
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyW');
    // Release: the meter refills after the delay.
    await page.waitForTimeout(3500);
    let rest = await state();
    for (let i = 0; i < 16 && rest.v < sprint.v + 15; i++) { await page.waitForTimeout(500); rest = await state(); }   // the same slow game clock as above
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
    await deployKey(page);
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
      return { own, ring, w: c.getBoundingClientRect().width, map: R('#minimap'), btns: [R('#mm-orient'), R('#mm-zoom')],
        prefs: JSON.parse(localStorage.getItem('starfall.minimap') || 'null'), label: [document.getElementById('mm-orient').textContent, document.getElementById('mm-zoom').textContent] };
    });
    const a = await probe();
    console.log('    ' + tag, JSON.stringify({ own: a.own, ring: a.ring, w: a.w, label: a.label }));
    if (a.own < 40 || a.ring < 20) throw new Error(tag + ': your marker is not drawn on the minimap: ' + JSON.stringify({ own: a.own, ring: a.ring }));
    const hit = (p, q) => p && q && p.l < q.r && q.l < p.r && p.t < q.b && q.t < p.b;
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

  // U.4 exploration: solo vs AI has the fog (no &fog needed); at the start the minimap shows only the own base area (a faint shade
  // elsewhere, no remembered marks of places nobody saw), and after scouting toward the enemy the discovered marks, the explored
  // ground and the enemy stronghold appear. Screenshots go to <out>/stepU4/ (artifacts/stepU4/ with --artifacts).
  await scenario(browser, 'minimap-explore', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.evaluate(() => localStorage.removeItem('starfall.minimap'));
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await fastForward(page, 6);
    await page.waitForTimeout(700);
    const shots = artifactsDir;
    mkdirSync(shots, { recursive: true });
    const probe = () => page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, v = g.systems.find((x) => x.id === 'vision'), R = g.map.radius;
      const me = m.players.get(g.myId), b = g.map.bases[me.team];
      const mm = document.getElementById('minimap'), N = mm.width;
      const shade = (x, z) => {
        const [px, py] = g.hud.map(x, z, N), a = mm.getContext('2d').getImageData(Math.round(px) - 1, Math.round(py) - 1, 3, 3).data;
        const bg = g.hud.mapBg, i = Math.round((x + R) / (2 * R) * bg.width), j = Math.round((z + R) / (2 * R) * bg.height), c = bg.getContext('2d').getImageData(i - 1, j - 1, 3, 3).data;
        let s1 = 0, s2 = 0;
        for (let k = 0; k < a.length; k += 4) { s1 += a[k] + a[k + 1] + a[k + 2]; s2 += c[k] + c[k + 1] + c[k + 2]; }
        return s1 / Math.max(1, s2);
      };
      const enemy = m.teams[1 - me.team].stronghold;
      return {
        on: v.state.on, explore: v.state.explore, known: v.state.known, cells: v.state.cells, total: m.vision.locations().length, serverKnown: m.vision.discovered(me.team).length,
        shadeBase: shade(b.x, b.z), shadeCentre: shade(0, 0), shadeEnemy: shade(enemy.x, enemy.z),
        enemyStronghold: [...g.structures.values()].some((s) => s.data.id === enemy.id), camps: g.systems.find((x) => x.id === 'camps')?.state?.() ?? null,
        keys: v.state.knownKeys.length,
      };
    });
    const a = await probe();
    console.log('    start:', JSON.stringify(a));
    if (!a.on || !a.explore) throw new Error('solo should have the fog and the exploration: ' + JSON.stringify(a));
    if (!(a.known > 0 && a.known < a.total * 0.5)) throw new Error('only the own base area should be known at the start: ' + JSON.stringify(a));
    if (!(a.shadeBase > 0.5 && a.shadeCentre < 0.4 && a.shadeEnemy < 0.4)) throw new Error('the minimap should show the own base and a shade elsewhere: ' + JSON.stringify(a));
    if (a.enemyStronghold) throw new Error('the enemy stronghold is not known at the start');
    await page.screenshot({ path: path.join(shots, 'minute0-page.png') });
    await page.locator('#minimap').screenshot({ path: path.join(shots, 'minute0-minimap.png') });
    // Scout: walk the soldier (the match's body, put by hand) along the line to the enemy base in hops.
    await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId), b = g.map.bases[me.team], e = g.map.bases[1 - me.team];
      const tick = m.tick.bind(m); m.tick = (dt) => { me.hp = me.maxHp; tick(dt); }; // also while the match runs by itself between the hops
      window.__hops = [0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 0.9, 0.9].map((f) => [b.x + (e.x - b.x) * f, b.z + (e.z - b.z) * f]);
    });
    for (let i = 0; i < 8; i++) {
      await page.evaluate((i) => {
        const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId), [x, z] = window.__hops[i];
        me.pos.x = x; me.pos.z = z; me.pos.y = m.terrain.heightAt(x, z) + 0.3; me.vel.x = me.vel.y = me.vel.z = 0;
        g.soldier.pos.x = x; g.soldier.pos.z = z;
      }, i);
      // The scenario is about discovery, not combat: the scout is kept at full health (bots, aliens and turrets on the way killed it
      // in about 2 runs in 3, and a dead scout sees nothing; the old 'minimap-explore' flake).
      await page.evaluate(() => {
        const m = window.starfall.game.net.match;
        for (let k = 0; k < 30 && !m.over; k++) m.tick(0.05);
      });
      await page.waitForTimeout(250);
    }
    await page.waitForTimeout(600);
    const b = await probe();
    console.log('    scouted:', JSON.stringify(b));
    if (!(b.known > a.known && b.cells > a.cells)) throw new Error('scouting should discover more: ' + JSON.stringify({ a, b }));
    if (!b.enemyStronghold) throw new Error('the enemy stronghold should be discovered after scouting up to it');
    if (!(b.shadeEnemy > a.shadeEnemy)) throw new Error('the explored ground should show on the minimap');
    await page.screenshot({ path: path.join(shots, 'scouted-page.png') });
    await page.locator('#minimap').screenshot({ path: path.join(shots, 'scouted-minimap.png') });
  });
  // The commander's top-down map at the start: the terrain is shaded outside the base area (the same fog image).
  await scenario(browser, 'explore-commander', async (page) => {
    await prepareView(page, base, 'commander');
    await page.waitForTimeout(1200);
    const r = await page.evaluate(() => {
      const g = window.starfall.game, v = g.systems.find((x) => x.id === 'vision'), u = g.world.groundMat.userData.uniforms;
      return { mode: g.mode, fogOn: u.uFogOn.value, explore: v.state.explore, known: v.state.known, cells: v.state.cells };
    });
    console.log('    commander:', JSON.stringify(r));
    if (r.mode !== 'commander' || r.fogOn !== 1 || !r.explore) throw new Error('the commander map should be fogged and exploring: ' + JSON.stringify(r));
    const shots = artifactsDir;
    mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: path.join(shots, 'commander-start.png') });
  });

  // U.3: HUD layout guard. Every optional window is forced open at once (combat log, team window, fields list, chat with
  // messages, kill feed, toasts, capture bar, profession panel / module panel; the services prompt is modal and left out)
  // and no two HUD boxes may intersect and none may stick out of the viewport. Same core as tools/hud-overlap.mjs
  // (tools/hud-audit-lib.mjs); that tool covers all six sizes, this covers desktop and phone landscape in both views.
  const hudLayoutCheck = async (page, tag) => {
    const bad = [];
    for (const view of ['soldier', 'commander']) {
      await prepareView(page, base, view);
      const r = await openAndMeasure(page, view);
      console.log(`    ${tag} ${view}: ${r.count} boxes, ${r.overlaps.length} overlaps, ${r.clipped.length} clipped${r.notes.length ? `, not opened: ${r.notes.join(', ')}` : ''}`);
      if (r.count < 8) bad.push(`[${tag} ${view}] only ${r.count} HUD boxes measured, the audit is not seeing the HUD`);
      bad.push(...describeProblems(r, `${tag} ${view}`));
      if (bad.length) await page.screenshot({ path: path.join(out, `hud-layout-${tag}-${view}.png`) });
    }
    if (bad.length) throw new Error(`HUD layout:\n    ${bad.join('\n    ')}`);
  };
  await scenario(browser, 'hud-layout', (page) => hudLayoutCheck(page, 'desktop'));
  await scenario(browser, 'hud-layout-phone', (page) => hudLayoutCheck(page, 'phone'), { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  // Aiming (DESIGN §16.9): first person from the start with a crosshair, D strafes, the mouse looks, the left button fires a `shot` that
  // hurts an enemy placed in front of the camera (hit marker shown), holding repeats it, a blade swings; a window takes the cursor.
  const aimStart = async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true, ...DEADEYE });
    await page.goto(`${base}/?solo&nofog`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await fastForward(page, 20);
    for (let i = 0; i < 6 && !(await page.evaluate(() => window.starfall.game.mode === 'soldier')); i++) { await page.keyboard.press('Space'); await page.waitForTimeout(1200); }
    await page.waitForFunction(() => window.starfall.game.mode === 'soldier', null, { timeout: 15000 });
    await page.waitForTimeout(500);
    await drawPistol(page);
  };
  const aimState = (page) => page.evaluate(() => {
    const g = window.starfall.game, c = document.getElementById('aim-cross');
    return { mode: !!g.inputMode, third: g.soldier.rig.thirdPerson, cross: !!c && !c.hidden, yaw: g.soldier.yaw, x: g.soldier.pos.x, z: g.soldier.pos.z };
  });
  const aimingCheck = async (page) => {
    await aimStart(page);
    await page.evaluate(() => {
      const g = window.starfall.game, log = [], send = g.net.send.bind(g.net);
      g.net.send = (m) => { if (m.t === 'shot') log.push({ ...m, at: performance.now() }); return send(m); };
      window.__aimLog = log;
    });
    await page.waitForTimeout(400);
    const st = await aimState(page);
    if (!st.mode || st.third || !st.cross) throw new Error(`a soldier aims from the start: first person, crosshair: ${JSON.stringify(st)}`);
    await page.screenshot({ path: path.join(out, 'aiming.png') });
    await page.waitForFunction(() => /LMB attack/.test(document.getElementById('help')?.textContent || ''), null, { timeout: 3000 }).catch(() => {});
    const help = await page.textContent('#help');
    if (!/Mouse look · LMB attack \(hold\) · RMB guard · Tab mark a target · R reload/.test(help)) throw new Error(`the hint line should show the controls: "${help}"`);
    // D strafes (no turn) and the mouse turns
    const before = await aimState(page);
    await page.keyboard.down('KeyD'); await page.waitForTimeout(500); await page.keyboard.up('KeyD');
    const after = await aimState(page);
    if (Math.abs(after.yaw - before.yaw) > 0.02 || Math.hypot(after.x - before.x, after.z - before.z) < 0.5) throw new Error(`D should strafe, not turn: ${JSON.stringify({ before, after })}`);
    await page.mouse.move(600, 360); await page.mouse.move(700, 360);
    const looked = (await aimState(page)).yaw - after.yaw;
    if (Math.abs(looked) < 0.05) throw new Error(`the mouse should turn the soldier: yaw changed ${looked}`);
    await page.mouse.move(640, 360); // back to the centre now: any later mouse move would turn the view again
    await page.waitForTimeout(300);
    // an enemy 14 m ahead along the view; everything else on the map out of the way
    const placed = await page.evaluate(async () => {
      const g = window.starfall.game, m = g.net.match, s = g.soldier, me = m.players.get(g.myId);
      me.hp = me.maxHp = 1e6;
      const others = [...m.players.values()].filter((q) => q !== me && q.role === 'soldier');
      const enemy = others.find((q) => q.team !== me.team);
      for (const q of others) if (q !== enemy) { q.alive = false; q.respawnAt = 1e9; q.bot = null; }
      m.spawn(enemy); enemy.hp = enemy.maxHp = 1000; enemy.bot = null;
      // turn to a direction with a clear 14 m line over the ground (walls, structures and slopes may stand in the way)
      const eye = s.eye({ set(a1, b1, c1) { return [a1, b1, c1]; } });
      let x = 0, z = 0, cy = 0, found = false;
      for (let k = 0; k < 24 && !found; k++) {
        const yaw = s.yaw + k * (Math.PI / 12);
        x = s.pos.x - Math.sin(yaw) * 14; z = s.pos.z - Math.cos(yaw) * 14; cy = m.terrain.heightAt(x, z) + 1.2;
        const v = [x - eye[0], cy - eye[1], z - eye[2]], l = Math.hypot(...v), d = v.map((q) => q / l);
        if (g.trace(eye, d, l, true, true).t >= l - 0.2) { s.yaw = yaw; found = true; }
      }
      enemy.pos.x = x; enemy.pos.z = z; enemy.pos.y = m.terrain.heightAt(x, z) + 0.2; enemy.vel.x = enemy.vel.z = 0; enemy.spawnedAt = -99;
      s.rig.pitch = s.pitch = Math.atan2(cy - eye[1], 14); // the crosshair on its chest
      window.__enemy = enemy;
      window.__marks = [];
      const mark = document.querySelector('#aim-cross .ac-mark');
      new MutationObserver(() => window.__marks.push(mark.className)).observe(mark, { attributes: true, attributeFilter: ['class'] });
      await new Promise((r) => setTimeout(r, 1500)); // snapshots carry the new position, the match keeps its history of it
      return { hp: enemy.hp, id: enemy.id };
    });
    await page.mouse.down(); await page.waitForTimeout(80); await page.mouse.up();
    await page.waitForFunction(() => { const m = window.starfall.game.net.match; return m.aim.stats(m.players.get(window.starfall.game.myId)).shots >= 1; }, null, { timeout: 8000 }).catch(() => {});
    await page.waitForFunction(() => window.__marks.length > 0, null, { timeout: 6000 }).catch(() => {});
    await page.waitForTimeout(300);
    const res = await page.evaluate(() => { const g = window.starfall.game, m = g.net.match; return { hp: window.__enemy.hp, marks: window.__marks, shots: window.__aimLog.filter((q) => q.t === 'shot'), t: g.time, mt: m.time, stats: m.aim.stats(m.players.get(g.myId)), dist: Math.hypot(window.__enemy.pos.x - m.players.get(g.myId).pos.x, window.__enemy.pos.z - m.players.get(g.myId).pos.z), cur: g.soldier.arsenal.cur }; });
    console.log(`    aim shot:`, JSON.stringify({ hp: [placed.hp, res.hp], marks: res.marks, shots: res.shots.length, first: res.shots[0], t: res.t, mt: res.mt, stats: res.stats, dist: res.dist, cur: res.cur }));
    if (!res.shots.length) throw new Error('the left button should send a shot');
    const sh = res.shots[0];
    if (!Array.isArray(sh.o) || !Array.isArray(sh.d) || Math.abs(Math.hypot(...sh.d) - 1) > 0.01 || !(sh.ts > 0) || sh.ts > res.t + 0.5) throw new Error(`malformed shot: ${JSON.stringify(sh)}`);
    if (!(res.stats.hits >= 1)) throw new Error(`the shot should hurt the enemy in front: ${JSON.stringify({ hp: [placed.hp, res.hp], stats: res.stats })}`);
    if (!res.marks.some((c) => /\b(hit|head|kill)\b/.test(c))) throw new Error(`a hit marker should show: ${JSON.stringify(res.marks)}`);
    await page.screenshot({ path: path.join(out, 'aiming-shot.png') });
    // hold the button: the weapon repeats at its rate, and the server rejects none of it
    const held0 = await page.evaluate(() => { const m = window.starfall.game.net.match; window.__enemy.hp = window.__enemy.maxHp = 1e6; window.starfall.game.soldier.arsenal.ammo[window.starfall.game.soldier.arsenal.cur] = 30; return { n: window.__aimLog.filter((q) => q.t === 'shot').length, rej: m.aim.stats(m.players.get(window.starfall.game.myId)).rejected }; });
    // Below 2 fps the solo match drops time on purpose and falls behind the client's clock: leave the 3D picture out for this second.
    await page.evaluate(() => { const post = window.starfall.game.post; window.__render = post.render; post.render = () => {}; });
    await page.waitForTimeout(600);
    await page.mouse.down(); await page.waitForTimeout(1100); await page.mouse.up();
    await page.evaluate(() => { window.starfall.game.post.render = window.__render; });
    const held = await page.evaluate(() => { const m = window.starfall.game.net.match; return { n: window.__aimLog.filter((q) => q.t === 'shot').length, rej: m.aim.stats(m.players.get(window.starfall.game.myId)).rejected }; });
    console.log("    aim hold:", JSON.stringify({ held0, held }));
    if (held.n - held0.n < 2) throw new Error(`holding the button should repeat the shot: ${JSON.stringify({ held0, held })}`);
    if (held.rej > held0.rej) throw new Error(`holding must not send shots the server rejects: ${JSON.stringify({ held0, held })}`);
    // melee: every click swings, hit or whiff
    const melee = await page.evaluate(() => {
      const g = window.starfall.game, s = g.soldier, id = 'blade', sa = g.net.match.players.get(g.myId).arsenal;
      for (const a of [s.arsenal, sa]) { if (!a.items.includes(id)) a.items.push(id); a.ammo[id] = Infinity; a.cur = id; a.reloading = null; }
      s.viewModel.set(id);
      window.__swings = 0;           // frames in which my picture (hands or body) plays the unit's swing
      const look = () => { if (s.viewModel.fight?.move || g.bodyOf(`p${g.myId}`)?.character?.fight?.move) window.__swings++; requestAnimationFrame(look); };
      look();
      return id;
    });
    if (melee) {
      await page.waitForFunction((t) => window.starfall.game.net.match.time > t, await page.evaluate(() => window.starfall.game.net.match.time + 1), { timeout: 20000 }); // a gun takes up to 0.6 s of match time to put away
      await page.mouse.down(); await page.waitForTimeout(80); await page.mouse.up();
      await page.waitForFunction(() => window.__swings > 0, null, { timeout: 4000 }).catch(() => {});
      const sw = await page.evaluate(() => window.__swings);
      if (!(sw >= 1)) throw new Error(`a melee click should swing my body (${melee}): swings=${sw}`);
    }
  };
  await scenario(browser, 'aiming', aimingCheck);

  // The third-person combat camera (DESIGN §16.9): the wheel zooms out, my body and the crosshair show, and a shot from behind the
  // shoulder hits the enemy the crosshair is on, near and far.
  await scenario(browser, 'third-person', async (page) => {
    await aimStart(page);
    await page.mouse.move(640, 360);
    for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 100);
    await page.waitForFunction(() => { const r = window.starfall.game.soldier.rig; return r.thirdPerson && r.dist === r.zoomTarget; }, null, { timeout: 15000 });
    for (const far of [4, 14]) {
      const placed = await page.evaluate(async (far) => {
        const g = window.starfall.game, m = g.net.match, s = g.soldier, me = m.players.get(g.myId), eyeAt = () => s.eye({ set: (...v) => v });
        me.hp = me.maxHp = 1e6;
        const others = [...m.players.values()].filter((q) => q !== me && q.role === 'soldier'), enemy = window.__foe ||= others.find((q) => q.team !== me.team);
        for (const q of others) if (q !== enemy) { q.alive = false; q.respawnAt = 1e9; q.bot = null; }
        if (!enemy.alive || enemy.bot) m.spawn(enemy);
        enemy.bot = null; enemy.hp = enemy.maxHp = 1e5; enemy.spawnedAt = -99; enemy.vel.x = enemy.vel.z = 0;
        const eye = eyeAt();
        for (let k = 0; k < 24; k++) {      // a direction with nothing in the way, the camera's shoulder included
          const yaw = s.yaw + k * (Math.PI / 12), x = s.pos.x - Math.sin(yaw) * far, z = s.pos.z - Math.cos(yaw) * far, y = m.terrain.heightAt(x, z), clear = [-1, 0, 1].every((o) => {
            const v = [x + Math.cos(yaw) * o - eye[0], y + 1.2 - eye[1], z - Math.sin(yaw) * o - eye[2]], l = Math.hypot(...v);
            return g.trace(eye, v.map((q) => q / l), l, true, true).t >= l - 0.2;
          });
          if (clear) { s.yaw = yaw; enemy.pos.x = x; enemy.pos.z = z; enemy.pos.y = y + 0.05; break; }
        }
        await new Promise((r) => setTimeout(r, 1500));
        const frame = () => new Promise((r) => requestAnimationFrame(r));
        for (let i = 0; i < 40; i++) {      // turn until the crosshair (the camera, not the eye) is on its chest
          const c = g.camera.position, dx = enemy.pos.x - c.x, dy = enemy.pos.y + 1.2 - c.y, dz = enemy.pos.z - c.z;
          s.yaw = Math.atan2(-dx, -dz); s.rig.pitch = Math.atan2(dy, Math.hypot(dx, dz)); await frame();
        }
        const a = s.arsenal; a.ammo[a.cur] = 30; m.players.get(g.myId).arsenal.ammo[a.cur] = 30;
        return { hits: m.aim.stats(me).hits, body: g.myBody.group.visible, cross: !!document.getElementById('aim-cross')?.offsetParent || !document.getElementById('crosshair').hidden, actual: s.rig.actual };
      }, far);
      if (!placed.body || !placed.cross) throw new Error(`third person should show my body and the crosshair: ${JSON.stringify(placed)}`);
      await page.screenshot({ path: path.join(out, `third-person-${far}m.png`) });
      await page.mouse.down(); await page.waitForTimeout(80); await page.mouse.up();
      await page.waitForFunction((n) => { const m = window.starfall.game.net.match; return m.aim.stats(m.players.get(window.starfall.game.myId)).hits > n; }, placed.hits, { timeout: 8000 })
        .catch(() => { throw new Error(`a third-person shot should hit what the crosshair is on at ${far} m: ${JSON.stringify(placed)}`); });
    }
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -100);
    await page.waitForFunction(() => { const g = window.starfall.game; return g.soldier.rig.firstPerson && !g.myBody.group.visible; }, null, { timeout: 8000 });
  });

  // Spectating (DESIGN §17.23) a battle of bots in the page: the camera behind a player, switching by key, click and team, the free camera, a
  // followed player's death, the minimap click, no way to act, and the end screen.
  await scenario(browser, 'spectate', async (page) => {
    await page.goto(base);
    await setPrefs(page, { size: 5, nolock: true });
    await page.goto(base);
    await menuView(page, 'play');
    await page.click('#play-watch');
    await page.waitForFunction(() => window.starfall?.game?.spectateCtl?.who != null, null, { timeout: 60000 });
    const S = () => page.evaluate(() => {
      const g = window.starfall.game, c = g.spectateCtl, b = g.bodies.get(c.who), p = g.camera.position;
      return { mode: c.mode, who: c.who, team: g.roster.get(c.who)?.team, alive: b?.alive, dist: b ? Math.hypot(p.x - b.pos.x, p.y - b.pos.y, p.z - b.pos.z) : null, at: [p.x, p.y, p.z], name: g.roster.get(c.who)?.name, card: document.querySelector('.spc-card').innerText, badge: document.querySelector('.spc-badge').innerText };
    });
    const need = (ok, what, got) => { if (!ok) throw new Error(`${what}: ${JSON.stringify(got)}`); };
    await fastForward(page, 45);
    await page.waitForTimeout(1500);
    const a = await S();
    need(a.mode === 'follow' && a.dist < 9 && a.card.includes(a.name) && /live/i.test(a.badge), 'it should follow a player from behind', a);
    await page.screenshot({ path: path.join(out, 'spectate-follow.png') });
    const hudSays = await page.evaluate(() => ({ rows: document.querySelectorAll('.spc-row').length, vitals: document.getElementById('vitals').offsetParent !== null, sheet: !document.getElementById('respawn').hidden, you: /you\)/.test(document.getElementById('topbar').innerText) }));
    need(hudSays.rows >= 10 && !hudSays.vitals && !hudSays.sheet && !hudSays.you, 'the screen should be a spectator\'s', hudSays);
    await page.keyboard.press('ArrowRight'); await page.waitForTimeout(400);
    const b = await S();
    need(b.who !== a.who && b.dist < 9, 'the right arrow should go to the next player', b);
    await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(300);
    need((await S()).who === a.who, 'the left arrow should go back', await S());
    await page.keyboard.press('KeyF'); await page.keyboard.press('KeyF'); await page.waitForTimeout(300);
    need((await S()).team === 1, 'F twice should keep to the second team', await S());
    await page.keyboard.press('KeyF');
    await page.locator('.spc-team').first().locator('.spc-row').nth(1).click(); await page.waitForTimeout(400);
    const c = await S();
    need(c.team === 0 && c.mode === 'follow', 'a click on the list should follow that player', c);
    await page.mouse.move(640, 300); await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(100);
    need((await S()).who === c.who, 'the first click only takes the mouse', await S());
    await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(300);
    need((await S()).who !== c.who, 'a click then goes to the next player', await S());
    // A followed player who falls stays the one followed until they are back.
    const fell = await page.evaluate(() => { const g = window.starfall.game, m = g.net.match, p = m.players.get(g.spectateCtl.who); if (p.alive) m.kill(p, null, 'blade'); return p.id; });
    await page.waitForTimeout(500);
    const d = await S();
    need(d.who === fell && !d.alive && /respawn/i.test(d.card), 'the camera should stay with the fallen', d);
    // The free camera.
    await page.keyboard.press('Space'); await page.waitForTimeout(200);
    const e = await S();
    await page.keyboard.down('KeyW'); await page.keyboard.down('KeyE'); await page.waitForTimeout(1200); await page.keyboard.up('KeyW'); await page.keyboard.up('KeyE');
    const f = await S();
    need(e.mode === 'free' && Math.hypot(...f.at.map((v, i) => v - e.at[i])) > 8, 'the free camera should fly', { e, f });
    const mm = await page.locator('#minimap').boundingBox();
    await page.mouse.click(mm.x + mm.width / 2, mm.y + mm.height / 2); await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(out, 'spectate-free.png') });
    need((await S()).mode === 'free', 'a click on the minimap should move the free camera', await S());
    // A player's own tools stay shut, and nothing reaches the match.
    for (const k of ['KeyI', 'KeyL', 'KeyB', 'Enter', 'KeyT', 'KeyV']) await page.keyboard.press(k);
    await page.waitForTimeout(200);
    const shut = await page.evaluate(() => ({ chat: window.starfall.game.chatting, inv: !!document.querySelector('.inv-back:not([hidden])'), people: [...window.starfall.game.net.match.players.values()].filter((p) => !p.bot).length }));
    need(!shut.chat && !shut.inv && shut.people === 0, 'a spectator has no tools of a player', shut);
    await page.keyboard.press('Space'); await page.waitForTimeout(200);
    need((await S()).mode === 'follow', 'Space should go back to a player', await S());
    await page.keyboard.down('Tab'); await page.waitForTimeout(200);
    need(await page.isVisible('#scoreboard'), 'Tab should show the scores');
    await page.keyboard.up('Tab');
    await page.keyboard.press('Escape'); await page.waitForTimeout(150); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    need(await page.isVisible('#game-menu'), 'Esc should open the menu');
    await page.keyboard.press('Escape');
    await page.evaluate(() => { const m = window.starfall.game.net.match; m.finish(1); });
    await page.waitForSelector('#endscreen:not([hidden])', { timeout: 10000 });
    await page.waitForTimeout(400);
    const end = await page.innerText('#endscreen');
    need(/Unbound wins/i.test(end) && !/victory|defeat/i.test(end) && /Watch another/.test(end), 'the end screen takes no side', end);
    await page.screenshot({ path: path.join(out, 'spectate-end.png') });
  });

  // The spectator's screen with the biggest teams: no two boxes overlap and nothing is cut off, at four sizes and in both cameras.
  await scenario(browser, 'spectate-hud', async (page) => {
    await page.goto(base);
    await setPrefs(page, { size: 10, nolock: true });
    await page.goto(`${base}/?watch`);
    await page.waitForFunction(() => window.starfall?.game?.spectateCtl?.who != null, null, { timeout: 60000 });
    const bad = [];
    for (const [w, hgt] of [[1920, 1080], [1280, 720], [1000, 700], [800, 600]]) {
      await page.setViewportSize({ width: w, height: hgt });
      for (const cam of ['follow', 'free']) {
        await page.evaluate((c) => { const g = window.starfall.game; if (g.spectateCtl.mode !== c) g.spectateCtl.fly(c === 'free'); const r = [...g.roster.values()]; for (let i = 0; i < 4; i++) g.hud.kill(r[i], r[r.length - 1 - i], 'rifle'); }, cam);
        await page.waitForTimeout(500);
        const res = findProblems((await page.evaluate(measure)).boxes, w, hgt);
        if (res.overlaps.length || res.clipped.length) bad.push(describeProblems(res, `${w}x${hgt} ${cam}`));
        await page.screenshot({ path: path.join(out, `spectate-hud-${w}-${cam}.png`) });
      }
    }
    if (bad.length) throw new Error(bad.flat().join('; '));
  });

  // Watching a match on the server: live while only bots play; when a person joins, the broadcast stands still until it is behind.
  await scenario(browser, 'spectate-online', async (page) => {
    const own = port + 5, at = `http://localhost:${own}`;
    const srv = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(own), SPECTATE_DELAY_SECONDS: '5', SPECTATE_ADDRESS_LOCK: '0' }, stdio: 'ignore' });
    try {
      for (let i = 0; i < 60; i++) { try { if ((await fetch(at)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 500)); }
      await page.goto(at);
      await setPrefs(page, { nolock: true });
      await page.goto(at);
      await menuView(page, 'play');
      await page.click('#open-lobby');
      await page.waitForSelector('.lob-watch', { timeout: 10000 });
      await page.screenshot({ path: path.join(out, 'spectate-lobby.png') });
      await page.click('.lob-watch');
      await page.waitForFunction(() => window.starfall?.game?.spectateCtl?.who != null, null, { timeout: 60000 });
      const S = () => page.evaluate(() => ({ time: window.starfall.game.time, badge: document.querySelector('.spc-badge').innerText }));
      await page.waitForTimeout(500);
      if (!/live/i.test((await S()).badge)) throw new Error(`a match of bots is shown live: ${JSON.stringify(await S())}`);
      const others = await browser.newContext(), player = await others.newPage();
      await player.goto(`${at}/healthz`);
      await player.evaluate(() => new Promise((ok, no) => { const ws = window.ws = new WebSocket(`ws://${location.host}/ws`); ws.onerror = no; ws.onopen = () => ws.send(JSON.stringify({ t: 'join', name: 'Someone', race: 'terran', role: 'soldier' })); ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === 'snap') { window.at = m.time; ok(); } }; }));
      await page.bringToFront();
      await page.waitForFunction(() => /back in/.test(document.querySelector('.spc-badge').innerText), null, { timeout: 5000 });
      const held = await S();
      await page.screenshot({ path: path.join(out, 'spectate-hold.png') });
      await page.waitForFunction((t) => window.starfall.game.time > t + 1, held.time, { timeout: 20000 });
      const now = await S(), live = await player.evaluate(() => window.at);
      if (!/5 s behind/.test(now.badge) || live - now.time < 4.5) throw new Error(`the broadcast should run 5 s behind: ${JSON.stringify({ now, live })}`);
      await player.evaluate(() => { window.said = []; window.ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.t === 'chat') window.said.push(m); }); });
      await page.keyboard.press('Enter'); await page.fill('#chat-input', 'good luck'); await page.keyboard.press('Enter');
      await player.waitForFunction(() => window.said.length, null, { timeout: 5000 });
      const said = await player.evaluate(() => window.said[0]), shown = await page.innerText('#chat-log .spec');
      if (!said.spec || said.m !== 'good luck' || said.team !== null || !/spectator/i.test(shown)) throw new Error(`a spectator's line should be marked: ${JSON.stringify({ said, shown })}`);
      await page.screenshot({ path: path.join(out, 'spectate-chat.png') });
      const next = await others.newPage();   // somebody else comes to watch now: they start in the past too

      await next.goto(`${at}/healthz`);
      const seen = await next.evaluate(() => new Promise((ok) => { const ws = new WebSocket(`ws://${location.host}/ws`); ws.onopen = () => ws.send(JSON.stringify({ t: 'lobby', op: 'watch' })); ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === 'welcome') ok(m.time); }; }));
      const liveNow = await player.evaluate(() => window.at);
      if (liveNow - seen < 4.5) throw new Error(`a new spectator saw ${seen} when the match was at ${liveNow}`);
    } finally { srv.kill(); }
  });

  // Replays (DESIGN §17.24): a solo battle's end screen leads to its replay; pause, speeds, jumps both ways, the time line, the end and again; then
  // the Replays page: the last battle, saving it to a file and opening that file, and a battle the server kept.
  await scenario(browser, 'replay', async (page) => {
    const need = (ok, what, got) => { if (!ok) throw new Error(`${what}: ${JSON.stringify(got)}`); };
    const own = port + 6, at = `http://localhost:${own}`, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-smoke-')), id = '1766700000000-0123abcd';
    const kept = new Match({ seed: 4, soldiers: 2 }), rec = saveRecording(kept, dir, id, { ended: new Date().toISOString(), people: 2 });
    for (let i = 0; i < 20 * 60; i++) kept.tick(0.05);
    kept.finish(1); rec.close();
    fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`))), name: 'Evening battle' }));
    const srv = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(own), REPLAYS_DIR: dir }, stdio: 'ignore' });
    try {
      for (let i = 0; i < 60; i++) { try { if ((await fetch(at)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 500)); }
      await page.goto(at);
      await setPrefs(page, { role: 'soldier', team: 0, size: 3, nolock: true });
      await page.goto(at);
      await menuView(page, 'play');
      await page.click('#play-solo');
      await deployKey(page);
      await fastForward(page, 95);
      await page.evaluate(() => window.starfall.game.net.match.finish(0));
      await page.waitForSelector('#endscreen:not([hidden])', { timeout: 10000 });
      await page.click('#endscreen button:has-text("Watch the replay")');
      await page.waitForFunction(() => window.starfall?.game?.net.replay && window.starfall.game.spectateCtl?.who != null, null, { timeout: 60000 });
      const S = () => page.evaluate(() => { const g = window.starfall.game, r = g.net.replay, c = g.spectateCtl; return { pos: r.pos, len: r.length, speed: r.speed, on: r.playing, time: g.time, mode: c.mode, who: c.who, name: g.roster.get(c.who)?.name, bodies: g.bodies.size, badge: document.querySelector('.spc-badge').innerText, bar: document.querySelector('.rpb').innerText }; });
      await page.waitForFunction(() => window.starfall.game.net.replay.pos > 1.5, null, { timeout: 20000 });
      const a = await S();
      need(/replay/i.test(a.badge) && a.len > 90 && a.on && a.speed === 1, 'the replay should play', a);
      await page.keyboard.press('KeyP'); await page.waitForTimeout(150); const p1 = await S(); await page.waitForTimeout(500); const p2 = await S();
      need(!p1.on && p1.pos === p2.pos, 'P should pause', { p1, p2 });
      await page.keyboard.press('KeyL'); const f = await S();
      need(Math.abs(f.pos - p2.pos - 10) < 0.1 && Math.abs(f.time - f.pos) < 0.3, 'L should go 10 s on', f);
      const who = await page.evaluate(() => { const c = window.starfall.game.spectateCtl; c.step(1); c.step(1); return c.who; });
      const took = await page.evaluate(() => { const l = document.querySelector('.rpb input'), t = performance.now(); l.value = 60; l.dispatchEvent(new Event('input')); l.dispatchEvent(new Event('change')); return performance.now() - t; });
      const j = await S();
      console.log(`     a jump took ${Math.round(took)} ms`);
      need(Math.abs(j.pos - 60) < 0.1 && j.who === who && j.bodies === 6, 'the time line should go there and keep the player followed', { j, who });
      await page.keyboard.press('KeyJ'); need(Math.abs((await S()).pos - 50) < 0.1, 'J should go 10 s back', await S());
      await page.keyboard.press('BracketRight'); await page.keyboard.press('BracketRight'); await page.keyboard.press('KeyP');
      // Not against the wall clock: a step is capped at 0.25 s (client/src/net.js), so a page that draws slowly plays slower than asked.
      // Instead count the time the player is handed, and see that the replay goes 4 times as far.
      await page.evaluate(() => { const r = window.starfall.game.net.replay, step = r.step; window.__rp = { from: r.pos, fed: 0 }; r.step = (dt) => { window.__rp.fed += dt; return step.call(r, dt); }; });
      await page.waitForFunction(() => window.starfall.game.net.replay.pos - window.__rp.from > 3, null, { timeout: 20000 });
      const sped = await page.evaluate(() => { const r = window.starfall.game.net.replay; return { speed: r.speed, went: r.pos - window.__rp.from, fed: window.__rp.fed }; });
      need(sped.speed === 4 && Math.abs(sped.went - 4 * sped.fed) < 0.01, '] should speed it up', sped);
      const bad = [];
      for (const [w, hgt] of [[1920, 1080], [1280, 720], [800, 600]]) {
        await page.setViewportSize({ width: w, height: hgt }); await page.waitForTimeout(400);
        const res = findProblems((await page.evaluate(measure)).boxes, w, hgt);
        if (res.overlaps.length || res.clipped.length) bad.push(describeProblems(res, `${w}x${hgt}`));
        if (w === 1280) await page.screenshot({ path: path.join(out, 'replay-controls.png') });
      }
      if (bad.length) throw new Error(bad.flat().join('; '));
      await page.setViewportSize({ width: 1280, height: 720 });
      await page.keyboard.press('Space'); await page.keyboard.press('KeyJ'); await page.waitForTimeout(200);
      need((await S()).mode === 'free', 'the free camera should survive a jump', await S());
      await page.evaluate(() => { const r = window.starfall.game.net.replay; r.seek(r.length - 2); });
      await page.waitForSelector('#endscreen:not([hidden])', { timeout: 15000 });
      await page.click('#endscreen button:has-text("Watch again")');
      await page.waitForFunction(() => { const g = window.starfall.game; return g.mode === 'spectate' && g.net.replay.playing && g.net.replay.pos < 10; }, null, { timeout: 20000 });
      await page.evaluate(() => window.starfall.game.onMenu());
      await menuView(page, 'replays');
      await page.waitForSelector('.rp-row[data-id]', { timeout: 10000 });
      await page.screenshot({ path: path.join(out, 'replays-page.png') });
      const text = await page.innerText('.view[data-view=replays]');
      need(/Solo battle/.test(text) && /3 v 3/.test(text) && /Evening battle/.test(text) && /2 people/.test(text), 'the page should list both battles', text);
      const [file] = await Promise.all([page.waitForEvent('download'), page.locator('.rp-row').first().locator('button', { hasText: 'Save' }).click()]);
      const saved = path.join(dir, 'mine.replay.gz'); await file.saveAs(saved);
      await page.setInputFiles('#replay-file', { name: 'notes.gz', mimeType: 'application/gzip', buffer: Buffer.from('hello') });
      await page.waitForFunction(() => /not a Starfall replay/.test(document.getElementById('login-status').textContent), null, { timeout: 15000 });
      await page.setInputFiles('#replay-file', saved);
      await page.waitForFunction(() => window.starfall?.game?.net.replay?.title === 'mine', null, { timeout: 30000 });
      await page.evaluate(() => window.starfall.game.onMenu());
      await page.click(`.rp-row[data-id="${id}"] .rp-watch`);
      await page.waitForFunction(() => window.starfall?.game?.net.replay?.title === 'Evening battle', null, { timeout: 30000 });
      await page.goto('about:blank'); // leave the game first: it fetches its music late, and would find this server gone
    } finally { srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
  });

  // Watching a team mate while down (DESIGN §17.25): the sheet folds away, the camera is behind the mate, keys and clicks change them, the creatures
  // near them are drawn, a fallen mate gives way to another, Space still deploys, and the next death opens the same way.
  await scenario(browser, 'team-view', async (page) => {
    const need = (ok, what, got) => { if (!ok) throw new Error(`${what}: ${JSON.stringify(got)}`); };
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 0, size: 5, nolock: true });
    await page.goto(base);
    await menuView(page, 'play');
    await page.click('#play-solo');
    await deployKey(page);
    await fastForward(page, 60);
    const live = () => page.waitForFunction(() => window.starfall.game.mode === 'soldier', null, { timeout: 30000 });
    await live();
    const die = () => page.evaluate(() => { const g = window.starfall.game, m = g.net.match; m.kill(m.players.get(g.myId), null, 'blade'); });
    await die();
    await page.waitForSelector('#respawn:not([hidden]) .tv-open', { timeout: 10000 });
    await page.screenshot({ path: path.join(out, 'team-view-sheet.png') });
    await page.click('.tv-open'); await page.waitForTimeout(700);
    const S = () => page.evaluate(() => { const g = window.starfall.game, c = g.teamView, b = g.bodies.get(c.who), p = g.camera.position, r = g.roster.get(c.who); return { on: c.on, who: c.who, team: r?.team, alive: b?.alive, dist: b ? Math.hypot(p.x - b.pos.x, p.y - b.pos.y, p.z - b.pos.z) : null, sheet: !document.getElementById('respawn').hidden, card: document.querySelector('.tv-card').innerText, mode: g.mode, viewing: g.net.match.players.get(g.myId).viewing, queued: g.deployQueued }; });
    const a = await S();
    need(a.on && !a.sheet && a.team === 0 && a.alive && a.dist < 9 && a.viewing === a.who && /Deploy/.test(a.card), 'the camera should be behind a team mate', a);
    await page.screenshot({ path: path.join(out, 'team-view-follow.png') });
    const bad = [];
    for (const [w, hgt] of [[1920, 1080], [1280, 720], [1000, 700], [800, 600]]) {
      await page.setViewportSize({ width: w, height: hgt }); await page.waitForTimeout(400);
      const res = findProblems((await page.evaluate(measure)).boxes, w, hgt);
      if (res.overlaps.length || res.clipped.length) bad.push(describeProblems(res, `${w}x${hgt}`));
    }
    if (bad.length) throw new Error(bad.flat().join('; '));
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.keyboard.press('ArrowRight'); await page.waitForTimeout(300);
    const b = await S(); need(b.who !== a.who && b.team === 0 && b.viewing === b.who, 'the right arrow should go to the next one', b);
    await page.mouse.move(640, 250); await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(200);
    const c = await S(); need(c.who !== b.who, 'a click should too', c);
    await page.mouse.down(); await page.mouse.move(740, 260, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(200);
    need((await S()).who === c.who, 'dragging only turns the view', await S());
    await page.evaluate((id) => { const m = window.starfall.game.net.match; for (let i = 0; i < 1; i++) m.kill(m.players.get(id), null, 'blade'); }, c.who);
    await page.waitForFunction((id) => { const t = window.starfall.game.teamView; return t.who !== id; }, c.who, { timeout: 10000 });
    await page.keyboard.press('KeyV'); await page.waitForTimeout(200);
    need((await S()).sheet && !(await S()).on, 'V should bring the sheet back', await S());
    await page.keyboard.press('KeyV'); await page.waitForTimeout(200);
    await page.keyboard.press('Space');
    await live();
    need(await page.evaluate(() => document.querySelector('.tv-card').hidden || !document.querySelector('.tv-card').offsetParent) , 'the card should go when you deploy');
    await die(); await page.waitForTimeout(700);
    need((await S()).on && !(await S()).sheet, 'the next death should open the same way', await S());
  });

  // M.1 the Duel Yard (DESIGN §17.19): from the menu button into the ring, the real mouse buttons swing and guard, a guarded blow
  // staggers the rival, a lost and a won duel lead to the next round without a deploy screen, J changes the rival's level.
  await scenario(browser, 'duel-yard', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'commander', team: 'auto', nolock: true, duelLevel: 2, yardMode: 'duel' });   // the menu's seat does not matter here
    await page.goto(base);
    await menuView(page, 'play');
    await page.click('#play-duel');
    const D = (fn, arg) => page.evaluate(fn, arg);
    const state = (s) => page.waitForFunction((w) => window.starfall?.game?.net.match.duel.state === w, s, { timeout: 60000 });
    await page.mouse.move(640, 300);     // before the rival is placed: moving the mouse turns the view
    await state('fight');
    await D(() => {      // the clock is stepped by hand from here, and the rival stands still within reach
      const g = window.starfall.game, m = g.net.match;
      g.net.setPaused(true);
      window.duelT = { me: m.players.get(g.myId), foe: [...m.players.values()].find((p) => p.bot), run: (s) => { for (let i = 0; i < s * 20; i++) m.tick(0.05); } };
      const { me, foe } = window.duelT, y = g.soldier.yaw;
      foe.bot.update = function idle() { this.wish.x = this.wish.z = 0; };
      foe.pos.x = me.pos.x - Math.sin(y) * 2.6; foe.pos.z = me.pos.z - Math.cos(y) * 2.6; foe.yaw = y + Math.PI;
      m.guard.clear(foe); m.guard.clear(me); foe.hp = foe.maxHp; me.hp = me.maxHp; window.duelT.run(0.1);
    });
    await page.waitForTimeout(500);
    const seen = await D(() => ({ mode: window.starfall.game.mode, first: window.starfall.game.soldier.rig.firstPerson, panel: document.getElementById('duel-panel')?.innerText, bar: document.querySelector('[data-hud-panel="action-bar"]')?.offsetWidth ?? 0, sheet: !document.getElementById('respawn').hidden }));
    if (seen.mode !== 'soldier' || !seen.first || seen.sheet || seen.bar || !/Duel 1 of 10/.test(seen.panel) || !/Regular/.test(seen.panel)) throw new Error(`the yard should open in first person with its own panel: ${JSON.stringify(seen)}`);
    // left button: a swing with a windup, then the blow
    await page.mouse.down(); await page.waitForTimeout(200); await page.mouse.up();
    const swing = await D(() => { const m = window.starfall.game.net.match, { me, foe, run } = window.duelT, k = m.guard.of(me).swing?.kind, before = foe.hp; run(0.6); return { k, lost: Math.round(before - foe.hp) }; });
    if (swing.k !== 'light' || swing.lost !== 19) throw new Error(`the left button should swing and land for 19: ${JSON.stringify(swing)}`);
    await D(() => window.duelT.run(1.5));
    // the rival swings, the right button guards
    await D(() => { window.starfall.game.net.match.guard.swing(window.duelT.foe); window.duelT.run(0.25); });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(out, 'duel-yard-windup.png') });
    await page.mouse.down({ button: 'right' }); await page.waitForTimeout(400);
    const guard = await D(() => { const m = window.starfall.game.net.match, { me, foe, run } = window.duelT, up = m.guard.of(me).guardAt !== null, before = me.hp; run(0.3); return { up, lost: Math.round(before - me.hp), stagger: m.guard.staggered(foe) }; });
    await page.waitForTimeout(150);
    guard.cue = await page.textContent('#guard-cue');
    guard.poses = await D(() => { const g = window.starfall.game, b = g.bodyOf(`p${window.duelT.foe.id}`).character; return [g.soldier.viewModel.fight?.state, b.fight?.state ?? 'no body']; });
    await page.screenshot({ path: path.join(out, 'duel-yard-guarded.png') });
    await page.mouse.up({ button: 'right' }); await page.waitForTimeout(200);
    guard.down = await D(() => window.starfall.game.net.match.guard.of(window.duelT.me).guardAt === null);
    if (!guard.up || guard.lost !== 4 || !guard.stagger || !/Guarded/.test(guard.cue) || guard.poses.join() !== 'guard,stagger' || !guard.down) throw new Error(`the right button should guard and stagger the rival: ${JSON.stringify(guard)}`);
    // the wheel zooms out to third person and back
    await page.mouse.wheel(0, 100); await page.waitForTimeout(700);
    if (!(await D(() => window.starfall.game.soldier.rig.thirdPerson))) throw new Error('the wheel should zoom out');
    // lose one, then win one
    for (const won of [false, true]) {
      await D((w) => { const m = window.starfall.game.net.match, { me, foe, run } = window.duelT; if (w) m.kill(foe, me, 'blade'); else m.kill(me, foe, 'blade'); run(0.2); }, won);
      await page.waitForTimeout(400);
      const after = await D(() => ({ shout: document.getElementById('duel-shout').textContent, sheet: !document.getElementById('respawn').hidden }));
      if (after.sheet || after.shout !== (won ? 'Duel won' : 'Duel lost')) throw new Error(`after a duel (${won ? 'won' : 'lost'}): ${JSON.stringify(after)}`);
      await D(() => window.duelT.run(5));
      await page.waitForTimeout(300);
      const next = await D(() => ({ mode: window.starfall.game.mode, state: window.starfall.game.net.match.duel.state, hp: window.starfall.game.hp }));
      if (next.mode !== 'soldier' || next.state !== 'fight' || next.hp !== 160) throw new Error(`the next duel should begin by itself: ${JSON.stringify(next)}`);
    }
    if (!/You 1\s*1 Regular/.test(await page.innerText('#duel-panel'))) throw new Error(`the score: ${await page.innerText('#duel-panel')}`);
    await page.keyboard.press('KeyJ'); await page.waitForTimeout(300);
    if (!/You 0\s*0 Veteran/.test(await page.innerText('#duel-panel'))) throw new Error('J should bring the next level');
    // X.1 a profession's extra: K picks it, Shift+K its rank, Q uses the first move, and the bar shows the charge
    await page.keyboard.press('KeyK'); await page.waitForTimeout(200); await page.keyboard.press('Shift+KeyK'); await page.waitForTimeout(200);
    await D(() => { const { run } = window.duelT; run(5); });
    await page.waitForTimeout(300);
    const kit = await D(() => { const m = window.starfall.game.net.match; return { extra: m.duel.extra(0), bar: document.getElementById('extra-bar')?.innerText, state: m.duel.state }; });
    if (kit.extra?.prof !== 'aegis' || kit.extra.rank !== 2 || !/Charge 40/.test(kit.bar) || !/Shockwave/.test(kit.bar) || !/Chain/.test(kit.bar)) throw new Error(`K should pick the Aegis at rank II: ${JSON.stringify(kit)}`);
    await D(() => { const m = window.starfall.game.net.match; m.extras.charge(window.duelT.me, 100); window.duelT.run(0.1); });
    await page.keyboard.press('KeyQ'); await page.waitForTimeout(200);
    const slam = await D(() => { const m = window.starfall.game.net.match, k = m.guard.of(window.duelT.me).swing?.kind; window.duelT.run(0.7); return { k, charge: m.extras.charge(window.duelT.me) }; });
    if (slam.k !== 'slam' || slam.charge !== 50) throw new Error(`Q should slam and cost 50: ${JSON.stringify(slam)}`);
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(out, 'duel-yard-extra.png') });
  });

  // The practice yard's other half: the dummy, the action book, the setup sheet with gear that grants an action, and back to the duel.
  await scenario(browser, 'practice-yard', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 0, nolock: true, profession: 'aegis' });
    await page.goto(base);
    // Settings: a bar per profession, arranged before a match, is the one the yard shows.
    await page.click('.menu-nav [data-tab=settings]');
    await page.click('.hb-profs [data-prof=aegis]');
    await page.click('.hb-book [data-action="prof.aegis.secondwind"]');
    await page.click('.hb-bar [data-slot="5"]');
    await page.locator('.hb-bar [data-slot="1"]').dragTo(page.locator('.hb-bar [data-slot="2"]'));
    await page.screenshot({ path: path.join(out, 'hotbar-settings.png') });
    await page.click('button:has-text("Try it in the practice yard")');
    const D = (fn, arg) => page.evaluate(fn, arg);
    await page.waitForFunction(() => window.starfall?.game?.net.match.practice && window.starfall.game.soldier.alive, null, { timeout: 90000 });
    await page.waitForTimeout(1500);
    const seen = await D(() => ({ panel: document.getElementById('practice-panel')?.innerText, bar: document.querySelector('[data-hud-panel="action-bar"]')?.offsetWidth ?? 0, sheet: !document.getElementById('respawn').hidden }));
    if (!/Training dummy/.test(seen.panel) || !/600 \/ 600/.test(seen.panel) || !seen.bar || seen.sheet) throw new Error(`the yard should open on the dummy with the action bar: ${JSON.stringify(seen)}`);
    const bar = await D(() => window.starfall.game.actionBar.layout);
    if (bar['5'] !== 'prof.aegis.secondwind' || bar['2'] !== 'melee.dash' || bar['1'] !== 'melee.stagger') throw new Error(`the bar arranged in Settings: ${JSON.stringify(bar)}`);
    await page.screenshot({ path: path.join(out, 'practice-yard.png') });
    await page.keyboard.press('KeyN'); await page.waitForTimeout(400);
    const book = await page.innerText('.ab-book');
    if (!/Provoke/.test(book) || !/Shockwave/.test(book)) throw new Error(`the action book: ${book}`);
    await page.screenshot({ path: path.join(out, 'practice-yard-book.png') });
    await page.keyboard.press('KeyN');
    await page.keyboard.press('F9'); await page.waitForTimeout(400);
    const chest = page.locator('.pr-sheet label:has(span:text-is("Chest")) select');
    await chest.selectOption({ label: await chest.locator('option', { hasText: 'Graven' }).first().innerText() });
    await page.waitForFunction(() => { const g = window.starfall.game; return g.net.match.actions.available(g.net.match.players.get(g.myId)).includes('gear.shockwave'); }, null, { timeout: 30000 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(out, 'practice-yard-setup.png') });
    await page.locator('.pr-sheet label:has(span:text-is("Profession")) select').selectOption('herald');
    await page.waitForFunction(() => { const g = window.starfall?.game; return g?.net.match.practice && g.net.match.players.get(g.myId)?.prof === 'herald' && g.soldier.alive; }, null, { timeout: 90000 });
    await page.click('#practice-panel button:has-text("Duel a rival")');
    await page.waitForFunction(() => window.starfall?.game?.net.match.duel, null, { timeout: 90000 });
    await page.click('#duel-panel button:has-text("Training dummy")');
    await page.waitForFunction(() => window.starfall?.game?.net.match.practice, null, { timeout: 90000 });
  });

  // The landing page: every page opens and shows its content, settings changed here hold in a battle, and the welcome comes once.
  await scenario(browser, 'landing', async (page) => {
    await page.goto(base);
    await page.waitForSelector('#welcome .wl-go', { timeout: 30000 });       // a browser that never saw the game
    await page.screenshot({ path: path.join(out, 'landing-welcome.png') });
    await page.fill('#wl-name', 'Ember');
    await page.click('#welcome .ghost');
    if ((await page.inputValue('#name')) !== 'Ember') throw new Error('the callsign from the welcome was lost');
    const views = { play: /(?=[\s\S]*Online battle)(?=[\s\S]*Training)(?=[\s\S]*Deploy solo)/i, soldier: /Terran[\s\S]*Pairing/, gear: /Solo armory/, career: /Accounts are off|Sign in to keep your career/, friends: /This server has no accounts|Sign in to keep a friends list/, replays: /Your last solo battle[\s\S]*Battles on this server[\s\S]*From a file/, guide: /How a battle goes[\s\S]*Two seats[\s\S]*Lifewright/, news: /December 2026[\s\S]*Known problems/, settings: /(?=[\s\S]*Graphics)(?=[\s\S]*Sound)[\s\S]*Move forward/ };
    if (!/new/i.test(await page.innerText('.view[data-view=home]'))) throw new Error('the home screen lacks the latest news');
    await page.screenshot({ path: path.join(out, 'landing-home.png') });
    for (const [id, want] of Object.entries(views)) {
      await menuView(page, id);
      await page.waitForTimeout(250);
      const text = await page.innerText(`.view[data-view=${id}]`);
      if (!want.test(text)) throw new Error(`the ${id} page lacks its content: ${text.slice(0, 300)}`);
      const wide = await page.evaluate((v) => { const e = document.querySelector(`.view[data-view=${v}]`); return e.scrollWidth > e.clientWidth + 1; }, id);
      if (wide) throw new Error(`the ${id} page is wider than its frame`);
      await page.screenshot({ path: path.join(out, `landing-${id}.png`) });
      if (id === 'news' && /For hosts|MAX_MATCHES/.test(text)) throw new Error('notes for hosts are shown to players');
    }
    // a key and an option changed on the menu are there in the battle
    await page.locator('.cb-row', { hasText: 'Autorun' }).locator('.cb-key').first().click();
    await page.keyboard.press('KeyU');
    await page.locator('.cb-opt', { hasText: 'Swing assist' }).locator('input').uncheck();
    await menuView(page, 'guide'); await menuView(page, 'settings');
    if (!/^U$/.test((await page.locator('.cb-row', { hasText: 'Autorun' }).locator('.cb-key').first().innerText()).trim())) throw new Error('the new key was not kept');
    await menuView(page, 'play');
    await page.click('#play-solo');
    await page.waitForFunction(() => window.starfall?.game?.controls?.bindings, null, { timeout: 60000 });
    const got = await page.evaluate(() => { const c = window.starfall.game.controls; return { key: c.bindings.autorun, assist: c.swingAssist }; });
    if (!JSON.stringify(got.key).includes('KeyU') || got.assist !== false) throw new Error(`settings from the menu did not reach the battle: ${JSON.stringify(got)}`);
    await page.goto(base);
    await page.waitForSelector('#menu-nav .ui-tab[data-tab=play]', { timeout: 30000 });
    await page.waitForTimeout(500);
    if (await page.isVisible('#welcome')) throw new Error('the welcome came a second time');
  });

  // The training match (DESIGN §17.22), from the welcome to the win, with the real keys, mouse buttons and screens.
  await scenario(browser, 'training', async (page) => {
    await page.goto(base);
    await page.waitForSelector('#welcome .wl-go', { timeout: 30000 });
    await page.evaluate(() => localStorage.setItem('starfall.nolock', 'true'));
    await page.click('#welcome .wl-go');
    await page.waitForFunction(() => window.starfall?.game?.net.match?.training, null, { timeout: 60000 });
    const D = (fn, arg) => page.evaluate(fn, arg);
    const at = async (id, limit = 60000) => {
      await page.waitForFunction((w) => { const t = window.starfall.game.net.match.training; return t.id === w && !t.done; }, id, { timeout: limit })
        .catch(async () => { throw new Error(`training: "${id}" did not come, at ${await D(() => { const t = window.starfall.game.net.match.training; return `${t.id} ${t.have}/${t.need}`; })}`); });
      await page.waitForTimeout(250);
    };
    const shot = async (id) => { await page.waitForTimeout(300); await page.screenshot({ path: path.join(out, `training-${id}.png`) }); };
    // The view follows a point: `where` is 'mark' (the light), 'foe' or 'hall'; the keys and buttons are pressed for real.
    const look = (where) => D((w) => {
      clearInterval(window.trainLook);
      window.trainLook = w && setInterval(() => {
        const g = window.starfall?.game, m = g?.net?.match; if (!m || !g.soldier) return;
        const me = m.players.get(g.myId), foe = [...m.players.values()].find((p) => p.team !== me.team);
        const to = w === 'foe' ? foe?.pos : w === 'hall' ? m.teams[1 - me.team].stronghold : m.training.state();
        if (to?.x === undefined) return;
        g.soldier.yaw = Math.atan2(-(to.x - g.soldier.pos.x), -(to.z - g.soldier.pos.z)); g.soldier.pitch = g.soldier.rig.pitch = 0;
      }, 30);
    }, where);
    const near = (where, d) => page.waitForFunction(([w, l]) => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId), foe = [...m.players.values()].find((p) => p.team !== me.team);
      const to = w === 'foe' ? foe?.pos : w === 'hall' ? m.teams[1 - me.team].stronghold : m.training.state();
      return to?.x !== undefined && Math.hypot(to.x - g.soldier.pos.x, to.z - g.soldier.pos.z) < l;
    }, [where, d], { timeout: 90000 });
    await at('move'); await page.mouse.move(640, 300); await shot('move');
    await look('mark');
    await page.keyboard.down('KeyW'); await at('sprint'); await shot('sprint');
    await page.keyboard.down('ShiftLeft'); await at('strike'); await page.keyboard.up('ShiftLeft');
    await look('foe'); await near('foe', 2.4); await page.keyboard.up('KeyW'); await shot('strike');
    await page.mouse.down(); await at('guard'); await page.mouse.up();
    await shot('guard');
    await page.mouse.down({ button: 'right' }); await at('break'); await page.mouse.up({ button: 'right' });
    await shot('break');
    const stagger = await D(() => Object.entries(window.starfall.game.actionBar.layout).find(([, id]) => id === 'melee.stagger')?.[0]);
    if (!stagger) throw new Error('Stagger is not on the action bar');
    if (!(await page.innerText('#training-card')).includes('(')) throw new Error(`the card does not name the key: ${await page.innerText('#training-card')}`);
    for (let i = 0; i < 30 && (await D(() => window.starfall.game.net.match.training.id)) === 'break'; i++) { await page.keyboard.press(/\d/.test(stagger) ? `Digit${stagger}` : `Key${stagger}`); await page.waitForTimeout(500); }
    await at('duel'); await shot('duel');
    await D(() => { const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId); [...m.players.values()].find((p) => p.team !== me.team).hp = 20; });   // the fight itself: tests/training.test.js
    await page.keyboard.down('KeyW'); await page.mouse.down(); await at('loot', 90000); await page.mouse.up();
    await look('mark'); await near('mark', 1.6); await page.keyboard.up('KeyW'); await shot('loot');
    for (let i = 0; i < 20 && (await D(() => window.starfall.game.net.match.training.id)) === 'loot'; i++) { await page.keyboard.press('KeyE'); await page.waitForTimeout(400); }
    await look(null);
    await at('chair'); await page.waitForSelector('#respawn:not([hidden]) .take-command', { timeout: 20000 }); await shot('chair');
    await page.click('.take-command');
    await at('hire'); await shot('hire');
    await page.keyboard.press('KeyB');
    await at('build');
    await page.keyboard.press('Digit2'); await page.waitForTimeout(400); await shot('build');
    for (const [x, y] of [[760, 330], [520, 330], [640, 260], [800, 420], [480, 420], [860, 300], [420, 300]]) {
      if (await D(() => [...window.starfall.game.net.match.structures.values()].some((e) => e.type === 'armory'))) break;
      await page.mouse.move(x, y); await page.waitForTimeout(300); await page.mouse.click(x, y); await page.waitForTimeout(500);
    }
    if (!(await D(() => [...window.starfall.game.net.match.structures.values()].some((e) => e.type === 'armory')))) throw new Error('no Armory could be placed with the mouse near the start view');
    await fastForward(page, 12);
    await at('order', 90000); await shot('order');
    await page.mouse.click(700, 320, { button: 'right' });
    await at('leave'); await shot('leave');
    await page.click('#cmd-leave');
    await at('deploy'); await page.waitForSelector('#respawn:not([hidden]) #deploy-btn', { timeout: 20000 }); await shot('deploy');
    await page.waitForFunction(() => !document.getElementById('deploy-btn').disabled, null, { timeout: 30000 });
    await page.click('#deploy-btn');
    await at('siege'); await look('hall'); await page.mouse.move(640, 300); await shot('siege');
    await D(() => { const g = window.starfall.game, m = g.net.match; m.teams[1 - m.players.get(g.myId).team].stronghold.hp = 60; });   // a few swings instead of a minute of them
    await page.keyboard.down('KeyW'); await page.mouse.down();
    await page.waitForFunction(() => window.starfall.game.net.match.over, null, { timeout: 120000 });
    await page.mouse.up(); await page.keyboard.up('KeyW'); await look(null);
    await page.waitForFunction(() => /TRAINING COMPLETE/i.test(document.body.innerText), null, { timeout: 20000 });
    await shot('end');
    const over = await D(() => ({ won: window.starfall.game.net.match.over.winner === window.starfall.game.net.match.players.get(window.starfall.game.myId).team, saved: localStorage.getItem('starfall.training') }));
    if (!over.won || !/done/.test(over.saved)) throw new Error(`the end of the training: ${JSON.stringify(over)}`);
    await page.click('button:has-text("Play a real battle")');
    await page.waitForFunction(() => { const m = window.starfall?.game?.net?.match; return m && !m.training; }, null, { timeout: 60000 });
  });

  // A.6 attack timing bar: visible below the crosshair (cooling, pulse, reload), plus settings toggle.
  await scenario(browser, 'attack-bar', async (page) => {
    await aimStart(page);
    await page.waitForFunction(() => !!window.starfall.game.inputMode, null, { timeout: 8000 });
    await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId), s = g.soldier, sa = me.arsenal;
      me.hp = me.maxHp = 1e6;
      for (const a of [s.arsenal, sa]) { if (!a.items.includes('rail')) a.items.push('rail'); a.ammo.rail = 4; a.reserve = { ...a.reserve, rail: 15 }; a.cur = 'rail'; a.reloading = null; a.nextFire = 0; }
      s.viewModel.set('rail');
    });
    await page.waitForTimeout(150);
    const barState = () => page.evaluate(() => {
      const b = document.getElementById('attack-bar');
      if (!b) return null;
      return {
        hidden: b.hidden,
        state: b.dataset.state,
        pulse: b.dataset.pulse,
        w: parseFloat(b.querySelector('.atkbar-fill')?.style.width || '0'),
        tag: b.querySelector('.atkbar-tag')?.textContent || '',
        ammo: b.querySelector('.atkbar-ammo')?.textContent || '',
      };
    });
    const init = await barState();
    if (!init || init.hidden || init.state !== 'ready' || init.w < 99 || init.ammo !== '4/15') throw new Error(`ready bar expected: ${JSON.stringify(init)}`);

    // Fire a rail shot: bar enters cooling with width < 100%
    await page.mouse.move(640, 360);
    await page.mouse.down();
    await page.waitForFunction(() => document.getElementById('attack-bar')?.dataset.state === 'cooling', null, { timeout: 5000 });
    await page.mouse.up();
    const cool = await barState();
    if (cool.hidden || cool.state !== 'cooling' || !(cool.w >= 0 && cool.w < 95)) throw new Error(`after rail shot, bar should be cooling: ${JSON.stringify(cool)}`);

    // Trigger reload: bar shows reloading state with RELOAD tag and rounds left
    await page.evaluate(() => window.starfall.game.soldier.reload());
    await page.waitForFunction(() => document.getElementById('attack-bar')?.dataset.state === 'reloading', null, { timeout: 5000 });
    const rld = await barState();
    if (rld.hidden || rld.state !== 'reloading' || rld.tag !== 'RELOAD' || !/^\d+\/\d+$/.test(rld.ammo)) throw new Error(`during reload, bar should show reloading + ammo: ${JSON.stringify(rld)}`);

    // Settings toggle in F10 hides and restores the bar
    await page.keyboard.press('F10');
    await page.waitForSelector('[data-combat="attackBar"]', { timeout: 5000 });
    await page.click('[data-combat="attackBar"]');
    await page.keyboard.press('F10');
    await page.waitForTimeout(100);
    const off = await barState();
    if (!off.hidden) throw new Error(`toggling attackBar off should hide the bar: ${JSON.stringify(off)}`);
    await page.keyboard.press('F10');
    await page.waitForSelector('[data-combat="attackBar"]', { timeout: 5000 });
    await page.click('[data-combat="attackBar"]');
    await page.keyboard.press('F10');
    await page.waitForFunction(() => document.getElementById('attack-bar') && !document.getElementById('attack-bar').hidden, null, { timeout: 5000 });
    const backOn = await barState();
    if (backOn.hidden) throw new Error(`toggling attackBar back on should show the bar: ${JSON.stringify(backOn)}`);
  });

  // R0.4: first run shows the soldier tips, dismissal persists across a reload, tips can be shown again; the menu has a
  // How to play panel and a version label that fit the viewport. Run on a desktop and phone-sized viewports.
  const onboardingCheck = async (page, tag) => {
    await page.goto(base);
    await page.evaluate(() => localStorage.clear());
    await page.evaluate((p) => { for (const [k, v] of Object.entries(p)) localStorage.setItem(`starfall.${k}`, JSON.stringify(v)); }, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(base);
    await page.waitForSelector('#prof-picker .prof-card', { state: 'attached', timeout: 30000 });
    const fits = (sel) => page.evaluate((s) => {
      const b = document.querySelector(s).getBoundingClientRect();
      return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: innerWidth, h: innerHeight };
    }, sel);
    const version = await page.textContent('#version');
    if (!/Release 0 · v\d+\.\d+\.\d+/.test(version)) throw new Error(`${tag}: version label is "${version}"`);
    await page.screenshot({ path: path.join(out, `onboarding-menu-${tag}.png`) });
    await menuView(page, 'guide');
    const hp = await fits('.view[data-view=guide]');
    if (hp.l < 0 || hp.r > hp.w + 1 || hp.t < 0 || hp.b > hp.h + 1) throw new Error(`${tag}: How to play overflows ${JSON.stringify(hp)}`);
    await page.screenshot({ path: path.join(out, `onboarding-howto-${tag}.png`) });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page); // deploy
    await page.waitForSelector('.ob-card', { timeout: 20000 });
    const first = await page.textContent('.ob-card');
    if (!/Soldier tips 1 of 6/.test(first)) throw new Error(`${tag}: first card is "${first}"`);
    const cr = await fits('.ob-card');
    if (cr.l < 0 || cr.r > cr.w + 1 || cr.t < 0 || cr.b > cr.h + 1) throw new Error(`${tag}: tip card overflows ${JSON.stringify(cr)}`);
    await page.screenshot({ path: path.join(out, `onboarding-tip-${tag}.png`) });
    await page.click('.ob-card .ob-btn:last-child'); // Next
    if (!/tips 2 of 6/.test(await page.textContent('.ob-card'))) throw new Error(`${tag}: Next did not advance`);
    // The game keeps running under the card: a movement key still reaches it.
    const before = await page.evaluate(() => ({ ...window.starfall.game.soldier.pos }));
    await page.keyboard.down('KeyW'); await page.waitForTimeout(600); await page.keyboard.up('KeyW');
    const after = await page.evaluate(() => ({ ...window.starfall.game.soldier.pos }));
    if (Math.hypot(after.x - before.x, after.z - before.z) < 0.2) throw new Error(`${tag}: the tips card blocked movement`);
    await page.click('.ob-card .ob-btn:first-child'); // Skip tips
    if (await page.isVisible('.ob-card')) throw new Error(`${tag}: card still visible after Skip`);
    await page.reload();
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await page.waitForTimeout(2500);
    if (await page.isVisible('.ob-card')) throw new Error(`${tag}: tips came back after a reload`);
    // Show tips again from the key bindings screen.
    await page.keyboard.press('F10');
    await page.waitForSelector('.cb-panel.sheet', { state: 'visible' });
    await page.screenshot({ path: path.join(out, `onboarding-keys-${tag}.png`) });
    await page.click('.cb-panel footer button:has-text("Show tips again")');
    await page.waitForSelector('.ob-card', { timeout: 5000 });
    if (!/tips 1 of 6/.test(await page.textContent('.ob-card'))) throw new Error(`${tag}: tips did not restart`);
  };
  await scenario(browser, 'onboarding', (page) => onboardingCheck(page, 'desktop'));
  await scenario(browser, 'onboarding-phone', (page) => onboardingCheck(page, 'phone'), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await scenario(browser, 'onboarding-landscape', (page) => onboardingCheck(page, 'landscape'), { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  // R0.8: the Report a bug or idea form, opened from the menu footer, submitted to the local server, confirmation shown.
  const feedbackCheck = async (page, label) => {
    await page.goto(base);
    await setPrefs(page, {});
    await page.goto(base);
    await page.waitForSelector('#open-feedback', { timeout: 30000 });
    await page.click('#open-feedback');
    await page.waitForSelector('.fb-form textarea', { timeout: 5000 });
    await page.screenshot({ path: path.join(out, `feedback-form-${label}.png`) });
    const box = await page.evaluate(() => { const r = document.querySelector('.fb-form').getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: innerWidth, h: innerHeight }; });
    if (box.l < 0 || box.r > box.w + 1 || box.t < 0 || box.b > box.h + 1) throw new Error(`the form does not fit the ${label} screen: ${JSON.stringify(box)}`);
    await page.click('.fb-form button[type=submit]'); // empty: asks for a few words
    if (!/few words/.test(await page.innerText('.fb-status'))) throw new Error('an empty report was not refused in the form');
    const marker = `smoke ${label} ${Date.now()}`;
    await page.check('.fb-form input[value=idea]');
    await page.fill('.fb-form textarea', `Idea from the ${label} smoke run: ${marker}`);
    await page.click('.fb-form button[type=submit]');
    await page.waitForSelector('.fb-done', { timeout: 5000 });
    if (!/Thank you/.test(await page.innerText('.fb-done'))) throw new Error('no confirmation shown');
    await page.screenshot({ path: path.join(out, `feedback-done-${label}.png`) });
    const lines = readFileSync(path.join(feedbackDir, 'feedback.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const rec = lines.find((r) => r.text.includes(marker));
    if (!rec || rec.category !== 'idea' || !rec.diag?.version || rec.contact) throw new Error(`stored report is wrong: ${JSON.stringify(rec)}`);
  };
  await scenario(browser, 'feedback', (page) => feedbackCheck(page, 'desktop'));
  await scenario(browser, 'feedback-phone', (page) => feedbackCheck(page, 'phone'), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  // Desktop-first (owner decision 2026-12-14): a touch-only device gets a notice with "Try anyway" before the menu. Automated
  // browsers skip it, so ?desktoponly forces it here; the name keeps it in the desktop gate.
  await scenario(browser, 'desktop-only-notice', async (page) => {
    await page.goto(`${base}/?desktoponly`);
    await page.waitForSelector('#desktop-only .do-card', { timeout: 15000 });
    const r = await page.evaluate(() => {
      const c = document.querySelector('#desktop-only .do-card').getBoundingClientRect();
      const btns = [...document.querySelectorAll('#desktop-only .do-btn')].map((b) => { const q = b.getBoundingClientRect(); return { text: b.textContent, h: q.height }; });
      return { inside: c.left >= 0 && c.right <= innerWidth && c.top >= 0 && c.bottom <= innerHeight, btns };
    });
    console.log('    notice:', JSON.stringify(r));
    if (!r.inside || r.btns.length !== 2 || r.btns.some((b) => b.h < 40)) throw new Error(`the notice should fit the phone screen with two touch-sized buttons: ${JSON.stringify(r)}`);
    await page.screenshot({ path: path.join(out, 'desktop-only-notice-card.png') });
    await page.click('#desktop-only .do-btn.ghost');
    const after = await page.evaluate(() => ({ gone: !document.getElementById('desktop-only'), stored: localStorage.getItem('starfall.touchOk'), menu: !!document.getElementById('menu') }));
    if (!after.gone || after.stored !== '1' || !after.menu) throw new Error(`"Try anyway" should close the notice, remember it and leave the menu: ${JSON.stringify(after)}`);
  }, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  await scenario(browser, 'game-menu', async (page) => {
    // The in-match Esc menu: Esc with an aim clears it first; Esc with nothing to do opens the menu and pauses the solo match;
    // keys do not reach the game while it is open; Settings opens the F10 screen and comes back; Leave asks twice, then the title.
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await fastForward(page, 30);
    for (let i = 0; i < 6 && !(await page.evaluate(() => window.starfall.game.mode === 'soldier')); i++) { await page.keyboard.press('Space'); await page.waitForTimeout(1200); }
    await page.waitForFunction(() => window.starfall.game.mode === 'soldier' && window.starfall.game.soldier.alive, null, { timeout: 15000 });
    const st = () => page.evaluate(() => {
      const g = window.starfall.game, el = document.getElementById('game-menu');
      return g ? { open: !!el && !el.hidden, paused: !!g.net.paused, time: g.net.match.time, aim: g.target, keys: !!g.keybindScreen.isOpen, inv: !!g.systems.find((s) => s.id === 'inventory')?.state?.open } : { gone: true, menu: !document.getElementById('menu').hidden };
    });
    await page.evaluate(() => window.starfall.game.targeting.self()); // an aim to clear (self: always valid, fog or not)
    const aimed = (await st()).aim;
    await page.keyboard.press('Escape');
    let r = await st();
    if (r.open || r.aim || !aimed) throw new Error(`Esc with an aim should clear it and leave the menu shut: ${JSON.stringify({ ...r, aimed })}`);
    await page.keyboard.press('Escape');
    r = await st();
    if (!r.open || !r.paused) throw new Error(`Esc with nothing to do should open the menu and pause solo: ${JSON.stringify(r)}`);
    await page.waitForTimeout(300);
    const held = r.time;
    await page.keyboard.press('KeyI');
    await page.waitForTimeout(400);
    r = await st();
    if (r.time !== held) throw new Error(`the solo match should hold while the menu is open: ${held} -> ${r.time}`);
    if (r.inv) throw new Error('keys should not reach the game while the menu is open');
    await page.screenshot({ path: path.join(out, 'game-menu-open.png') });
    await page.keyboard.press('Escape');
    r = await st();
    if (r.open || r.paused) throw new Error(`Esc should close the menu and resume: ${JSON.stringify(r)}`);
    await page.keyboard.press('Escape');
    await page.click('[data-gm="settings"]');
    r = await st();
    if (r.open || !r.keys || !r.paused) throw new Error(`Settings should open the controls screen, still paused: ${JSON.stringify(r)}`);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.getElementById('game-menu').hidden, null, { timeout: 3000 });
    await page.click('[data-gm="resume"]');
    r = await st();
    if (r.open || r.paused) throw new Error(`Resume should close the menu: ${JSON.stringify(r)}`);
    await page.keyboard.press('Escape');
    await page.click('[data-gm="leave"]');
    r = await st();
    if (!r.open || r.gone) throw new Error(`the first Leave click should only ask: ${JSON.stringify(r)}`);
    await page.click('[data-gm="leave"]');
    await page.waitForFunction(() => !window.starfall.game && !document.getElementById('menu').hidden, null, { timeout: 5000 });
    await page.screenshot({ path: path.join(out, 'game-menu-left.png') });
  });

  await scenario(browser, 'pperks-draft', async (page) => {
    // Track R (DESIGN §16.5): the personal perk draft. Levels queue picks (the XP strip shows a "perk ready" pip); K opens the
    // three-card picker; 1/2/3 pick, R rerolls with a token; nothing is forced; the picker opens by itself on the respawn screen.
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await fastForward(page, 30);
    for (let i = 0; i < 6 && !(await page.evaluate(() => window.starfall.game.mode === 'soldier')); i++) { await page.keyboard.press('Space'); await page.waitForTimeout(1200); }
    await page.waitForFunction(() => window.starfall.game.mode === 'soldier' && window.starfall.game.soldier.alive, null, { timeout: 15000 });
    const st = () => page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId), P = g.pperksPanel;
      const pip = document.querySelector('.pp-pip');
      return {
        open: P.isOpen, cards: [...document.querySelectorAll('.pp-card')].map((c) => c.dataset.card), offer: m.pperks.offer(me),
        owned: m.pperks.owned(me), queued: m.pperks.queued(me), rerolls: m.pperks.rerolls(me), level: m.pperks.level(me),
        pip: !!pip && !pip.hidden && pip.offsetWidth > 0, strip: document.querySelector('.pp-strip')?.offsetWidth > 0, mode: g.mode,
      };
    });
    let r = await st();
    if (!r.strip || r.pip || r.queued) throw new Error(`a fresh soldier shows the XP strip and no pick: ${JSON.stringify(r)}`);
    await page.evaluate(() => { const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId); while (m.pperks.level(me) < 6) m.pperks.addXp(me, m.pperks.next(me)); });
    await page.waitForTimeout(500);
    r = await st();
    if (!r.pip || r.queued !== 5 || r.open) throw new Error(`five levels queue five picks, show the pip and force nothing: ${JSON.stringify(r)}`);
    await page.screenshot({ path: path.join(out, 'pperks-ready.png') });
    await page.keyboard.press('KeyK');
    await page.waitForTimeout(300);
    r = await st();
    if (!r.open || r.cards.length !== 3 || r.cards.join() !== r.offer.join()) throw new Error(`K opens the picker with the three offered cards: ${JSON.stringify(r)}`);
    await page.screenshot({ path: path.join(out, 'pperks-picker.png') });
    const first = r.offer[1];
    await page.keyboard.press('Digit2');
    await page.waitForTimeout(400);
    r = await st();
    if (r.owned.join() !== first || r.queued !== 4 || r.cards.length !== 3) throw new Error(`key 2 takes the second card and the next offer shows: ${JSON.stringify(r)}`);
    const before = r.offer.join();
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(400);
    r = await st();
    if (r.rerolls !== 0 || r.offer.join() === before || r.cards.join() !== r.offer.join()) throw new Error(`R spends the token and redraws all three: ${JSON.stringify(r)}`);
    for (const k of ['Digit1', 'Digit3', 'Digit1']) { await page.keyboard.press(k); await page.waitForTimeout(350); }
    r = await st();
    if (r.owned.length !== 4 || r.queued !== 1) throw new Error(`three more picks: ${JSON.stringify(r)}`);
    await page.screenshot({ path: path.join(out, 'pperks-build.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    r = await st();
    if (r.open || r.queued !== 1) throw new Error(`Esc closes and keeps the waiting pick: ${JSON.stringify(r)}`);
    // Dying with a pick waiting: the picker opens on the respawn screen.
    await page.evaluate(() => { const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId); m.kill(me, null, 'pistol'); });
    await page.waitForFunction(() => window.starfall.game.mode === 'dead', null, { timeout: 5000 });
    await page.waitForTimeout(500);
    r = await st();
    if (!r.open || r.cards.length !== 3) throw new Error(`the picker opens by itself on the respawn screen: ${JSON.stringify(r)}`);
    await page.screenshot({ path: path.join(out, 'pperks-respawn.png') });
    await page.keyboard.press('Digit1');
    await page.waitForTimeout(900);
    r = await st();
    if (r.queued !== 0 || r.owned.length !== 5 || r.open) throw new Error(`the last pick closes the auto-opened picker: ${JSON.stringify(r)}`);
  });

  await scenario(browser, 'audio', async (page) => {
    // R0.9: the synthesized audio. The context starts on the first gesture, a weapon shot and a footstep play without errors
    // (the scenario's console-error check covers them), the mixer saves, and with no AudioContext at all nothing throws.
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game && window.starfallAudio, null, { timeout: 30000 });
    await deployKey(page); // a user gesture: the audio context may start now (and the soldier deploys)
    await fastForward(page, 30);
    await page.waitForTimeout(800);
    const r = await page.evaluate(async () => {
      const a = window.starfallAudio, state = a.audioState();
      const shot = a.sfx.play('shot.pistol'), step = a.sfx.play('step.ground', null, { scale: 1 }), cue = a.sfx.playCue('ping');
      a.sfx.shot('rail', [0, 0, 0]); a.sfx.step(1); a.sfx.land(true);
      const saved = a.setMix({ master: 0.5, ambient: 0.2 });
      const stored = JSON.parse(localStorage.getItem('starfall.audio'));
      a.setMix({ master: 0.8, ambient: 0.6 });
      return { state, shot, step, cue, saved, stored };
    });
    if (r.state === 'unavailable') console.log('  (no AudioContext in this browser: checked graceful degrade only)');
    else if (r.state !== 'running') throw new Error(`the audio context should be running after a gesture: ${JSON.stringify(r)}`);
    else if (!r.shot || !r.cue) throw new Error(`sounds did not start while the context runs: ${JSON.stringify(r)}`);
    if (r.stored?.master !== 0.5) throw new Error(`the mixer did not save: ${JSON.stringify(r)}`);
    // The options screen has the sliders and the mute box.
    const ui = await page.evaluate(() => {
      window.starfall.game.keybindScreen.open();
      return { sliders: document.querySelectorAll('input[data-sound]').length };
    });
    if (ui.sliders !== 5) throw new Error(`the options screen should have 4 sliders and a mute box: ${JSON.stringify(ui)}`);
    await page.screenshot({ path: path.join(out, 'audio-options.png') });
  });

  // N.10c: the team command UI. A soldier opens the menu (hold ;), rallies by digit, sees the marker and log line, types a
  // slash command, flips the chat filter; the commander appoints a field commander and sets the permission.
  const commandsCheck = async (page, label) => {
    const phone = label === 'phone';
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await fastForward(page, 20);
    await page.waitForFunction(() => window.starfall.game.mode === 'soldier' && window.starfall.game.soldier.alive, null, { timeout: 15000 });
    await page.waitForTimeout(800);
    const rects = (sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent !== null || getComputedStyle(e).position === 'fixed').map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; }), sel);
    const hit = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
    // 1. hold the menu key: the list opens, clear of the minimap, the combat buttons and the tip card
    const t0 = Date.now();
    await page.keyboard.down('Backquote');
    const early = await rects('.cu-menu:not([hidden])');
    if (early.length && Date.now() - t0 < 200) throw new Error(`the command menu flashed open on a quick press (${Date.now() - t0} ms)`); // slower than that is a real long press
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(out, `commands-menu-${label}.png`) });
    const [menu] = await rects('.cu-menu:not([hidden])');
    if (!menu) throw new Error('the command menu did not open on the key');
    for (const sel of ['#mm-wrap', '.ob-card', '#vitals']) for (const r of await rects(sel)) if (r.r - r.l > 4 && hit(menu, r)) throw new Error(`the command menu overlaps ${sel} at ${label}: ${JSON.stringify({ menu, r })}`);
    if (menu.l < 0 || menu.r > (phone ? 390 : 1280) + 1 || menu.t < 0 || menu.b > (phone ? 844 : 720) + 1) throw new Error(`the menu does not fit the ${label} screen: ${JSON.stringify(menu)}`);
    await page.keyboard.press('Digit3'); // long press: rally at where I stand
    await page.keyboard.up('Backquote');
    await page.waitForTimeout(700);
    const here = await page.evaluate(() => { const g = window.starfall.game, a = g.commsUi.state().active, p = g.soldier.pos; return { a, d: a ? Math.hypot(a.x - p.x, a.z - p.z) : null }; });
    if (here.a?.k !== 'rally' || here.d > 2) throw new Error(`the long-press rally is not at the soldier's position: ${JSON.stringify(here)}`);
    await page.evaluate(() => { const s = window.starfall.game.soldier; s.rig.pitch = s.pitch = 1; }); // I stand under the marker (4 m up): look up to see it
    await page.waitForTimeout(400);
    const st = await page.evaluate(() => { const g = window.starfall.game; return { s: g.commsUi.state(), log: document.getElementById('chat-log').innerText, marker: !document.querySelector('.cu-marker:not(.direct)').hidden, open: !document.querySelector('.cu-menu').hidden }; });
    if (st.s.active?.k !== 'rally' || st.s.active.role !== 'player') throw new Error(`the rally did not become the team command: ${JSON.stringify(st.s.active)}`);
    if (st.open) throw new Error('the menu stayed open after the key was released');
    if (!/You: Rally/.test(st.log)) throw new Error(`no log line for the command: ${st.log}`);
    if (!st.marker) throw new Error('no world marker for the active command (the point may be off screen)');
    await page.screenshot({ path: path.join(out, `commands-marker-${label}.png`) });
    // 1b. a tap rallies at my own position (not in combat), and attacks the enemy marked or fought
    await fastForward(page, 8);
    await page.evaluate(() => { const g = window.starfall.game; g.targeting.clear(); g.engaged = null; });
    await page.keyboard.press('Backquote'); // down and up at once: a tap
    await page.waitForTimeout(700);
    const tapR = await page.evaluate(() => { const g = window.starfall.game, a = g.commsUi.state().active, p = g.soldier.pos; return { a, d: a ? Math.hypot(a.x - p.x, a.z - p.z) : null, menu: !document.querySelector('.cu-menu').hidden }; });
    if (tapR.a?.k !== 'rally' || tapR.d > 2 || tapR.menu) throw new Error(`a tap did not rally at the soldier: ${JSON.stringify(tapR)}`);
    await fastForward(page, 8);
    const foe = await page.evaluate(() => { const m = window.starfall.game.net.match; const e = [...m.players.values()].find((p) => p.team !== window.starfall.game.team && p.alive); return e ? `p${e.id}` : null; });
    if (foe) {
      await page.waitForTimeout(1000); // past the local tap cooldown (PRESS.tapCooldown 0.8 s), or the second tap is ignored on a fast machine
      // Snapshots overwrite engaged at 20 Hz and a slow headless frame can starve a forcing timer, so set them and press and
      // release the key (real KeyboardEvents, through the page's own key handlers) in ONE synchronous task: nothing can overwrite them between.
      await page.evaluate((id) => {
        const g = window.starfall.game;
        g.engaged = id;
        const ev = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Backquote', key: '`', bubbles: true, cancelable: true }));
        ev('keydown'); ev('keyup');
      }, foe);
      await page.waitForTimeout(700);
      const tapA = await page.evaluate(() => { const g = window.starfall.game; return { ...g.commsUi.state().active, dbg: { mode: g.mode, alive: g.soldier.alive, chatting: g.chatting, eng: g.engaged } }; });
      if (tapA?.k !== 'attack' || `p${tapA.id}` !== foe) throw new Error(`a tap in combat did not attack the fighting target ${foe}: ${JSON.stringify(tapA)}`);
      await page.evaluate(() => { const g = window.starfall.game; g.targeting.clear(); g.engaged = null; });
    }
    // 2. a typed phrase becomes a command (after the 6 s lock); the chat line is not sent as text
    await fastForward(page, 8);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200); // the chat box takes focus a tick later
    await page.keyboard.type('/defend');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(700);
    const k2 = await page.evaluate(() => window.starfall.game.commsUi.state().active?.k);
    if (k2 !== 'defend') throw new Error(`/defend did not become the team command: ${k2}`);
    // 3. the chat filter: all, orders, bots off; saved
    const chip = await page.innerText('.cu-chip');
    if (chip !== 'Commands: everyone') throw new Error(`permission chip says "${chip}"`);
    await page.click('.cu-filter');
    const f1 = await page.evaluate(() => ({ hide: document.getElementById('chat-log').dataset.hide, saved: localStorage.getItem('starfall.chatfilter') }));
    if (f1.saved !== 'orders' || f1.hide !== 'callout') throw new Error(`orders-only filter wrong: ${JSON.stringify(f1)}`);
    await page.click('.cu-filter');
    const f2 = await page.evaluate(() => ({ hide: document.getElementById('chat-log').dataset.hide, saved: localStorage.getItem('starfall.chatfilter') }));
    if (f2.saved !== 'off' || f2.hide !== 'callout order ack') throw new Error(`filter off wrong: ${JSON.stringify(f2)}`);
    await page.click('.cu-filter'); // back to all
    await page.screenshot({ path: path.join(out, `commands-filter-${label}.png`) });
    // 4. a minimap click with the menu key held pings a rally at that point
    await fastForward(page, 8);
    const mm = await page.evaluate(() => { const r = document.getElementById('minimap').getBoundingClientRect(); return { x: r.left + r.width * 0.7, y: r.top + r.height * 0.4 }; });
    await page.keyboard.down('Backquote');
    await page.mouse.click(mm.x, mm.y);
    await page.keyboard.up('Backquote');
    await page.waitForTimeout(700);
    const ping = await page.evaluate(() => ({ ...window.starfall.game.commsUi.state().active, me: window.starfall.game.myId }));
    if (ping.k !== 'rally' || ping.by !== ping.me) throw new Error(`the minimap ping did not become a rally: ${JSON.stringify(ping)}`);
  };
  await scenario(browser, 'commands', (page) => commandsCheck(page, 'desktop'));
  await scenario(browser, 'commands-phone', (page) => commandsCheck(page, 'phone'), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  await scenario(browser, 'commands-commander', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'commander', team: 1, size: 3 });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    await fastForward(page, 15);
    await page.waitForTimeout(500);
    await page.click('.cu-chip');
    await page.waitForSelector('.cu-panel:not([hidden]) .cu-row button', { timeout: 5000 });
    await page.click('.cu-panel .cu-row button:not(.on)'); // appoint the first soldier
    await page.waitForTimeout(600);
    await page.click('.cu-perms button:nth-of-type(2)'); // field commanders only
    await page.waitForTimeout(600);
    const s = await page.evaluate(() => ({ s: window.starfall.game.commsUi.state(), chip: document.querySelector('.cu-chip').textContent, row: document.querySelector('.cu-panel .cu-row b').textContent }));
    if (s.s.fields.length !== 1 || s.s.perm !== 'field' || s.chip !== 'Commands: field commanders' || !s.row.startsWith('◆')) throw new Error(`appoint or permission did not stick: ${JSON.stringify(s)}`);
    // The Gather button beside a soldier sends them a direct order.
    await page.click('.cu-panel .cu-row button.cu-gather');
    await page.waitForFunction(() => window.starfall.game.net.match.comms.stats.direct > 0, null, { timeout: 5000 });
    await page.screenshot({ path: path.join(out, 'commands-commander.png') });
  });

  // N.10d: focus marks. An enemy soldier is put in front of me; I aim at it and press the mark key (Alt+Q): the team mark
  // arrives, the chevron with my name shows over it, and pressing it again clears it.
  await scenario(browser, 'focus-mark', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await fastForward(page, 20);
    await page.waitForFunction(() => window.starfall.game.mode === 'soldier' && window.starfall.game.soldier.alive, null, { timeout: 15000 });
    const id = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = g.soldier.pos, e = g.camera.matrixWorld.elements;
      const f = [-e[8], -e[10]], n = Math.hypot(...f) || 1;
      const q = [...m.players.values()].find((p) => p.team !== g.team && p.role === 'soldier' && p.alive);
      q.bot = null; q.hp = q.maxHp = 1e9;
      const x = me.x + (f[0] / n) * 16, z = me.z + (f[1] / n) * 16;
      q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2;
      for (let i = 0; i < 6; i++) m.tick(0.05);
      return `p${q.id}`;
    });
    await page.waitForTimeout(500);
    await page.evaluate((t) => window.starfall.game.targeting.select(t), id);
    await page.waitForTimeout(300);
    await page.keyboard.press('Alt+KeyQ');
    await page.waitForTimeout(800);
    const st = await page.evaluate(() => {
      const g = window.starfall.game, mine = g.focusMarks.marks().find((x) => x.by === g.myId);
      const node = [...document.querySelectorAll('.fm-mark')].find((n) => !n.hidden);
      return { mine, server: g.net.match.focus.marksOf(g.team).map((x) => x.id), chevron: node ? node.innerText : null, log: document.getElementById('chat-log').innerText };
    });
    if (st.mine?.id !== id || !st.server.includes(id)) throw new Error(`the mark key did not mark the target: ${JSON.stringify(st)}`);
    if (!st.chevron || !/Your mark/.test(st.chevron)) throw new Error(`no chevron over the marked enemy: ${JSON.stringify(st)}`);
    if (!/You marked/.test(st.log)) throw new Error('no log line for the mark');
    await page.screenshot({ path: path.join(out, 'focus-mark-on.png') });
    await page.keyboard.press('Alt+KeyQ'); // again on my own mark: cleared
    await page.waitForTimeout(600);
    const after = await page.evaluate(() => window.starfall.game.focusMarks.marks().filter((x) => x.by === window.starfall.game.myId).length);
    if (after !== 0) throw new Error('pressing the mark key on my own mark should clear it');
    await page.keyboard.press('Alt+KeyF'); // the squad key: only my squad sees it
    await page.waitForTimeout(800);
    const sq = await page.evaluate(() => {
      const g = window.starfall.game, mine = g.focusMarks.marks().find((x) => x.by === g.myId);
      const node = [...document.querySelectorAll('.fm-mark')].find((n) => !n.hidden);
      return { sq: mine?.sq, mySquad: g.squads.mine(), chevron: node ? node.innerText : null };
    });
    if (sq.sq === null || sq.sq !== sq.mySquad || !/squad/i.test(sq.chevron ?? '')) throw new Error(`the squad key should mark for my squad: ${JSON.stringify(sq)}`);
    await page.screenshot({ path: path.join(out, 'focus-mark-squad.png') });
  });

  // N.5d: the Team Locker button in the services screen, put and take, and the commander's panel.
  await scenario(browser, 'locker', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await fastForward(page, 6);
    await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, p = m.players.get(g.myId), inv = m.inventory;
      for (const tier of [1, 2]) inv.give(p, inv.newItem({ base: 'armor.weave.chest', tier }));
      inv.give(p, inv.newItem({ base: 'armor.weave.chest', tier: 1 }, { found: false }));
    });
    const near = await page.evaluate(() => { const m = window.starfall.game.net.match; return m.services.canUseServices(m.players.get(window.starfall.game.myId)); });
    if (!near) throw new Error('the soldier did not spawn within the services range');
    await page.evaluate(() => window.starfall.game.net.send({ t: 'svc', on: true }));
    await page.waitForTimeout(600);
    if (!(await page.locator('.svc-actions .lk-open').count())) {
      const dbg = await page.evaluate(() => { const g = window.starfall.game, m = g.net.match, p = m.players.get(g.myId); return JSON.stringify({ open: m.services.isOpen(p), d: m.services.strongholdDistance(p), alive: p.alive, svc: g.systems.find((x) => x.id === 'services').state, mode: g.mode, panel: !!document.querySelector('.svc-panel:not([hidden])') }); });
      throw new Error(`services screen not open: ${dbg}`);
    }
    await page.locator('.svc-actions .lk-open').click();
    await page.waitForTimeout(400);
    // Teammate bots at the stronghold take free locker items at once (bot-locker.js): send them off so the put stays to be seen.
    await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, s = m.teams[g.team].stronghold;
      for (const q of m.players.values()) if (q.bot && q.team === g.team && q.alive) { q.pos.x = s.x * 0.5; q.pos.z = s.z * 0.5; q.pos.y = m.terrain.heightAt(q.pos.x, q.pos.z) + 0.2; }
    });
    const puts = await page.locator('.lk-put').count();
    if (puts !== 2) throw new Error(`expected 2 found pack items to put in the locker, got ${puts}`);
    await page.locator('.lk-put').first().click();
    await page.waitForTimeout(500);
    const inLocker = await page.evaluate(() => window.starfall.game.net.match.locker.list(window.starfall.game.team).length);
    if (inLocker !== 1) throw new Error(`the locker should hold 1 item, holds ${inLocker}`);
    await page.screenshot({ path: path.join(out, 'locker.png') });
    // The AI commander may already have reserved the item for a teammate (commander-locker): clear it, so this soldier may take it.
    await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match;
      for (const e of m.locker.list(g.team)) if (e.res) m.locker.reserve(g.team, e.id, null);
    });
    await page.waitForFunction(() => { const b = document.querySelector('.lk-take'); return b && !b.disabled; }, null, { timeout: 5000 });
    await page.locator('.lk-take').first().click();
    await page.waitForTimeout(500);
    const after = await page.evaluate(() => window.starfall.game.net.match.locker.list(window.starfall.game.team).length);
    if (after !== 0) throw new Error('taking the item left it in the locker');
  });

  // D.1: the gear panel shows the attune ring and lock, and tier 3+ gear is greyed away from base.
  await scenario(browser, 'death-drop', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    await page.keyboard.press('Space');
    await fastForward(page, 6);
    await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, p = m.players.get(g.myId), inv = m.inventory;
      inv.give(p, inv.newItem({ base: 'armor.weave.chest', tier: 1 }));
      inv.give(p, inv.newItem({ base: 'implant.optic', tier: 2 }));
      inv.give(p, inv.newItem({ base: 'implant.breacher', tier: 4 }));
    });
    // the tier 1 item attunes at 120 s, the others are on their way (the soldier is kept alive: a death would drop one)
    await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, p = m.players.get(g.myId);
      for (let i = 0; i < 150 * 20 && !m.over; i++) { p.hp = p.maxHp; m.tick(0.05); }
    });
    await page.evaluate(() => {
      const g = window.starfall.game, p = g.net.match.players.get(g.myId);
      p.pos.x += 150; p.pos.y = g.net.match.terrain.heightAt(p.pos.x, p.pos.z);
    });
    await fastForward(page, 1);
    await page.keyboard.press('KeyI');
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => ({ att: document.querySelectorAll('.inv-slot.attuned').length, ring: document.querySelectorAll('.inv-att.ring').length, locked: document.querySelectorAll('.inv-slot.locked').length }));
    if (r.att < 1 || r.ring < 1 || r.locked < 1) throw new Error(`expected an attuned item, an attuning ring and a locked tier 4 item: ${JSON.stringify(r)}`);
    await page.screenshot({ path: path.join(out, 'death-drop.png') });
  });

  await scenario(browser, 'locker-phone', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await fastForward(page, 6);
    await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, p = m.players.get(g.myId), inv = m.inventory;
      m.locker.setRule(g.team, 'reserved');
      inv.give(p, inv.newItem({ base: 'armor.weave.chest', tier: 2 }));
      m.locker.put(p, inv.invOf(p).pack.find(Boolean).uid);
      inv.give(p, inv.newItem({ base: 'armor.weave.chest', tier: 1 }));
      g.net.send({ t: 'svc', on: true });
    });
    await page.waitForTimeout(600);
    await page.locator('.svc-actions .lk-open').click();
    await page.waitForTimeout(400);
    const box = await page.evaluate(() => { const r = document.querySelector('.lk-panel').getBoundingClientRect(); return { l: r.left, r: r.right, w: innerWidth }; });
    if (box.l < -1 || box.r > box.w + 1) throw new Error(`the locker sheet overflows the phone screen: ${JSON.stringify(box)}`);
    await page.screenshot({ path: path.join(out, 'locker-phone.png') });
  }, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  await scenario(browser, 'locker-commander', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'commander', team: 1, size: 3 });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    await fastForward(page, 15);
    await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, bot = [...m.players.values()].find((q) => q.bot && q.team === g.team && q.role === 'soldier' && q.alive);
      const s = m.teams[bot.team].stronghold;
      for (let d = 0; d < 80 && !(m.services.strongholdDistance(bot) <= 5); d++) { const x = s.x + d; bot.pos = { x, y: m.terrain.heightAt(x, s.z), z: s.z }; }
      m.inventory.give(bot, m.inventory.newItem({ base: 'armor.weave.chest', tier: 2 }));
      m.locker.setRule(g.team, 'reserved'); // else a bot at the stronghold takes the item at once
      const r = m.locker.put(bot, m.inventory.invOf(bot).pack.find(Boolean).uid);
      if (r) throw new Error(`bot put refused: ${r} (distance ${m.services.strongholdDistance(bot)})`);
    });
    await page.waitForTimeout(800);
    const btn = page.locator('.inv-cmd .lk-open');
    if ((await btn.count()) !== 1) throw new Error('the commander has no Team locker button');
    await btn.click();
    await page.waitForTimeout(400);
    if ((await page.locator('.lk-res').count()) !== 1) {
      const dbg = await page.evaluate(() => { const g = window.starfall.game, m = g.net.match; return JSON.stringify({ list: m.locker.list(g.team).length, st: g.systems.find((x) => x.id === 'locker').state.items.length, open: g.systems.find((x) => x.id === 'locker').state.open, mode: g.mode }); });
      throw new Error(`the commander should see one reserve dropdown: ${dbg}`);
    }
    await page.selectOption('.lk-res', 'prof:lifewright');
    await page.waitForTimeout(500);
    const res = await page.evaluate(() => JSON.stringify(window.starfall.game.net.match.locker.list(window.starfall.game.team)[0]?.res));
    if (!/lifewright/.test(res)) throw new Error(`reservation not applied: ${res}`);
    await page.screenshot({ path: path.join(out, 'locker-commander.png') });
  });

  // P4.2: the Vault. A soldier next to the team's finished Vault gets the prompt, banks an item through the sheet (4 s channel) and
  // withdraws it again; the commander sees the contents in a sheet of his own. Desktop and phone.
  const vaultCheck = async (page, kind) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await deployKey(page);
    await fastForward(page, 6);
    const placed = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, team = g.team, p = m.players.get(g.myId), home = m.teams[team].stronghold;
      m.teams[team].flux = 3000;
      for (let i = 0; i < 60; i++) {
        const a = i * 0.9, r = 16 + (i % 4) * 4, s = m.build(team, 'vault', home.x + Math.sin(a) * r, home.z + Math.cos(a) * r, 0);
        if (typeof s === 'object') { s.progress = 1; s.site = null; s.hp = s.max ?? s.hp; return { id: s.id, x: s.x, z: s.z, ok: !!m.vault.structure(team) }; }
      }
      return null;
    });
    if (!placed?.ok) throw new Error(`could not place a Vault: ${JSON.stringify(placed)}`);
    await page.evaluate((v) => {
      const g = window.starfall.game, m = g.net.match, p = m.players.get(g.myId), inv = m.inventory;
      const x = v.x + 5, z = v.z; p.pos = { x, y: m.terrain.heightAt(x, z), z };
      inv.give(p, inv.newItem({ base: 'armor.weave.chest', tier: 2 }));
      inv.give(p, inv.newItem({ base: 'armor.weave.chest', tier: 1 }));
    }, placed);
    await fastForward(page, 1);
    await page.waitForTimeout(800);
    const prompt = await page.evaluate(() => ({ shown: !!document.querySelector('.vt-prompt:not([hidden])'), st: window.starfall.game.systems.find((x) => x.id === 'vault').state.up }));
    if (!prompt.shown) throw new Error(`the Vault prompt should show next to the Vault: ${JSON.stringify(prompt)}`);
    if (kind === 'phone') await page.locator('.vt-prompt').click(); else await page.keyboard.press('Alt+KeyV');
    await page.waitForTimeout(400);
    if ((await page.locator('.vt-bank').count()) < 2) throw new Error('the Vault sheet should list the pack items with Bank buttons');
    const box = await page.evaluate(() => { const r = document.querySelector('.vt-panel').getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: innerWidth, h: innerHeight }; });
    if (box.l < -1 || box.r > box.w + 1 || box.t < -1 || box.b > box.h + 1) throw new Error(`the Vault sheet overflows the screen: ${JSON.stringify(box)}`);
    await page.screenshot({ path: path.join(out, `vault-${kind}-sheet.png`) });
    await page.locator('.vt-bank').first().click();
    await page.waitForTimeout(300);
    if (!(await page.locator('.vt-chan').count())) throw new Error('the 4 s channel should show in the sheet');
    await page.screenshot({ path: path.join(out, `vault-${kind}-channel.png`) });
    await fastForward(page, 5);
    await page.waitForTimeout(500);
    const banked = await page.evaluate(() => window.starfall.game.net.match.vault.list(window.starfall.game.team).length);
    if (banked !== 1) throw new Error(`one item should be banked, got ${banked}`);
    if ((await page.locator('.vt-take').count()) !== 1) throw new Error('the banked item should offer Withdraw');
    await page.screenshot({ path: path.join(out, `vault-${kind}-banked.png`) });
    await page.locator('.vt-take').click();
    await fastForward(page, 5);
    await page.waitForTimeout(500);
    const back = await page.evaluate(() => window.starfall.game.net.match.vault.list(window.starfall.game.team).length);
    if (back !== 0) throw new Error(`the withdrawn item should leave the Vault, ${back} left`);
    if ((await page.locator('.vt-take').count()) !== 0) throw new Error('the sheet should be empty again');
  };
  await scenario(browser, 'vault', (page) => vaultCheck(page, 'desktop'));
  await scenario(browser, 'vault-phone', (page) => vaultCheck(page, 'phone'), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  await scenario(browser, 'vault-commander', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'commander', team: 1, size: 3 });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    await page.evaluate(() => { window.starfall.game.net.match.teams[window.starfall.game.team].flux = 3000; });
    await page.keyboard.press('Minus');
    const picking = await page.evaluate(() => window.starfall.game.commanderCtl.placing?.type ?? null);
    await page.keyboard.press('Escape');
    if (picking !== 'vault') throw new Error(`the - key should pick the Vault: ${picking}`);
    await page.waitForSelector('#cmd-build .bb[data-type="vault"]', { state: 'attached', timeout: 15000 }).catch(() => {});
    if (!(await page.locator('#cmd-build .bb[data-type="vault"]').count())) throw new Error('the Vault is missing from the build menu');
    const tip = await page.locator('#cmd-build .bb[data-type="vault"]').getAttribute('title');
    if (!/250|Team stash/.test(`${tip}`)) throw new Error(`the Vault button needs its blurb: ${tip}`);
    await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, team = g.team, home = m.teams[team].stronghold;
      for (let i = 0; i < 60; i++) {
        const a = i * 0.9, r = 16 + (i % 4) * 4, s = m.build(team, 'vault', home.x + Math.sin(a) * r, home.z + Math.cos(a) * r, 0);
        if (typeof s === 'object') { s.progress = 1; s.site = null; g.commanderCtl.focus(s.x, s.z); g.commanderCtl.height = 45; g.commanderCtl.selected = s.id; break; }
      }
      // A pet profession deploys its beast or drone soon after it spawns, and that cast would break the bank channel: take another
      // bot if there is one, else hold this one by the Vault until its pet is out and no cast is running.
      const pet = (q) => ['dronewright', 'beastcaller'].includes(q.prof);
      const mates = [...m.players.values()].filter((q) => q.bot && q.team === team && q.role === 'soldier' && q.alive);
      const bot = mates.find((q) => !pet(q)) ?? mates[0];
      const v = m.vault.structure(team), x = v.x + 4;
      bot.pos = { x, y: m.terrain.heightAt(x, v.z), z: v.z };
      const at = { ...bot.pos }; // the bot would walk off and break the channel: hold it there
      const busy = () => m.actions?.casting?.(bot) || (pet(bot) && !m.pets?.of?.(bot));
      for (let i = 0; i < 400 && busy(); i++) { bot.pos = { ...at }; m.tick(0.05); }
      // The bot's own brain would break the channel (a cast, a trip to the services): it stands still while it banks. Try a few times,
      // with a fresh item each time (given and banked in the same tick).
      const brain = bot.bot; bot.bot = null;
      for (let k = 0; k < 5 && !m.vault.stats.banked; k++) {
        const item = m.inventory.newItem({ base: 'armor.weave.chest', tier: 2 });
        m.inventory.give(bot, item);
        const r = m.vault.bank(bot, item.uid);
        if (r) throw new Error(`bot bank refused: ${r}`);
        for (let i = 0; i < 100 && m.vault.channeling(bot); i++) { bot.pos = { ...at }; m.tick(0.05); }
      }
      bot.bot = brain;
    });
    await page.waitForTimeout(1200);
    const btn = page.locator('.inv-cmd .vt-open');
    if ((await btn.count()) !== 1) throw new Error('the commander has no Vault button');
    await btn.click();
    await page.waitForTimeout(400);
    const vrows = await page.locator('.vt-row').count(), vacts = await page.locator('.vt-bank, .vt-take').count();
    if (vrows !== 1 || vacts !== 0) throw new Error(`the commander should see one read-only Vault row: ${vrows} rows, ${vacts} buttons; ${await page.evaluate(() => JSON.stringify({ held: window.starfall.game.net.match.vault?.debug?.() ?? null, text: document.querySelector('.vt-held')?.innerText.slice(0, 200) }))}`);
    await page.screenshot({ path: path.join(out, 'vault-commander.png') });
  });

  // L.1: the commander marks an enemy from the top-down view (key and button), the chevron draws there, and J opens the locker.
  // Controller support (client/src/gamepad.js): a fake standard gamepad drives the menu, the soldier, the game menu and the
  // commander's view. Only the pad is used to get into the match and play.
  await scenario(browser, 'gamepad', async (page) => {
    await page.addInitScript(() => {
      const names = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', 'Up', 'Down', 'Left', 'Right'];
      const pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: names.map(() => ({ pressed: false, value: 0 })) };
      navigator.getGamepads = () => [pad];
      window.__pad = {
        set(name, on) { pad.buttons[names.indexOf(name)] = { pressed: on, value: on ? 1 : 0 }; },
        axes(lx, ly, rx, ry) { pad.axes = [lx, ly, rx, ry]; },
      };
    });
    const set = (name, on) => page.evaluate(([n, v]) => window.__pad.set(n, v), [name, on]);
    const axes = (...a) => page.evaluate((v) => window.__pad.axes(...v), a);
    const tap = async (name) => { await set(name, true); await page.waitForTimeout(250); await set(name, false); await page.waitForTimeout(250); };
    // Put the controller's pointer on a control with the sticks' own path: the d-pad and left stick are slow to aim in a test,
    // so steer until the pointer is inside the control.
    const pointAt = async (selector) => {
      let box = null;
      for (let i = 0; i < 20 && !box; i++) box = await page.locator(selector).first().boundingBox(); // the build bar is rebuilt every second
      if (!box) throw new Error(`not on screen: ${selector}`);
      const goal = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      for (let i = 0; i < 200; i++) {
        const at = await page.evaluate(() => { const m = /translate\(([\d.]+)px, ([\d.]+)px\)/.exec(document.getElementById('pad-cursor').style.transform); return m ? { x: +m[1], y: +m[2] } : { x: innerWidth / 2, y: innerHeight / 2 }; });
        const dx = goal.x - at.x, dy = goal.y - at.y, d = Math.hypot(dx, dy);
        if (d < Math.min(box.width, box.height) / 3 + 2) { await axes(0, 0, 0, 0); return; }
        const k = Math.min(1, 0.25 + d / 600);
        await axes((dx / d) * k, (dy / d) * k, 0, 0);
        await sleep(40);
        await axes(0, 0, 0, 0);
      }
      throw new Error(`the pointer never reached ${selector}`);
    };
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
    await page.goto(base);
    await menuView(page, 'play');
    await page.waitForSelector('#play-solo', { timeout: 30000 });
    await tap('Down'); // wakes the pad: the pointer shows
    if (await page.evaluate(() => document.getElementById('pad-cursor').hidden)) throw new Error('no controller pointer on the menu');
    for (let i = 0; i < 4 && await page.locator('.ob-back:not([hidden])').count(); i++) await tap('B'); // the first-visit welcome
    await pointAt('#play-solo');
    await tap('A');
    await page.waitForFunction(() => window.starfall?.game?.mode === 'dead', null, { timeout: 60000 });
    await page.waitForTimeout(1000);
    await tap('X'); // deploy
    await fastForward(page, 40);
    await page.waitForFunction(() => window.starfall.game.mode === 'soldier' && window.starfall.game.soldier.alive, null, { timeout: 30000 });
    await page.waitForTimeout(500);
    const state = () => page.evaluate(() => { const g = window.starfall.game, s = g.soldier; return { x: s.pos.x, z: s.pos.z, yaw: s.yaw, zoom: s.rig.zoomTarget, cursor: !document.getElementById('pad-cursor').hidden }; });
    await page.evaluate(() => { window.__shots = 0; const g = window.starfall.game, send = g.net.send.bind(g.net); g.net.send = (m) => { if (m.t === 'shot' || m.t === 'swing') window.__shots++; send(m); }; });
    const before = await state();
    if (before.cursor) throw new Error('the pointer stays on screen while fighting');
    await axes(0, -1, 0, 0); await page.waitForTimeout(1200); await axes(0, 0, 0.9, 0); await page.waitForTimeout(600); await axes(0, 0, 0, 0);
    const after = await state();
    if (Math.hypot(after.x - before.x, after.z - before.z) < 2) throw new Error(`the left stick did not move the soldier: ${JSON.stringify([before, after])}`);
    if (Math.abs(after.yaw - before.yaw) < 0.3) throw new Error(`the right stick did not turn the view: ${JSON.stringify([before, after])}`);
    await set('RT', true); await page.waitForTimeout(1500); await set('RT', false);
    if (!(await page.evaluate(() => window.__shots))) throw new Error('RT did not attack');
    await tap('R3');
    if ((await state()).zoom <= 0) throw new Error('R3 did not zoom out');
    await page.screenshot({ path: path.join(out, 'gamepad-soldier.png') });
    await tap('Start');
    await page.waitForSelector('#game-menu:not([hidden])', { timeout: 5000 });
    await pointAt('[data-gm="settings"]');
    await tap('A');
    await page.waitForSelector('.cb-backdrop:not([hidden]) .cb-pad', { timeout: 5000 });
    await page.screenshot({ path: path.join(out, 'gamepad-settings.png') });
    await tap('B');
    await page.waitForSelector('#game-menu:not([hidden])', { timeout: 5000 });
    await tap('B');
    await page.waitForSelector('#game-menu', { state: 'hidden', timeout: 5000 });
    await tap('Down'); // gear window
    await page.waitForSelector('.inv-backdrop:not([hidden])', { timeout: 5000 });
    await tap('B');
    await page.waitForSelector('.inv-backdrop', { state: 'hidden', timeout: 5000 });

    // Holding d-pad left opens the team commands: A moves the highlight, letting go sends it.
    await page.evaluate(() => { window.__cmds = []; const g = window.starfall.game, send = g.net.send.bind(g.net); g.net.send = (m) => { if (m.t === 'cmd') window.__cmds.push(m.k); send(m); }; });
    await set('Left', true);
    await page.waitForSelector('.cu-menu:not([hidden])', { timeout: 8000 });
    await tap('A'); await tap('A'); // second entry: defend
    await set('Left', false);
    await page.waitForFunction(() => window.__cmds.includes('defend'), null, { timeout: 8000 })
      .catch(async () => { throw new Error(`the held command menu sent ${await page.evaluate(() => window.__cmds.join())}`); });

    // Holding X repairs a damaged building, as holding E does.
    const by = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      m.workers.order(me.team, null, { k: 'hold' });
      m.teams[me.team].flux = 900;
      for (const q of m.players.values()) if (q !== me) { q.pos.x = -200; q.pos.z = -200; }
      const s = [...m.structures.values()].find((q) => q.team === me.team && q.type === 'sentry' && q.progress >= 1);
      s.hp = s.maxHp * 0.7; m.dirty.add(s.id);
      const d = Math.hypot(s.x, s.z) || 1;
      me.pos.x = s.x - s.x / d * 3.5; me.pos.z = s.z - s.z / d * 3.5; me.pos.y = m.terrain.heightAt(me.pos.x, me.pos.z) + 0.2; me.vel.x = me.vel.z = 0; me.lastHurt = -99;
      me.hp = me.maxHp;
      g.soldier.pos.set(me.pos.x, me.pos.y, me.pos.z);
      g.soldier.yaw = Math.atan2(-(s.x - me.pos.x), -(s.z - me.pos.z));
      return m.construction.stats.repairedBySoldiers;
    });
    await page.waitForFunction(() => /Hold to repair/.test(window.starfall.game.systems.find((x) => x.id === 'construction').state.text ?? ''), null, { timeout: 8000 })
      .catch(async () => { throw new Error(`no repair prompt: ${JSON.stringify(await page.evaluate(() => { const g = window.starfall.game, me = g.net.match.players.get(g.myId); return { mode: g.mode, alive: me.alive, paused: g.gameMenu?.open, text: g.systems.find((x) => x.id === 'construction').state.text, at: [me.pos.x, me.pos.z, g.soldier.pos.x, g.soldier.pos.z], inv: !!document.querySelector('.inv-prompt:not([hidden])'), gth: !!document.querySelector('.gth-prompt:not([hidden])'), sentry: [...g.net.match.structures.values()].filter((q) => q.team === me.team && q.type === 'sentry').map((q) => [q.x, q.z, q.hp, q.maxHp, q.progress]) }; }))}`); });
    await set('X', true);
    await page.waitForFunction((n) => window.starfall.game.net.match.construction.stats.repairedBySoldiers > n + 5, by, { timeout: 15000 });
    await set('X', false);

    // The hotbar page in Settings: A picks an action and a slot, X (right click) clears the slot.
    await page.goto(base);
    await page.waitForSelector('#menu-nav .ui-tab[data-tab="settings"]', { timeout: 30000 });
    await tap('Down');
    for (let i = 0; i < 4 && await page.locator('.ob-back:not([hidden])').count(); i++) await tap('B');
    await pointAt('#menu-nav .ui-tab[data-tab="settings"]');
    await tap('A');
    await page.waitForSelector('.hb-panel .hb-bar', { timeout: 5000 });
    const slotHas = () => page.evaluate(() => !!document.querySelector('.hb-bar [data-slot="4"] .ab-icon'));
    await pointAt('.hb-book .ab-entry');
    await tap('A');
    await pointAt('.hb-bar [data-slot="4"]');
    await tap('A');
    if (!(await slotHas())) throw new Error('A did not put the action on the slot');
    await tap('X');
    if (await slotHas()) throw new Error('X did not clear the slot');

    // The practice yard: Back brings out the pointer, the setup sheet's lists change with the d-pad, B closes it.
    await page.goto(`${base}/`);
    await setPrefs(page, { role: 'soldier', yardMode: 'dummy', nolock: true });
    await page.goto(`${base}/`);
    await menuView(page, 'play');
    await page.waitForSelector('#play-duel', { timeout: 30000 });
    await tap('Down');
    for (let i = 0; i < 4 && await page.locator('.ob-back:not([hidden])').count(); i++) await tap('B');
    await page.locator('#play-duel').scrollIntoViewIfNeeded();
    await pointAt('#play-duel');
    await tap('A');
    await page.waitForFunction(() => window.starfall?.game?.mode === 'soldier' && window.starfall.game.soldier.alive, null, { timeout: 60000 });
    await page.waitForSelector('#practice-panel', { timeout: 15000 });
    await tap('Back');
    await pointAt('#practice-panel button');
    await tap('A');
    await page.waitForSelector('.pr-sheet:not([hidden])', { timeout: 5000 });
    const picked = () => page.evaluate(() => [...document.querySelectorAll('.pr-sheet select')].map((s) => s.selectedIndex).join());
    const was = await picked();
    await pointAt('.pr-sheet select >> nth=1');
    await tap('Right');
    if (await picked() === was) throw new Error('the d-pad did not change the list');
    await page.screenshot({ path: path.join(out, 'gamepad-practice.png') });
    await tap('B');
    await page.waitForSelector('.pr-sheet', { state: 'hidden', timeout: 5000 });

    // The commander's view: pan, turn, zoom, and place a building from the build bar.
    await setPrefs(page, { role: 'commander', team: 1, size: 3 });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game?.mode === 'commander', null, { timeout: 60000 });
    await page.waitForTimeout(1500);
    const cam = () => page.evaluate(() => { const c = window.starfall.game.commanderCtl; return { x: c.target.x, y: c.target.y, yaw: c.yaw, h: c.height, placing: c.placing?.type ?? null }; });
    const c0 = await cam();
    await axes(0, 0, 0, -1); await set('LB', true); await set('LT', true); await page.waitForTimeout(800);
    await axes(0, 0, 0, 0); await set('LB', false); await set('LT', false); await page.waitForTimeout(300);
    const c1 = await cam();
    if (Math.hypot(c1.x - c0.x, c1.y - c0.y) < 5 || c1.yaw === c0.yaw || c1.h <= c0.h) throw new Error(`pan, turn or zoom did nothing: ${JSON.stringify([c0, c1])}`);
    await page.waitForSelector('#cmdbar button:visible', { timeout: 30000 });
    await pointAt('#cmdbar button:visible');
    await tap('A');
    if (!(await cam()).placing) throw new Error('A on a build button did not start placing');
    await page.screenshot({ path: path.join(out, 'gamepad-commander.png') });
    await tap('B');
    if ((await cam()).placing) throw new Error('B did not cancel the building');
  });

  await scenario(browser, 'commander-mark', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'commander', team: 1, size: 3 });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    await fastForward(page, 8);
    const id = await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, c = g.commanderCtl.target;
      g.commanderCtl.height = 60;
      const q = [...m.players.values()].find((p) => p.team !== g.team && p.role === 'soldier' && p.alive);
      q.bot = null; q.hp = q.maxHp = 1e9;
      const x = c.x + 40, z = c.y + 12; // beside the stronghold, in the open
      q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2;
      for (let i = 0; i < 6; i++) m.tick(0.05);
      return `p${q.id}`;
    });
    await page.waitForTimeout(1200);
    const at = await page.evaluate((t) => { const g = window.starfall.game, a = g.posOf(t), p = a && g.project(a[0], a[1], a[2]); return p; }, id);
    if (!at) throw new Error('the enemy soldier is not on screen in the commander view');
    await page.mouse.move(at.x, at.y);
    await page.waitForTimeout(300);
    await page.keyboard.press('Alt+KeyQ');
    await page.waitForTimeout(800);
    const st = await page.evaluate(() => {
      const g = window.starfall.game, mine = g.focusMarks.marks().find((x) => x.by === g.myId);
      const node = [...document.querySelectorAll('.fm-mark')].find((n) => !n.hidden);
      const b = document.querySelector('#cmdbar .fm-btn');
      return { mine, server: g.net.match.focus.marksOf(g.team).map((x) => x.id), chevron: node ? node.innerText : null, btn: b ? b.textContent : null };
    });
    if (st.mine?.id !== id || !st.server.includes(id)) throw new Error(`the mark key did not mark the hovered enemy: ${JSON.stringify(st)}`);
    if (!st.chevron || !/Your mark/.test(st.chevron)) throw new Error(`no chevron in the commander view: ${JSON.stringify(st)}`);
    if (!/Clear mark/.test(st.btn ?? '')) throw new Error(`the command bar button should offer to clear: ${JSON.stringify(st)}`);
    await page.screenshot(); // headless software rendering: the first capture after the mark can show the previous paint
    await page.screenshot({ path: path.join(out, 'commander-mark.png') });
    await page.mouse.move(40, 360); // off the enemy: the button clears my own mark
    await page.locator('#cmdbar .fm-btn').click();
    await page.waitForTimeout(600);
    const left = await page.evaluate(() => window.starfall.game.focusMarks.marks().filter((x) => x.by === window.starfall.game.myId).length);
    if (left !== 0) throw new Error('the Mark button on my own mark should clear it');
    await page.keyboard.press('Alt+KeyL');
    await page.waitForTimeout(400);
    if (!(await page.evaluate(() => window.starfall.game.systems.find((x) => x.id === 'locker').state.open))) throw new Error('Alt+L should open the Team Locker for the commander');
    await page.keyboard.press('Alt+KeyL');
    await page.waitForTimeout(300);
    if (await page.evaluate(() => window.starfall.game.systems.find((x) => x.id === 'locker').state.open)) throw new Error('Alt+L again should close it');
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
    await page.waitForTimeout(3000);
  });

  await scenario(browser, 'end-screen', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 0, size: 2 });
    await page.goto(`${base}/?solo`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(2000);
    await page.evaluate(() => {
      const m = window.starfall.game.net.match;
      m.destroyStructure(m.teams[1].stronghold, null); // (a single blow stops at a Last Stand, §17.29)
    });
    await page.waitForSelector('#endscreen:not([hidden])', { timeout: 5000 });
  });

  // The battle report (DESIGN §17.31): the recap on the deploy screen, then every tab of the end screen.
  await scenario(browser, 'battle-report', async (page) => {
    const need = (ok, what) => { if (!ok) throw new Error(what); };
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 0, size: 5, nolock: true });
    await page.goto(`${base}/?solo&nofog`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.keyboard.press('Space');
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      const g = window.starfall.game, m = g.net.match, me = m.players.get(g.myId);
      for (let i = 0; i < 6000; i++) m.tick(0.05);
      if (!me.alive) { me.respawnAt = 0; me.deployReady = true; m.tick(0.05); }
      me.spawnedAt = -10;
      m.damagePlayer(me, 10, null, 'alien');
      m.damagePlayer(me, 1e4, [...m.players.values()].find((p) => p.team !== me.team && p.role === 'soldier'), 'blade');
    });
    await page.waitForSelector('#rep-recap:not([hidden])', { timeout: 10000 });
    await page.screenshot({ path: path.join(out, 'report-recap.png') });
    await page.evaluate(() => { const m = window.starfall.game.net.match; m.destroyStructure(m.teams[1].stronghold, null); });
    await page.waitForSelector('#endscreen:not([hidden]) .rep-chart', { timeout: 10000 });
    for (const tab of ['battle', 'awards', 'players', 'deaths']) {
      await page.click(`.rep-tabs [data-tab="${tab}"]`);
      await page.waitForTimeout(200);
      need((await page.innerText('.rep-body')).trim().length > 0, `the ${tab} tab should not be empty`);
      need(await page.isVisible('#endscreen button:has-text("Play again")'), 'the buttons stay on the screen');
      await page.screenshot({ path: path.join(out, `report-${tab}.png`) });
    }
  });

  await scenario(browser, 'online', async (page) => {
    await page.goto(base);
    await setPrefs(page, { role: 'soldier', team: 'auto' });
    await page.goto(`${base}/?online`);
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    await page.keyboard.press('Space');
    await page.waitForTimeout(5000);
  });

  // R0.5 / L.2: the server goes away mid-match (restart): the client says so, retries by itself (3 bounded attempts) and is back in
  // the match when the server returns; when the server stays away it falls back to the menu message and the buttons work again.
  await scenario(browser, 'online-reconnect', async (page) => {
    const spare = port + 1; // its own server so the others keep theirs
    const boot = () => spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(spare), FEEDBACK_DIR: feedbackDir }, stdio: 'ignore' });
    const up = async () => { for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://localhost:${spare}/healthz`)).ok) return; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 250)); } throw new Error('spare server did not start'); };
    let srv = boot();
    try {
      await up();
      await page.goto(`http://localhost:${spare}/`);
      await setPrefs(page, { role: 'soldier', team: 'auto' });
      await page.goto(`http://localhost:${spare}/?online`);
      await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
      await page.waitForTimeout(1000);
      await page.waitForLoadState('networkidle', { timeout: 20000 }); // the last styles are in: killing the server now would fail their imports
      srv.kill('SIGKILL'); // abrupt: no goodbye message
      await page.waitForFunction(() => !document.getElementById('menu').hidden, null, { timeout: 15000 });
      const text = await page.textContent('#login-status');
      if (!/lost|server/i.test(text)) throw new Error(`no lost-connection message on the menu: "${text}"`);
      if (await page.evaluate(() => !!window.starfall.game)) throw new Error('the dead game is still running');
      srv = boot(); // back: the client's retries (or the dev server's page reload) put it back in the match without a click
      await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
      await page.waitForTimeout(3000);
      // And when it does not come back: after the attempts the menu says so and online play can be started again by hand.
      await page.waitForLoadState('networkidle', { timeout: 20000 });
      srv.kill('SIGKILL');
      // (the dev server's own page-reload on reconnect can pre-empt the client's retries, so either text is the menu fallback)
      await page.waitForFunction(() => /Back at the menu|Could not reach/.test(document.getElementById('login-status').textContent), null, { timeout: 90000 });
      if (await page.evaluate(() => document.getElementById('play-online').disabled)) throw new Error('the menu buttons stay disabled after the attempts ran out');
      await menuView(page, 'play'); // while the menu is idle: a page that reloads itself on reconnect disables it
      srv = boot();
      await up();
      await page.click('#play-online');
      await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
      await page.waitForTimeout(3000);
    } finally { srv.kill('SIGKILL'); }
  }, { viewport: { width: 1280, height: 720 } }, /ERR_CONNECTION_REFUSED|WebSocket connection/);

  // P5.4: accounts and the lobby. A guest on the plain server (no database: "guests only"), then an account on a server with
  // a temporary local SQLite database; both at desktop and phone size. No sideways overflow on any screen.
  const noOverflow = (page, what) => page.evaluate((w) => {
    const bad = [];
    if (document.documentElement.scrollWidth > window.innerWidth) bad.push('page');
    for (const sel of ['#menu .panel', '#lobby .lob-sheet', '#predeploy .lob-sheet', '#draft', '#workshop .ws-sheet']) {
      const e = document.querySelector(sel);
      if (e && e.offsetParent !== null && e.scrollWidth > e.clientWidth + 1) bad.push(sel);
    }
    if (bad.length) { const p = document.querySelector('#menu .panel').getBoundingClientRect(); for (const e of document.querySelectorAll('#menu .panel *')) { const r = e.getBoundingClientRect(); if (r.width && r.right > p.right + 1) bad.push(`${e.tagName}.${e.className}#${e.id} ${Math.round(r.right - p.right)}`); } }
    return bad.length ? `${w}: sideways overflow in ${bad.slice(0, 12).join(', ')}` : '';
  }, what).then((m) => { if (m) throw new Error(m); });

  // Lobby scenarios share one address, and a server allows one created match per address; a short empty-match grace lets the next scenario start clean.
  const spareUp = async (p) => { for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://localhost:${p}/healthz`)).ok) return; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 250)); } throw new Error(`spare server ${p} did not start`); };
  const onlyMain = async (p) => { for (let i = 0; i < 60; i++) { try { if ((await (await fetch(`http://localhost:${p}/api/matches`)).json()).matches.length <= 1) return; } catch { /* retry */ } await new Promise((r) => setTimeout(r, 250)); } };
  // (a server also limits create attempts per address, so each lobby scenario gets its own server)
  const lobbyPort = { desktop: port + 3, phone: port + 4 };
  const lobbyServers = (only && !/lobby/.test(only)) ? [] : Object.values(lobbyPort).map((p) => spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(p), FEEDBACK_DIR: feedbackDir, EMPTY_CLOSE_SECONDS: '3' }, stdio: 'ignore' }));

  async function lobbyGuestCheck(page, tag) {
    const lobbyBase = `http://localhost:${lobbyPort[tag]}`;
    await page.goto(lobbyBase);
    await setPrefs(page, { role: 'soldier', team: 'auto' });
    await page.goto(lobbyBase);
    await page.waitForFunction(() => document.querySelector('#account')?.dataset.state, null, { timeout: 10000 });
    const acct = await page.textContent('#account');
    if (!/guests only/i.test(acct)) throw new Error(`no guests-only note without a database: "${acct}"`);
    if (await page.$('#account input')) throw new Error('sign-in fields shown without a database');
    await noOverflow(page, `${tag} menu`);
    await menuView(page, 'play');
    await page.click('#open-lobby');
    await page.waitForSelector('#lobby-list .lob-row', { timeout: 10000 }); // the default public match
    await noOverflow(page, `${tag} lobby`);
    await page.screenshot({ path: path.join(out, `lobby-${tag}-list.png`) });
    // The create form refuses what the server would refuse (a name that is too long), then makes a match.
    await page.evaluate(() => { document.querySelector('#lobby-create input[name=name]').maxLength = 100; });
    await page.fill('#lobby-create input[name=name]', 'x'.repeat(30));
    await page.click('#lobby-create-go');
    if (!/at most 24/.test(await page.textContent('#lobby-form-err'))) throw new Error('long match name was not refused');
    await page.fill('#lobby-create input[name=name]', 'Smoke <i>match</i>');
    await page.click('#lob-budget button[data-value=veteran]');
    await page.click('#lob-fields button[data-value="3"]');
    await page.click('#lobby-create-go');
    await page.waitForSelector('#predeploy:not([hidden]) #predeploy-deploy', { timeout: 10000 });
    const pd = await page.textContent('#predeploy');
    if (!/Smoke <i>match<\/i>/.test(pd) || !/Veteran/.test(pd) || !/Guests have no stash/.test(pd)) throw new Error(`pre-deploy screen wrong: "${pd.slice(0, 200)}"`);
    await noOverflow(page, `${tag} predeploy`);
    await page.screenshot({ path: path.join(out, `lobby-${tag}-predeploy.png`) });
    // Leaving puts us back in the browser; a second create is refused by the server (one match per address) with its text.
    await page.click('#predeploy-leave');
    await page.waitForSelector('#lobby:not([hidden])');
    await page.click('#lobby-create-go');
    await page.waitForFunction(() => /already have a match/.test(document.getElementById('lobby-status').textContent), null, { timeout: 10000 });
    await page.waitForSelector('#lobby-list .lob-row');
    if (await page.evaluate(() => [...document.querySelectorAll('#lobby-list .lob-row b')].some((b) => b.querySelector('i')))) throw new Error('a match name was rendered as markup');
    // Join the first listed match and deploy into it.
    await page.click('#lobby-list .lob-row .lob-join');
    await page.waitForSelector('#predeploy:not([hidden]) #predeploy-deploy', { timeout: 10000 });
    await page.click('#predeploy-deploy');
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(1000);
  }
  try {
    if (!only || /lobby/.test(only)) for (const p of Object.values(lobbyPort)) await spareUp(p);
    await scenario(browser, 'lobby-guest', (page) => lobbyGuestCheck(page, 'desktop'));
    await scenario(browser, 'lobby-guest-phone', (page) => lobbyGuestCheck(page, 'phone'), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  } finally { for (const sv of lobbyServers) sv.kill('SIGKILL'); }

  // Invite links and moderation: a host makes a match, a friend comes in by the copied link, is muted, reported and removed.
  {
    const socialPort = port + 7;
    const server = (only && !/invite-moderate/.test(only)) ? null : spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(socialPort), FEEDBACK_DIR: feedbackDir }, stdio: 'ignore' });
    try {
      if (server) await spareUp(socialPort);
      await scenario(browser, 'invite-moderate', async (host) => {
        const base = `http://localhost:${socialPort}`;
        await host.goto(base);
        await setPrefs(host, { role: 'soldier', team: 'auto', name: 'Host' });
        await host.goto(base);
        await menuView(host, 'play');
        await host.click('#open-lobby');
        await host.click('#lobby-create-go');
        await host.click('#predeploy-deploy', { timeout: 60000 });
        await host.waitForFunction(() => window.starfall?.game, null, { timeout: 60000 });
        await host.evaluate(() => window.starfall.game.social.open());
        await host.click('#social-panel .so-copy');
        const url = await host.inputValue('#social-panel .so-link');
        const ctx = await host.context().browser().newContext({ viewport: { width: 1280, height: 720 } });
        try {
          const friend = await ctx.newPage();
          await friend.goto(url);
          await menuView(friend, 'play');
          await friend.fill('#name', 'Buddy');
          await friend.click('#invite .invite-join', { timeout: 30000 });
          await friend.click('#predeploy-deploy', { timeout: 60000 });
          await friend.waitForFunction(() => window.starfall?.game, null, { timeout: 60000 });
          const team = (p) => p.evaluate(() => window.starfall.game.team);
          if (await team(friend) !== await team(host)) throw new Error('the invite link did not put the friend on the host\'s team');
          const row = host.locator('#social-panel .so-row', { hasText: 'Buddy' });
          await row.locator('.so-mute').click();
          await friend.evaluate(() => window.starfall.game.net.send({ t: 'chat', m: 'muted words' }));
          await host.waitForTimeout(1500);
          if ((await host.textContent('#chat-log')).includes('muted words')) throw new Error('a muted player\'s chat was shown');
          await row.locator('.so-report-b').click();
          await host.click('#social-panel .so-send');
          await host.waitForFunction(() => /Report sent/.test(document.querySelector('.so-status').textContent), null, { timeout: 15000 });
          await host.screenshot({ path: path.join(out, 'invite-moderate.png') });
          await row.locator('.so-kick').click();
          await friend.waitForFunction(() => /removed/.test(document.getElementById('login-status').textContent), null, { timeout: 15000 });
        } finally { await ctx.close(); }
      });
    } finally { server?.kill('SIGKILL'); }
  }

  async function accountCheck(page, tag, url) {
    await onlyMain(dbPort);
    const user = `smoke${tag}${Date.now() % 100000}`, pass = 'a long smoke pass 42';
    await page.goto(url);
    await setPrefs(page, { role: 'soldier', team: 'auto' });
    await page.goto(url);
    await page.waitForSelector('#account[data-state=out]', { timeout: 30000 });
    await noOverflow(page, `${tag} account menu`);
    await page.click('#account button:has-text("Create account")');
    await page.fill('#account input[name=username]', user);
    await page.fill('#account input[name=password]', 'short');
    await page.click('#account .acct-go');
    if (!/at least|10/.test(await page.textContent('#account .acct-note'))) throw new Error('short password was not refused');
    await noOverflow(page, `${tag} account form`);
    const tall = await page.evaluate(() => Math.max(...[...document.querySelectorAll('#account input')].map((e) => e.offsetHeight)));
    if (tall > 60) throw new Error(`the account form's fields are ${tall} px tall`);
    await page.screenshot({ path: path.join(out, `account-${tag}-form.png`) });
    await page.fill('#account input[name=password]', pass);
    await page.click('#account .acct-go');
    await page.waitForSelector('#account[data-state=in]', { timeout: 30000 });
    if (!(await page.textContent('#account')).includes(user)) throw new Error('signed-in name not shown');
    if (await page.$('#account .acct-note')) throw new Error('the refused attempt\'s error stayed after creating the account');
    await page.reload(); // the session survives a reload
    await page.waitForSelector('#account[data-state=in]', { timeout: 30000 });
    await menuView(page, 'play');
    await page.click('#open-lobby');
    await page.click('#lobby-create-go');
    await page.waitForSelector('#predeploy:not([hidden]) #predeploy-deploy', { timeout: 10000 });
    await page.waitForFunction(() => /of 60 items/.test(document.getElementById('predeploy-stash').textContent), null, { timeout: 10000 });
    await noOverflow(page, `${tag} account predeploy`);
    await page.screenshot({ path: path.join(out, `account-${tag}-predeploy.png`) });
    await page.click('#predeploy-deploy');
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(800);
    // Sign out and in again with a wrong and then the right password.
    await page.goto(url);
    await page.waitForSelector('#account[data-state=in]');
    await page.click('#account button:has-text("Sign out")');
    await page.waitForSelector('#account[data-state=out]');
    await page.click('#account button:has-text("Sign in")');
    await page.fill('#account input[name=username]', user);
    await page.fill('#account input[name=password]', 'not the password!');
    await page.click('#account .acct-go');
    await page.waitForFunction(() => document.querySelector('#account .acct-note')?.textContent, null, { timeout: 10000 });
    await page.fill('#account input[name=password]', pass);
    await page.click('#account .acct-go');
    await page.waitForSelector('#account[data-state=in]', { timeout: 30000 });
    if (await page.$('#account .acct-note')) throw new Error('the wrong-password error stayed after signing in');
  }
  const dbDir = path.join(stateDir, 'account-db');
  rmSync(dbDir, { recursive: true, force: true });
  mkdirSync(dbDir, { recursive: true });
  const dbPort = port + 2;
  const dbServer = (only && !/account/.test(only)) ? { kill() {} } : spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(dbPort), FEEDBACK_DIR: feedbackDir, EMPTY_CLOSE_SECONDS: '3', STARFALL_DB_URL: path.join(dbDir, 'smoke.db') }, stdio: 'ignore' });
  try {
    if (!only || /account/.test(only)) await spareUp(dbPort);
    const rejected = /401 \(Unauthorized\)/; // the wrong-password sign-in is refused on purpose
    await scenario(browser, 'account', (page) => accountCheck(page, 'desktop', `http://localhost:${dbPort}/`), undefined, rejected);
    // Friends and parties: ask on the page, the other accepts on theirs; invite them to a party, chat, and Join takes them into the
    // asker's battle on the asker's side; in a battle `/p` reaches the party.
    await scenario(browser, 'account-friends', async (page) => {
      await onlyMain(dbPort);
      const url = `http://localhost:${dbPort}/`;
      const make = async (p, name) => {
        const reg = await (await fetch(`${url}api/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: name, password: 'a long smoke pass 42' }) })).json();
        if (!reg.token) throw new Error(`register failed: ${JSON.stringify(reg)}`);
        await p.addInitScript(([key, session]) => { localStorage.setItem(key, JSON.stringify(session)); }, ['starfall.session', { token: reg.token, username: name, expiresAt: reg.expiresAt }]);
        await p.goto(url, { timeout: 120000 });
        await setPrefs(p, { role: 'soldier', team: 'auto', name });
        await p.goto(url, { timeout: 120000 });
        await p.waitForSelector('#account[data-state=in]', { timeout: 30000 });
      };
      const tag = Date.now() % 100000, ann = `ann${tag}`, bo = `bo${tag}`;
      const ctx = await page.context().browser().newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      try {
        const other = await ctx.newPage();
        await make(page, ann);
        await make(other, bo);
        await menuView(page, 'friends');
        await page.fill('.friends .fr-add input', bo);
        await page.click('.friends .fr-add button');
        await page.waitForFunction(() => /request sent/.test(document.querySelector('.fr-status').textContent), null, { timeout: 15000 });
        await menuView(other, 'friends'); // (a phone may show the desktop-only notice first; setPrefs has passed it)
        await other.click('.friends .fr-accept', { timeout: 15000 });
        await other.waitForSelector('.friends .fr-row.online, .friends .fr-row.offline', { timeout: 15000 });
        await noOverflow(other, 'friends phone');
        await other.screenshot({ path: path.join(out, 'friends-list-phone.png') });
        await page.waitForSelector('.friends .fr-row.online', { timeout: 30000 }); // the asker's page sees the answer
        await page.screenshot({ path: path.join(out, 'friends.png') });
        await page.click('.friends .fr-invite', { timeout: 30000 });
        await menuView(other, 'play');
        await other.click('#party-card .pt-accept', { timeout: 30000 });
        await page.waitForSelector('.friends .pt-say:not([hidden])', { timeout: 30000 });
        await page.fill('.friends .pt-say input', 'ready when you are');
        await page.click('.friends .pt-say button');
        await menuView(other, 'friends');
        await other.waitForFunction(() => /ready when you are/.test(document.querySelector('.friends .pt-log').textContent), null, { timeout: 30000 });
        await noOverflow(other, 'party phone');
        await other.screenshot({ path: path.join(out, 'party-phone.png') });
        await page.screenshot({ path: path.join(out, 'party.png') });
        // The asker's seat is a bare socket (a second rendering battle on one machine drops its connection), on the far side.
        const { default: WebSocket } = await import('ws');
        const token = await page.evaluate(() => JSON.parse(localStorage.getItem('starfall.session')).token);
        const seat = new WebSocket(`ws://localhost:${dbPort}/ws`);
        try {
          await new Promise((resolve, reject) => {
            seat.on('open', () => seat.send(JSON.stringify({ t: 'join', name: ann, race: 'terran', role: 'soldier', team: 1, token })));
            seat.on('message', (d) => { if (JSON.parse(d).t === 'welcome') resolve(); });
            seat.on('error', reject);
          });
          await menuView(other, 'play');
          await other.waitForSelector('#party-card .pt-join', { timeout: 30000 });
          await noOverflow(other, 'party card phone');
          await other.screenshot({ path: path.join(out, 'party-card-phone.png') });
          await other.click('#party-card .pt-join');
          await other.waitForSelector('#predeploy-deploy', { timeout: 60000 });
          await other.screenshot({ path: path.join(out, 'friends-phone.png') });
          await other.click('#predeploy-deploy', { timeout: 120000 });
          // (the side is read in the same breath as the game appearing: a phone page this heavy can drop its socket soon after)
          const side = await (await other.waitForFunction(() => { const g = window.starfall?.game; return g ? { team: g.team } : null; }, null, { timeout: 120000 })).jsonValue();
          if (side.team !== 1) throw new Error(`Join put the friend on team ${side.team}, not the asker's`);
        } finally { seat.close(); }
      } finally { await ctx.close(); }
      // Party chat in a battle, both ways. (On the desktop page in a solo battle, with the phone's page gone: one rendering battle at a time.)
      const party = async (name, body) => {
        const token = await page.evaluate(([n]) => (JSON.parse(localStorage.getItem('starfall.session')).username === n ? JSON.parse(localStorage.getItem('starfall.session')).token : null), [name]);
        const login = token ?? (await (await fetch(`${url}api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: name, password: 'a long smoke pass 42' }) })).json()).token;
        return (await fetch(`${url}api/party`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', authorization: `Bearer ${login}` }, body: body && JSON.stringify(body) })).json();
      };
      await menuView(page, 'play');
      await page.click('#play-solo');
      await page.waitForFunction(() => window.starfall?.game?.partyUi, null, { timeout: 120000 });
      await party(bo, { op: 'say', m: 'push the gate' });
      await page.waitForFunction(() => /\[party\] .*push the gate/.test(document.getElementById('chat-log').textContent), null, { timeout: 60000 });
      await page.keyboard.press('Enter');
      await page.fill('#chat-input', '/p on my way');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => /\[party\] .*on my way/.test(document.getElementById('chat-log').textContent), null, { timeout: 60000 });
      if (!(await party(bo)).party.chat.some((l) => l.m === 'on my way')) throw new Error('/p did not reach the party');
      await page.screenshot({ path: path.join(out, 'party-battle.png') });
    }, undefined, rejected);
    await scenario(browser, 'account-phone', (page) => accountCheck(page, 'phone', `http://localhost:${dbPort}/`), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, rejected);
  } finally { dbServer.kill('SIGKILL'); }

  // P5.3: brought gear and the draft. An in-process server with a temporary SQLite database, an account with a stash: pick gear
  // on the pre-deploy screen, deploy, end the match from the server side (the winners or the losers), then look at the draft screen,
  // pick, and check the result on screen and in the stash. Desktop (a win and a pick) and phone (a loss).
  async function draftCheck(page, tag, url, app, { win }) {
    const { listItems, addItems } = await import('../server/stash.js');
    const { makeItem } = await import('../shared/game/items.js');
    const user = `drf${tag}${Date.now() % 100000}`, pass = 'a long smoke pass 42';
    const reg = await (await fetch(`${url}api/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: user, password: pass }) })).json();
    if (!reg.token) throw new Error(`register failed: ${JSON.stringify(reg)}`);
    const acct = reg.account.id;
    // A Relic implant (rating 9) is over the Skirmish budget (8); a Relic armor piece is not since G.1 scaled armor by body share.
    const mine = await addItems(app.db, acct, [makeItem('armor.weave.chest', 2), makeItem('implant.reflex', 1), makeItem('implant.reflex', 5)]);
    const { savePreset, listPresets } = await import('../server/presets.js');
    await savePreset(app.db, acct, [mine[0].uid, mine[1].uid, 'itm_0000gone']); // P5.5: an earlier loadout, one item of it long gone
    await page.addInitScript(([key, session]) => { localStorage.setItem(key, JSON.stringify(session)); }, ['starfall.session', { token: reg.token, username: user, expiresAt: reg.expiresAt }]);
    await page.goto(url);
    await setPrefs(page, { role: 'soldier', team: 'auto' });
    await page.goto(url);
    await page.waitForSelector('#account[data-state=in]', { timeout: 30000 });
    await menuView(page, 'play');
    await page.click('#open-lobby');
    await page.click('#lobby-create-go');
    await page.waitForSelector('#predeploy:not([hidden]) #predeploy-bring .pd-item', { timeout: 10000 });
    if ((await page.locator('#predeploy-bring .pd-item').count()) !== 3) throw new Error('the stash should list three items');
    if (!(await page.locator('#predeploy-bring .pd-item[data-uid="' + mine[2].uid + '"]').isDisabled())) throw new Error('a Relic must not be selectable on a Skirmish budget');
    if ((await page.locator('#predeploy-presets .pd-preset').count()) !== 1) throw new Error('the pre-deploy screen should offer the one saved preset');
    if (!/^Last used \(2\)$/.test(await page.textContent('#predeploy-presets .pd-preset'))) throw new Error('the preset button should say Last used (2): the gone item is skipped');
    if (win) await page.click('#predeploy-presets .pd-preset'); // the preset selects both items
    else {
      await page.click(`#predeploy-bring .pd-item[data-uid="${mine[0].uid}"]`);
      await page.click(`#predeploy-bring .pd-item[data-uid="${mine[1].uid}"]`);
    }
    const meter = await page.textContent('#predeploy-meter');
    if (!/2 of \d+ items/.test(meter) || !/Gear [1-8](\.\d+)? of 8/.test(meter)) // G.1: 17 slots, armor pieces rate in fractions throw new Error(`budget meter wrong: "${meter}"`);
    await noOverflow(page, `${tag} bring gear`);
    await page.screenshot({ path: path.join(out, `draft-${tag}-bring.png`) });
    await page.click('#predeploy-deploy');
    await page.waitForFunction(() => window.starfall?.game, null, { timeout: 30000 });
    await page.waitForTimeout(3000);
    const entry = app.lobby.entries().find((e) => !e.isMain);
    const human = [...entry.match.players.values()].find((p) => !p.bot);
    if (entry.match.draft.brought(human).length !== 2) throw new Error('the server did not hand over the brought gear');
    const presets = await listPresets(app.db, acct);
    if (presets.length !== 2 || presets[0].uids.length !== 2 || !presets[0].uids.includes(mine[0].uid)) throw new Error(`joining with gear should save a preset: ${JSON.stringify(presets)}`);
    // Something to draft: two finds on the ground. Then the match ends for the chosen side.
    const spawn = entry.match.teams[0].stronghold;
    // Bots and the AI commander draft in contribution order together with the person (DRAFT.botsLast is false), and the person's
    // place in that order depends on the match seed: with fewer items than teammates the pool can run dry before the person's turn
    // (the old 'draft' flake, 1 run in 3). So the pool always holds more items than the winning team has drafters.
    const drafters = [...entry.match.players.values()].filter((p) => p.team === human.team).length;
    for (let i = 0; i < drafters + 1; i++) entry.match.inventory.spawnCrate({ x: spawn.x + 6, z: spawn.z + 6, items: [entry.match.inventory.newItem({ base: i % 2 ? 'armor.weave.chest' : 'implant.reflex', tier: 3 + (i % 2) }, { found: true })] });
    entry.match.time += 90; // long enough to go on the career page
    entry.match.finish(win ? human.team : 1 - human.team);
    await page.waitForSelector('#draft:not([hidden]) #draft-pool .dft-item', { timeout: 15000 });
    await noOverflow(page, `${tag} draft`);
    await page.screenshot({ path: path.join(out, `draft-${tag}-pool.png`) });
    if (win) {
      await page.waitForFunction(() => /Your pick/.test(document.getElementById('draft-turn')?.textContent || ''), null, { timeout: 20000 });
      await page.screenshot({ path: path.join(out, `draft-${tag}-turn.png`) });
      await page.click('#draft-pool .dft-item:not([disabled])');
    }
    await page.waitForFunction(() => /Saved to your stash/.test(document.getElementById('draft-result')?.textContent || ''), null, { timeout: 60000 });
    await noOverflow(page, `${tag} draft result`);
    await page.screenshot({ path: path.join(out, `draft-${tag}-result.png`) });
    const text = await page.textContent('#draft-result');
    const stash = await listItems(app.db, acct);
    if (win) {
      if (!/You picked/.test(text) || stash.length !== 4) throw new Error(`a winner keeps the brought gear and the pick: "${text}" / ${stash.length} items`);
    } else if (!/Lost/.test(text) || stash.length !== 1 || stash[0].uid !== mine[2].uid) throw new Error(`a loser loses the brought gear only: "${text}" / ${stash.length} items`);
    await page.click('#draft-hide');
    if (!(await page.locator('#draft').isHidden())) throw new Error('the draft sheet should hide');
    await page.screenshot({ path: path.join(out, `draft-${tag}-hidden.png`) });
    // The match is on the account's Career page.
    await page.goto(url);
    await page.waitForSelector('#account[data-state=in]', { timeout: 30000 });
    await menuView(page, 'career');
    await page.waitForSelector('.view[data-view=career] .pf-match', { timeout: 15000 });
    const career = await page.innerText('.view[data-view=career]');
    if (!(win ? /Won/ : /Lost/).test(career) || !/Match history/.test(career)) throw new Error(`the career page lacks the match: ${career.slice(0, 300)}`);
    await noOverflow(page, `${tag} career`);
    await page.screenshot({ path: path.join(out, `career-${tag}.png`) });
    // ...and on the leaderboards, from where a player's career opens (a win puts you on the wins board).
    await page.click('.view[data-view=career] .pf-tabs button:has-text("Leaderboards")');
    await page.click('.view[data-view=career] .pf-picks button[data-board=wins]');
    await page.waitForSelector(win ? '.view[data-view=career] .pf-board tr.you' : '.view[data-view=career] .pf-others', { timeout: 15000 });
    await noOverflow(page, `${tag} leaderboard`);
    await page.screenshot({ path: path.join(out, `leaderboard-${tag}.png`) });
    if (win) {
      await page.click('.view[data-view=career] .pf-board tr.you .pf-name');
      await page.waitForSelector('.view[data-view=career] .pf-back', { timeout: 15000 });
      await page.waitForSelector('.view[data-view=career] .pf-match', { timeout: 15000 });
      await noOverflow(page, `${tag} player`);
      await page.screenshot({ path: path.join(out, `player-${tag}.png`) });
      await page.click('.view[data-view=career] .pf-back');
      await page.waitForSelector('.view[data-view=career] .pf-board', { timeout: 15000 });
    }
  }
  const draftDir = path.join(stateDir, 'draft-db');
  rmSync(draftDir, { recursive: true, force: true });
  mkdirSync(draftDir, { recursive: true });
  let draftApp = null;
  try {
    if (!only || /draft/.test(only)) {
      const { createApp } = await import('../server/app.js');
      const { loadConfig } = await import('../server/config.js');
      const cfg = loadConfig({ STARFALL_DB_URL: path.join(draftDir, 'draft.db'), EMPTY_CLOSE_SECONDS: '3' }, { port: 0, soldiers: 2, feedbackDir, createBurst: 10, createPerMin: 60 });
      draftApp = await createApp(cfg, { prod: false, quiet: true });
      const draftPort = await draftApp.start();
      const draftUrl = `http://localhost:${draftPort}/`;
      await scenario(browser, 'draft', (page) => draftCheck(page, 'desktop', draftUrl, draftApp, { win: true }));
      for (const e of draftApp.lobby.entries()) if (!e.isMain) draftApp.lobby.close(e, 'closed');
      await scenario(browser, 'draft-phone', (page) => draftCheck(page, 'phone', draftUrl, draftApp, { win: false }), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    }
  } finally { await draftApp?.stop().catch(() => {}); }

  // P6.3: the workshop. An in-process server with a temporary SQLite database; an account with items and catalysts seeded through
  // the server's stash helpers. Desktop: a guest is told to sign in, then merge (with a keep choice), reroll, fuse and salvage,
  // each with its live preview and result line, checked against the stash in the database. Phone: no catalysts, so the
  // preview says "not affordable" and Confirm stays off; a salvage is free and goes through.
  async function workshopCheck(page, tag, url, app, { rich }) {
    const { listItems, addItems, addCatalysts, listCatalysts } = await import('../server/stash.js');
    const { makeItem } = await import('../shared/game/items.js');
    const user = `wks${tag}${Date.now() % 100000}`, pass = 'a long smoke pass 42';
    const reg = await (await fetch(`${url}api/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: user, password: pass }) })).json();
    if (!reg.token) throw new Error(`register failed: ${JSON.stringify(reg)}`);
    const acct = reg.account.id;
    // as a guest: the sheet explains
    await page.goto(url);
    await setPrefs(page, { role: 'soldier', team: 'auto' });
    await page.goto(url);
    await page.waitForSelector('#account[data-state=out]', { timeout: 30000 });
    await openWorkshop(page);
    if (!/Sign in/.test(await page.textContent('#workshop-gate'))) throw new Error('a guest was not told to sign in');
    await noOverflow(page, `${tag} workshop guest`);
    await page.click('#workshop .lob-go');
    if (!(await page.isVisible('#account input[name=username]'))) throw new Error('Sign in on the gear page did not open the form');
    const [m1, m2, rr, ft, fd] = await addItems(app.db, acct, [
      makeItem('armor.weave.chest', 1, [{ id: 'headshot', roll: 0.3 }]), makeItem('armor.weave.chest', 1, [{ id: 'tight_spread', roll: 0.6 }]),
      makeItem('armor.weave.chest', 3, [{ id: 'headshot', roll: 0.8 }]), makeItem('armor.weave.chest', 2), makeItem('armor.weave.chest', 3, [{ id: 'max_hp', roll: 0.5 }]),
    ]);
    if (rich) await addCatalysts(app.db, acct, 'precision', 10), await addCatalysts(app.db, acct, 'bulwark', 6);
    await page.addInitScript(([key, session]) => { localStorage.setItem(key, JSON.stringify(session)); }, ['starfall.session', { token: reg.token, username: user, expiresAt: reg.expiresAt }]);
    await page.goto(url);
    await page.waitForSelector('#account[data-state=in]', { timeout: 30000 });
    await menuView(page, 'gear');      // signed in: the stash comes first
    await page.waitForSelector('#workshop-stash .ws-card', { timeout: 10000 });
    if ((await page.locator('#workshop-stash .ws-card').count()) !== 5) throw new Error('the stash grid should show five items');
    if ((await page.locator('#workshop-stash .ws-grid > *').count()) !== 60) throw new Error('the stash grid should have 60 places');
    const cat = await page.textContent('#workshop-catalysts [data-family=precision]');
    if (!cat.includes(`${rich ? 10 : 0}/99`)) throw new Error(`catalyst count wrong: "${cat}"`);
    await noOverflow(page, `${tag} workshop`);
    await page.screenshot({ path: path.join(out, `workshop-${tag}-stash.png`) });
    const card = (u) => `#workshop-stash .ws-card[data-uid="${u}"]`;
    const previewOk = () => page.waitForSelector('#workshop-preview[data-state=ok]', { timeout: 10000 });
    const result = async (re) => {
      await page.waitForFunction((src) => new RegExp(src).test(document.getElementById('workshop-result')?.textContent || ''), re.source, { timeout: 15000 });
      return page.textContent('#workshop-result');
    };
    if (rich) {
      // Merge: two Standard copies with different traits: one slot at Refined, so the player chooses what to keep.
      await page.click(card(m1.uid)); await page.click(card(m2.uid));
      await previewOk();
      if (!/choose exactly 1/.test(await page.textContent('#workshop-preview'))) throw new Error('the merge preview should ask for a keep choice');
      if (!(await page.locator('#workshop-confirm').isDisabled())) throw new Error('Confirm must wait for the keep choice');
      await page.click('#workshop-panel .ws-keep [data-trait=headshot]');
      await page.waitForFunction(() => /^Result: tier 2/.test(document.querySelector('#workshop-preview p')?.textContent || '') && !document.getElementById('workshop-confirm').disabled, null, { timeout: 10000 });
      await noOverflow(page, `${tag} workshop merge`);
      await page.screenshot({ path: path.join(out, `workshop-${tag}-merge.png`) });
      await page.click('#workshop-confirm');
      await result(/Merge: .* tier 2 Refined/);
      let st = await listItems(app.db, acct);
      if (st.length !== 4 || (await listCatalysts(app.db, acct)).precision !== 9) throw new Error(`merge: ${st.length} items, ${(await listCatalysts(app.db, acct)).precision} precision`);
      if ((await page.locator('#workshop-stash .ws-card').count()) !== 4) throw new Error('the grid did not update after the merge');
      // Reroll
      await page.click('#workshop .ws-tab[data-mode=reroll]');
      await page.click(card(rr.uid));
      await page.click('#workshop-panel .ws-traits [data-trait=headshot]');
      await previewOk();
      if (!/anywhere from/.test(await page.textContent('#workshop-preview'))) throw new Error('the reroll preview should show the range');
      await page.screenshot({ path: path.join(out, `workshop-${tag}-reroll.png`) });
      await page.click('#workshop-confirm');
      const line = await result(/Reroll: Marksman \(Precision\) 0\.80 → \d\.\d\d/);
      if ((await listCatalysts(app.db, acct)).precision !== 8) throw new Error(`reroll cost: ${line}`);
      // Fuse: Marksman-less target takes the donor's Vitality-type trait
      await page.click('#workshop .ws-tab[data-mode=fuse]');
      await page.click(card(ft.uid)); await page.click(card(fd.uid));
      await page.click('#workshop-panel .ws-traits [data-trait=max_hp]');
      await previewOk();
      await page.screenshot({ path: path.join(out, `workshop-${tag}-fuse.png`) });
      await page.click('#workshop-confirm');
      await result(/Fuse: .* moved onto Aurex Weave/);
      st = await listItems(app.db, acct);
      if (st.length !== 3 || !st.find((i) => i.uid === ft.uid).traits.some((t) => t.id === 'max_hp')) throw new Error('fuse did not move the trait');
      // Salvage
      await page.click('#workshop .ws-tab[data-mode=salvage]');
      await page.click(card(rr.uid));
      await previewOk();
      await page.click('#workshop-confirm');
      await result(/Salvage: \+1 \w+ catalyst \(now \d+\)/);
      if ((await listItems(app.db, acct)).length !== 2) throw new Error('salvage did not use the item up');
      await page.screenshot({ path: path.join(out, `workshop-${tag}-salvage.png`) });
    } else {
      // no catalysts: a reroll shows what is missing and cannot be confirmed
      await page.click('#workshop .ws-tab[data-mode=reroll]');
      await page.click(card(rr.uid));
      await page.click('#workshop-panel .ws-traits [data-trait=headshot]');
      await previewOk();
      if (!/Not affordable: missing Precision 1/.test(await page.textContent('#workshop-preview'))) throw new Error(`no missing-catalyst note: "${await page.textContent('#workshop-preview')}"`);
      if (!(await page.locator('#workshop-confirm').isDisabled())) throw new Error('an unaffordable reroll must not be confirmable');
      await noOverflow(page, `${tag} workshop reroll`);
      await page.screenshot({ path: path.join(out, `workshop-${tag}-unaffordable.png`) });
      await page.click('#workshop .ws-tab[data-mode=salvage]');
      await page.click(card(rr.uid));
      await previewOk();
      await noOverflow(page, `${tag} workshop salvage`);
      await page.click('#workshop-confirm');
      await result(/Salvage: \+1 \w+ catalyst/);
      if ((await listItems(app.db, acct)).length !== 4) throw new Error('salvage did not use the item up');
      await noOverflow(page, `${tag} workshop result`);
      await page.screenshot({ path: path.join(out, `workshop-${tag}-salvage.png`) });
    }
    await menuView(page, 'play');
    if (await page.locator('#workshop').isVisible()) throw new Error('leaving the Gear page should close the workshop');
  }
  const wsDir = path.join(stateDir, 'workshop-db');
  rmSync(wsDir, { recursive: true, force: true });
  mkdirSync(wsDir, { recursive: true });
  let wsApp = null;
  try {
    if (!only || /workshop/.test(only)) {
      const { createApp } = await import('../server/app.js');
      const { loadConfig } = await import('../server/config.js');
      const cfg = loadConfig({ STARFALL_DB_URL: path.join(wsDir, 'workshop.db'), EMPTY_CLOSE_SECONDS: '3' }, { port: 0, soldiers: 2, feedbackDir });
      wsApp = await createApp(cfg, { prod: false, quiet: true });
      const wsPort = await wsApp.start();
      const wsUrl = `http://localhost:${wsPort}/`;
      await scenario(browser, 'workshop', (page) => workshopCheck(page, 'desktop', wsUrl, wsApp, { rich: true }));
      await scenario(browser, 'workshop-phone', (page) => workshopCheck(page, 'phone', wsUrl, wsApp, { rich: false }), { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    }
  } finally { await wsApp?.stop().catch(() => {}); }

  // The admin's Reports page: an admin signs in, reads a player report, bans the account and lifts the ban.
  const admDir = path.join(stateDir, 'admin-db');
  rmSync(admDir, { recursive: true, force: true });
  mkdirSync(admDir, { recursive: true });
  let admApp = null;
  try {
    if (!only || only.split(',').includes('reports')) {
      const { createApp } = await import('../server/app.js');
      const { loadConfig } = await import('../server/config.js');
      const cfg = loadConfig({ STARFALL_DB_URL: path.join(admDir, 'admin.db'), STARFALL_ADMINS: 'warden' }, { port: 0, soldiers: 2, feedbackDir: admDir });
      admApp = await createApp(cfg, { prod: false, quiet: true });
      const url = `http://localhost:${await admApp.start()}/`;
      await scenario(browser, 'reports', async (page) => {
        const pass = 'a long smoke pass 42';
        const register = (username) => fetch(`${url}api/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password: pass }) });
        await register('Warden'); await register('Rudeguy');
        fs.appendFileSync(path.join(admDir, 'reports.jsonl'), `${JSON.stringify({ id: 'abc123', ts: new Date().toISOString(), reason: 'chat', note: 'Kept insulting the whole team.', match: { id: 'main', name: 'Public match' }, reporter: { name: 'Victim' }, reported: { name: 'Rudeguy', account: 'Rudeguy' }, chat: [{ at: new Date().toISOString(), m: 'something <b>foul</b>' }] })}\n`);
        await page.goto(url);
        await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
        await page.goto(url);
        await page.waitForSelector('#account[data-state=out]', { timeout: 30000 });
        if (await page.locator('#menu-nav .ui-tab[data-tab="reports"]').isVisible()) throw new Error('a guest must not see the Reports tab');
        await page.click('#account button:has-text("Sign in")');
        await page.fill('#account input[name=username]', 'Warden');
        await page.fill('#account input[name=password]', pass);
        await page.click('#account .acct-go');
        await menuView(page, 'reports');
        await page.waitForSelector('.ad-card', { timeout: 10000 });
        await page.click('.ad-card summary');
        await page.screenshot({ path: path.join(out, 'reports-open.png') });
        await page.fill('.ad-card .ad-form input', 'Abusive chat');
        await page.click('.ad-card .ad-ban');
        await page.waitForSelector('.ad-row:has-text("Rudeguy")', { timeout: 10000 });
        await page.waitForSelector('.view[data-view=reports] .ad-list:has-text("No open reports.")', { timeout: 10000 });
        await noOverflow(page, 'reports');
        await page.screenshot({ path: path.join(out, 'reports-banned.png') });
        await page.click('.ad-row button:has-text("Lift ban")');
        await page.waitForSelector('.view[data-view=reports] .ad-list:has-text("Nobody is banned.")', { timeout: 10000 });
      });
    }
  } finally { await admApp?.stop().catch(() => {}); }

  // Cosmetics earned by feats (DESIGN §11.4). A guest tries one on in Gear; an account that earned some wears them and takes them
  // into a solo battle, on its own body and first-person arms.
  const cosDir = path.join(stateDir, 'cosmetics-db');
  rmSync(cosDir, { recursive: true, force: true });
  mkdirSync(cosDir, { recursive: true });
  let cosApp = null;
  try {
    if (!only || /cosmetics/.test(only)) {
      const { createApp } = await import('../server/app.js');
      const { loadConfig } = await import('../server/config.js');
      cosApp = await createApp(loadConfig({ STARFALL_DB_URL: path.join(cosDir, 'cosmetics.db') }, { port: 0, soldiers: 2, feedbackDir }), { prod: false, quiet: true });
      const url = `http://localhost:${await cosApp.start()}/`;
      await scenario(browser, 'cosmetics', async (page) => {
        const openCosmetics = async () => { await menuView(page, 'gear'); await page.click('#gear-tabs .ui-tab[data-tab="cosmetics"]'); await page.waitForSelector('#cosmetics .cos-card'); };
        await page.goto(url);
        await setPrefs(page, { role: 'soldier', team: 'auto', size: 3, nolock: true });
        await page.goto(url);
        await page.waitForSelector('#account[data-state=out]', { timeout: 30000 });
        await openCosmetics();
        const locked = await page.locator('#cosmetics .cos-card.locked').count();
        if (locked !== 16) throw new Error(`a guest should see 16 locked cosmetics, saw ${locked}`);
        await page.click('#cosmetics [data-id="emblem.hunter"]');
        if (!/Trying on/.test(await page.textContent('#cosmetics .cos-note'))) throw new Error('a locked cosmetic should be tried on');
        await page.waitForTimeout(4000);
        await page.screenshot({ path: path.join(out, 'cosmetics-guest.png') });
        const user = `cos${Date.now() % 100000}`;
        const reg = await (await fetch(`${url}api/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: user, password: 'a long smoke pass 42' }) })).json();
        if (!reg.token) throw new Error(`register failed: ${JSON.stringify(reg)}`);
        for (const [feat, n] of [['hunter.mothers', 3], ['assault.kills', 12]]) await cosApp.db.run('INSERT INTO feat_totals (account, feat, count) VALUES (?, ?, ?)', [reg.account.id, feat, n]);
        await page.addInitScript(([key, session]) => { localStorage.setItem(key, JSON.stringify(session)); }, ['starfall.session', { token: reg.token, username: user, expiresAt: reg.expiresAt }]);
        await page.goto(url);
        await page.waitForSelector('#account[data-state=in]', { timeout: 30000 });
        await openCosmetics();
        // leaving and coming back must not change the preview's resolution
        const size = () => page.evaluate(() => document.querySelector('.cos-preview').width);
        const first = await size();
        await menuView(page, 'play'); await openCosmetics(); await page.waitForTimeout(1000);
        if (await size() !== first) throw new Error(`the preview changed size on reopening: ${first} -> ${await size()}`);
        for (const id of ['emblem.hunter', 'marking.bands']) {
          await page.click(`#cosmetics [data-id="${id}"]`);
          await page.waitForSelector(`#cosmetics [data-id="${id}"].on`, { timeout: 10000 });
        }
        await page.waitForTimeout(4000);
        await page.screenshot({ path: path.join(out, 'cosmetics-account.png') });
        await menuView(page, 'play');
        await page.click('#play-solo');
        await deployKey(page);
        await page.waitForFunction(() => { const g = window.starfall.game; return g.mode === 'soldier' && g.myBody.q && g.myBody.cosmetics?.emblem === 'emblem.hunter'; }, null, { timeout: 60000 });
        const mine = await page.evaluate(() => { const g = window.starfall.game, m = g.net.match; return { me: m.players.get(g.myId).cosmetics, bots: [...m.players.values()].filter((p) => p.bot && p.cosmetics).length }; });
        if (mine.me?.marking !== 'marking.bands' || mine.bots) throw new Error(`wrong cosmetics in the match: ${JSON.stringify(mine)}`);
        await page.waitForTimeout(3000);
        await page.screenshot({ path: path.join(out, 'cosmetics-battle.png') });
      });
    }
  } finally { await cosApp?.stop().catch(() => {}); }

  await browser.close();
} catch (e) {
  console.error(e.message);
  failures.push('setup');
}
stop();
console.log(failures.length ? `\n${failures.length} scenario(s) failed. Screenshots in ${out}` : `\nAll scenarios passed. Screenshots in ${out}`);
process.exit(failures.length ? 1 : 0);
