// M.2 step 1 (diagnosis) capture tool. Starts the dev server, opens headless Chromium, builds each race's real game
// Character (GLB model + client/src/locomotion.js) on a fixed 60 Hz clock and
//   1. saves a contact sheet per race: side and front views at 8 phases of one gait cycle, for the race picker's
//      speed (6 m/s), jog (JOG_SPEED x race speed) and sprint (SPRINT_SPEED x race speed): sheet-<race>.png
//   2. measures from the bones, every frame over two cycles: left/right thigh phase difference (cross-correlation
//      of the thigh's sagittal angle), foot-contact (lift-off) phase, flight and double-support fractions, stride,
//      cadence, thigh and knee ranges, hand swing, pelvis bob; prints a table and writes metrics.json
//   3. records the real race picker (main menu): 80 timestamped screenshots of the preview, as fast as headless
//      screenshots allow (about 3 per second in software GL, so it spans ~3 picker cycles): picker-<race>.png
//   4. writes dims.json (each model's measured leg dimensions) for gait-sim.mjs
// Usage: node artifacts/stepM2/capture.mjs [--out dir] [--port 3522] [--races terran,graven] [--no-picker] [--real] [--label x]
// Nothing in the game is changed; the only browser-side code is capture-page.js, loaded through Vite's /@fs/.

import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JOG_SPEED, SPRINT_SPEED } from '../../shared/constants.js';
import { RACES, RACE_IDS } from '../../shared/races.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const port = Number(opt('port', 3522));
const races = opt('races', RACE_IDS.join(',')).split(',');
const real = args.includes('--real');
const label = opt('label', real ? 'real' : '');
const suffix = label ? `-${label}` : '';
const out = path.resolve(root, opt('out', path.relative(root, here)));   // --out artifacts/stepM2/after
fs.mkdirSync(out, { recursive: true });
const base = `http://localhost:${port}`;

function loadPlaywright() {
  const req = createRequire(import.meta.url);
  try { return req('playwright'); } catch { /* fall back to a global install */ }
  const g = execSync('npm root -g').toString().trim();
  return req(path.join(g, 'playwright'));
}
const { chromium } = loadPlaywright();

const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 80; i++) { try { if ((await fetch(base)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 500)); }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.route(`${base}/__m2.html`, (route) => route.fulfill({
  contentType: 'text/html',
  body: `<!doctype html><body style="margin:0;background:#000"><script type="module">
    window.M2 = await import('/@fs${path.join(here, 'capture-page.js')}'); window.M2ready = true;</script></body>`,
}));
await page.goto(`${base}/__m2.html`);
await page.waitForFunction(() => window.M2ready, null, { timeout: 120000 });

// ------------------------------------------------------------------ analysis
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const r = (x, n = 2) => +x.toFixed(n);
/** Lag of b behind a, in degrees of one period (0..360), by circular cross-correlation over whole cycles. */
function phaseLag(a, b, period) {
  const ma = mean(a), mb = mean(b), n = Math.floor(a.length / period) * period || a.length;
  let best = -Infinity, lag = 0;
  for (let k = 0; k < period; k++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += (a[i] - ma) * (b[(i + k) % n] - mb);
    if (s > best) { best = s; lag = k; }
  }
  return (lag / period) * 360;
}

function analyse(run, race) {
  const F = run.frames, cyc = run.lifts[1] - run.lifts[0];
  const fr = F.slice(run.lifts[0], run.lifts[0] + 2 * cyc);
  // sagittal thigh angle: forward swing of the knee in front of the hip joint (rad, + forward); the character faces +z
  const thigh = (s, side) => { const h = s.P[`${side}UpLeg`], k = s.P[`${side}Leg`]; return Math.atan2(k[2] - h[2], h[1] - k[1]); };
  const knee = (s, side) => {
    const h = s.P[`${side}UpLeg`], k = s.P[`${side}Leg`], f = s.P[`${side}Foot`];
    const a = [k[0] - h[0], k[1] - h[1], k[2] - h[2]], b = [f[0] - k[0], f[1] - k[1], f[2] - k[2]];
    const d = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / Math.hypot(...a) / Math.hypot(...b);
    return Math.acos(Math.max(-1, Math.min(1, d)));
  };
  const tL = fr.map((s) => thigh(s, 'Left')), tR = fr.map((s) => thigh(s, 'Right'));
  const footY = (side) => fr.map((s) => s.P[`${side}Foot`][1]);
  const fyL = footY('Left'), fyR = footY('Right');
  const handL = fr.map((s) => s.P.LeftHand[2] - s.P.Spine2[2]), handR = fr.map((s) => s.P.RightHand[2] - s.P.Spine2[2]);
  const handAbove = fr.map((s) => Math.max(s.P.LeftHand[1] - s.P.LeftArm[1], s.P.RightHand[1] - s.P.RightArm[1]));   // + = a hand above its shoulder joint
  const hipsY = fr.map((s) => s.P.Hips[1]);
  // contact from the solver's flags (exact) and lift-off events
  const lifts = [[], []];
  for (let i = 1; i < fr.length; i++) for (let j = 0; j < 2; j++) if (fr[i - 1].pl[j] && !fr[i].pl[j]) lifts[j].push(i);
  const lp = lifts[1].map((iR) => { const iL = lifts[0].filter((x) => x <= iR).pop(); return iL === undefined ? null : ((iR - iL) / cyc) * 360; }).filter((x) => x != null);
  const frac = (fn) => r(fr.filter(fn).length / fr.length);
  const leftAtPlusX = fr[0].P.LeftUpLeg[0] > fr[0].P.RightUpLeg[0];
  return {
    race, label: run.label, speed: r(run.speed), cycleS: r(cyc / 60, 3), cadenceSpm: Math.round(120 / (cyc / 60)),
    strideM: r(run.speed * cyc / 60), thighPhaseDeg: Math.round(phaseLag(tL, tR, cyc)), liftPhaseDeg: lp.length ? Math.round(mean(lp)) : null,
    handPhaseDeg: Math.round(phaseLag(handL, handR, cyc)), armVsOppLegDeg: Math.round(phaseLag(tR, handL, cyc)),
    flight: frac((s) => !s.pl[0] && !s.pl[1]), doubleSupport: frac((s) => s.pl[0] && s.pl[1]),
    thighDegL: [Math.round(Math.min(...tL) * 57.3), Math.round(Math.max(...tL) * 57.3)],
    kneeMaxDegL: Math.round(Math.max(...fr.map((s) => knee(s, 'Left'))) * 57.3),
    footLiftM: r(Math.max(...fyL) - Math.min(...fyL)), handSwingM: r(Math.max(...handL) - Math.min(...handL)),
    handAboveShoulderM: r(Math.max(...handAbove), 3),
    pelvisBobM: r(Math.max(...hipsY) - Math.min(...hipsY), 3), leanDeg: Math.round(mean(fr.map((s) => s.pose.lean)) * 57.3),
    leftBoneAtPlusX: leftAtPlusX,
  };
}

// ------------------------------------------------------------------ 1-2: per-race sheets and metrics
const metrics = [], dims = {};
for (const race of races) {
  const k = RACES[race].speed;
  const speeds = [{ label: 'picker', speed: 6 }, { label: 'jog', speed: JOG_SPEED * k }, { label: 'sprint', speed: SPRINT_SPEED * k }];
  const res = await page.evaluate(([race, speeds, real]) => window.M2.captureRace(race, speeds, { real }), [race, speeds, real]);
  if (!res.model) console.warn(`${race}: GLB model did not load, the built-in rig was captured`);
  fs.writeFileSync(path.join(out, `sheet-${race}${suffix}.png`), Buffer.from(res.sheet.split(',')[1], 'base64'));
  dims[race] = res.dims;
  for (const run of res.runs) metrics.push(analyse(run, race));
}
if (!real) fs.writeFileSync(path.join(out, 'dims.json'), JSON.stringify(dims, null, 2));
fs.writeFileSync(path.join(out, `metrics${suffix}.json`), JSON.stringify(metrics, null, 2));
console.log('race     gait    m/s   cycle spm  stride thighPh liftPh handPh arm-vs-oppLeg flight dbl  thigh[deg]  kneeMax footLift handSwing handAbove bob   lean  L@+x');
for (const m of metrics) {
  console.log(`${m.race.padEnd(8)} ${m.label.padEnd(7)}${String(m.speed).padStart(5)} ${m.cycleS.toFixed(2)} ${String(m.cadenceSpm).padStart(4)} ${m.strideM.toFixed(2).padStart(6)} ${String(m.thighPhaseDeg).padStart(6)} ${String(m.liftPhaseDeg).padStart(6)} ${String(m.handPhaseDeg).padStart(6)} ${String(m.armVsOppLegDeg).padStart(8)}      ${m.flight.toFixed(2)}  ${m.doubleSupport.toFixed(2)}  [${m.thighDegL.join(',')}]`.padEnd(120) + `${String(m.kneeMaxDegL).padStart(4)}   ${m.footLiftM.toFixed(2)}     ${m.handSwingM.toFixed(2)}   ${String(m.handAboveShoulderM).padStart(6)}   ${m.pelvisBobM.toFixed(3)}  ${m.leanDeg}   ${m.leftBoneAtPlusX}`);
}

// ------------------------------------------------------------------ 3: the real race picker
if (!args.includes('--no-picker') && !real) {
  for (const race of races) {
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await p.addInitScript((race) => localStorage.setItem('starfall.race', race), race);
    await p.goto(base);
    const el = await p.waitForSelector('#race-preview');
    await p.waitForTimeout(2500);                          // let the GLB load
    const shots = [], labels = [];
    const t0 = Date.now();
    for (let i = 0; i < 80; i++) {                         // at most 10 fps; slower in software GL
      const due = t0 + i * 100;
      if (Date.now() < due) await p.waitForTimeout(due - Date.now());
      shots.push('data:image/png;base64,' + (await el.screenshot()).toString('base64'));
      labels.push(`${((Date.now() - t0) / 1000).toFixed(1)}s`);
    }
    const sheet = await page.evaluate(([u, l]) => window.M2.compose(u, 16, 130, 150, l), [shots, labels]);
    fs.writeFileSync(path.join(out, `picker-${race}.png`), Buffer.from(sheet.split(',')[1], 'base64'));
    await p.close();
  }
}
await browser.close();
server.kill();
process.exit(0);
