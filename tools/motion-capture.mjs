// M.2 step 1 (second diagnosis): motion capture of the real game characters in headless Chromium.
// Starts the game server (Vite dev middleware), loads tools/motion-capture-page.js, and for every race runs the scripted
// scenarios (idle, jog, sprint, strafe, backpedal, turn, runturn, jump, land, melee, ranged, hit, death) on a fixed
// 60 Hz clock through the real shared physics, the real Character / locomotion / camera rig / snapshot interpolation.
// Writes to the output directory (default artifacts/stepM2/v2):
//   <race>-<scenario>.png    contact sheets (rows named in the sheet; some rows are every 60 Hz frame)
//   dump/<race>.csv           frame-by-frame numeric dump (joint angles, foot heights, contact flags, ...), local + others
//   proportions.json          rest-pose proportions of each race model
//   metrics.json, metrics.txt per race and scenario measurements (see analyse())
// Usage: node tools/motion-capture.mjs [--out artifacts/stepM2/v2] [--port 3523] [--races terran,graven] [--scenarios jog,sprint]
//          [--qchar]   (Q.1 spike: the Terran is the Quaternius-rig soldier; output files get a -q suffix)
//          [--arrival solo|online|ideal]   (snapshot arrival model for the others' view, default solo; see motion-capture-page.js)
//          [--qchar]   (Q.1 spike: the Terran is the Quaternius-rig soldier, see client/src/q-character.js; output files get a -q suffix)
// Playwright is taken from node_modules or the global install (npm root -g). Game code is not changed.

import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RACE_IDS } from '../shared/races.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const port = Number(opt('port', 3523));
const races = opt('races', RACE_IDS.join(',')).split(',');
const scen = opt('scenarios', null)?.split(',');
const arrival = opt('arrival', 'solo');   // how snapshots reach the page for the others' view: solo | online | ideal
const gaitLook = opt('gait', 'sprinter');   // gait look (M.3e): sprinter | runner, set as the starfall.gait setting
const qchar = args.includes('--qchar');     // Q.1 spike: Terran = QCharacter (client/src/q-character.js); files get a -q suffix
const sfx = qchar ? '-q' : '';
const out = path.resolve(root, opt('out', 'artifacts/stepM2/v2'));
fs.mkdirSync(path.join(out, 'dump'), { recursive: true });
const base = `http://localhost:${port}`;

function loadPlaywright() {
  const req = createRequire(import.meta.url);
  try { return req('playwright'); } catch { /* fall back to a global install */ }
  return req(path.join(execSync('npm root -g').toString().trim(), 'playwright'));
}
const { chromium } = loadPlaywright();

const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 120; i++) { try { if ((await fetch(base)).ok) break; } catch { /* not up yet */ } await new Promise((r) => setTimeout(r, 500)); }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
await page.addInitScript(([g, q]) => { window.__QCHAR = q; try { localStorage.setItem('starfall.gait', g); localStorage.setItem('starfall.qchar', q ? '1' : '0'); } catch { /* none */ } }, [gaitLook, qchar]);
page.on('pageerror', (e) => console.error('page error:', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.error('console:', m.text()); });
await page.route(`${base}/__mocap.html`, (route) => route.fulfill({
  contentType: 'text/html',
  body: `<!doctype html><body style="margin:0;background:#000"><script type="module">
    window.MC = await import('/@fs${path.join(here, 'motion-capture-page.js')}'); window.MCready = true;</script></body>`,
}));
await page.goto(`${base}/__mocap.html`);
await page.waitForFunction(() => window.MCready, null, { timeout: 180000 });

// ------------------------------------------------------------------ analysis helpers
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
const std = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };
const r = (x, n = 2) => (Number.isFinite(x) ? +x.toFixed(n) : null);
const deg = (x) => Math.round(x * 57.2958);
const corr = (a, b) => { const ma = mean(a), mb = mean(b); let s = 0, sa = 0, sb = 0; for (let i = 0; i < a.length; i++) { s += (a[i] - ma) * (b[i] - mb); sa += (a[i] - ma) ** 2; sb += (b[i] - mb) ** 2; } return s / Math.sqrt(sa * sb || 1); };
/** Lag of b behind a in degrees of `period` frames (circular cross-correlation over whole periods). */
function phaseLag(a, b, period) {
  period = Math.round(period);
  if (!(period > 2) || a.length < period) return null;
  const n = Math.floor(a.length / period) * period, ma = mean(a.slice(0, n)), mb = mean(b.slice(0, n));
  let best = -Infinity, lag = 0;
  for (let k = 0; k < period; k++) { let s = 0; for (let i = 0; i < n; i++) s += (a[i] - ma) * (b[(i + k) % n] - mb); if (s > best) { best = s; lag = k; } }
  return Math.round((lag / period) * 360);
}

/** Per-frame derived quantities for one view ('L' local or 'O' others) of a scenario. */
function derive(fr, view) {
  return fr.map((F, i) => {
    const V = F[view], P = V.P;
    const gx = view === 'L' ? F.px : V.gx, gz = view === 'L' ? F.pz : V.gz;
    const prev = fr[Math.max(0, i - 1)], nx = view === 'L' ? prev.px : prev[view].gx, nz = view === 'L' ? prev.pz : prev[view].gz;
    const vx = (gx - nx) * 60, vz = (gz - nz) * 60;
    const aim = view === 'L' ? F.aim : V.aim;
    const sp = Math.hypot(vx, vz);
    const head = sp > 0.6 ? Math.atan2(vx, vz) : aim;           // travel heading (sagittal plane of the legs)
    const hx = Math.sin(head), hz = Math.cos(head);
    const foot = (s) => Math.min(P[`${s}Foot`][1], P[`${s}ToeBase`]?.[1] ?? 9);
    const thigh = (s) => { const a = P[`${s}UpLeg`], b = P[`${s}Leg`]; const fwd = (b[0] - a[0]) * hx + (b[2] - a[2]) * hz; return Math.atan2(fwd, a[1] - b[1]); };
    const knee = (s) => {
      const h = P[`${s}UpLeg`], k = P[`${s}Leg`], f = P[`${s}Foot`];
      const A = [k[0] - h[0], k[1] - h[1], k[2] - h[2]], B = [f[0] - k[0], f[1] - k[1], f[2] - k[2]];
      return Math.acos(Math.max(-1, Math.min(1, (A[0] * B[0] + A[1] * B[1] + A[2] * B[2]) / Math.hypot(...A) / Math.hypot(...B))));
    };
    const ax = Math.sin(aim), az = Math.cos(aim);   // arms swing in the body's frame: measured along the aim, not along the travel
    const uarm = (s) => { const a = P[`${s}Arm`], b = P[`${s}ForeArm`]; const fwd = (b[0] - a[0]) * ax + (b[2] - a[2]) * az; return Math.atan2(fwd, a[1] - b[1]); };
    const hand = (s) => (P[`${s}Hand`][0] - P.Spine2[0]) * ax + (P[`${s}Hand`][2] - P.Spine2[2]) * az;
    const lineYaw = (a, b) => Math.atan2(P[a][0] - P[b][0], P[a][2] - P[b][2]);
    let twist = lineYaw('LeftArm', 'RightArm') - lineYaw('LeftUpLeg', 'RightUpLeg');
    twist = Math.atan2(Math.sin(twist), Math.cos(twist));
    const up = [P.Head[0] - P.Hips[0], P.Head[1] - P.Hips[1], P.Head[2] - P.Hips[2]];
    const aimx = Math.sin(aim), aimz = Math.cos(aim);
    const lean = Math.atan2(up[0] * aimx + up[2] * aimz, up[1]);  // + forward, along the aim
    return {
      t: F.t, gx, gz, vx, vz, sp, head, aim, speedPhys: F.speed, py: F.py,
      fyL: foot('Left'), fyR: foot('Right'), fL: P.LeftFoot, fR: P.RightFoot, plL: V.pl[0], plR: V.pl[1],
      thL: thigh('Left'), thR: thigh('Right'), knL: knee('Left'), knR: knee('Right'),
      haL: hand('Left'), haR: hand('Right'), uaL: uarm('Left'), uaR: uarm('Right'), handUp: Math.max(P.LeftHand[1] - P.LeftArm[1], P.RightHand[1] - P.RightArm[1]),
      hipsY: P.Hips[1], headY: P.Head[1], twist, lean, lspeed: V.lspeed, clock: V.clock, back: V.back, phi: V.phi,
      extrap: V.extrap, gun: F.gun, handLw: P.LeftHand, handRw: P.RightHand, dying: F.dying,
    };
  });
}

/** Gait numbers over a window [a, b) seconds. */
function gaitStats(D, a, b) {
  const W = D.filter((d) => d.t >= a && d.t < b);
  if (W.length < 10) return null;
  const lifts = [[], []], lands = [[], []];
  for (let i = 1; i < W.length; i++) {
    for (const [j, k] of [[0, 'plL'], [1, 'plR']]) {
      if (W[i - 1][k] && !W[i][k]) lifts[j].push(i);
      if (!W[i - 1][k] && W[i][k]) lands[j].push(i);
    }
  }
  const cyc = lifts[0].length > 1 ? (lifts[0][lifts[0].length - 1] - lifts[0][0]) / (lifts[0].length - 1) : NaN;
  const lp = lifts[1].map((iR) => { const iL = lifts[0].filter((x) => x <= iR).pop(); return iL === undefined ? null : ((iR - iL) / cyc) * 360; }).filter((x) => x != null);
  // step rhythm: touchdown intervals L->R vs R->L
  const tds = [...lands[0].map((i) => ({ i, s: 0 })), ...lands[1].map((i) => ({ i, s: 1 }))].sort((p, q) => p.i - q.i);
  const iv = [[], []];
  for (let i = 1; i < tds.length; i++) if (tds[i].s !== tds[i - 1].s) iv[tds[i - 1].s].push(tds[i].i - tds[i - 1].i);
  const rhythm = Math.min(mean(iv[0]), mean(iv[1])) / Math.max(mean(iv[0]), mean(iv[1]));
  // step lengths between successive touchdowns (foot bone positions)
  const steps = [];
  for (let i = 1; i < tds.length; i++) {
    const A = W[tds[i - 1].i][tds[i - 1].s ? 'fR' : 'fL'], B = W[tds[i].i][tds[i].s ? 'fR' : 'fL'];
    steps.push(Math.hypot(B[0] - A[0], B[2] - A[2]));
  }
  // foot slide: horizontal motion of a foot the solver says is planted (frame to frame), and of a foot on the ground
  // by geometry (sole within 3 cm of the ground), over the distance the body travelled
  let slidePl = 0, slideGeo = 0, dist = 0, maxSlideFrame = 0;
  const g0 = Math.min(...W.map((d) => Math.min(d.fyL, d.fyR))) + 0.02;   // 'on the ground' by geometry: within 2 cm of the lowest sole
  for (let i = 1; i < W.length; i++) {
    dist += Math.hypot(W[i].gx - W[i - 1].gx, W[i].gz - W[i - 1].gz);
    for (const s of ['L', 'R']) {
      const f0 = W[i - 1][`f${s}`], f1 = W[i][`f${s}`], m = Math.hypot(f1[0] - f0[0], f1[2] - f0[2]);
      if (W[i - 1][`pl${s}`] && W[i][`pl${s}`]) { slidePl += m; maxSlideFrame = Math.max(maxSlideFrame, m); }
      if (W[i - 1][`fy${s}`] < g0 && W[i][`fy${s}`] < g0) slideGeo += m;
    }
  }
  const fyL = W.map((d) => d.fyL), fyR = W.map((d) => d.fyR);
  const thL = W.map((d) => d.thL), thR = W.map((d) => d.thR);
  const hipsY = W.map((d) => d.hipsY), headY = W.map((d) => d.headY), twist = W.map((d) => d.twist);
  const sp = mean(W.map((d) => d.sp));
  return {
    speed: r(sp), cycleS: r(cyc / 60, 3), cadenceSpm: Number.isFinite(cyc) ? Math.round(7200 / cyc) : null,
    liftPhaseDeg: lp.length ? Math.round(mean(lp)) : null, rhythm: r(rhythm),
    thighPhaseDeg: phaseLag(thL, thR, cyc), footYPhaseDeg: phaseLag(fyL, fyR, cyc), footYcorr: r(corr(fyL, fyR)),
    flightSolver: r(W.filter((d) => !d.plL && !d.plR).length / W.length), doubleSupport: r(W.filter((d) => d.plL && d.plR).length / W.length),
    bothFeetUp5cm: r(W.filter((d) => d.fyL > g0 + 0.03 && d.fyR > g0 + 0.03).length / W.length),
    stepM: r(mean(steps)), strideM: r(2 * mean(steps)),
    slidePlanted: r(slidePl / Math.max(dist, 0.01), 3), slideGround: r(slideGeo / Math.max(dist, 0.01), 3), maxSlideFrameCm: r(maxSlideFrame * 100, 1),
    thighFwdBackDeg: [deg(Math.max(...thL)), deg(-Math.min(...thL))],
    kneeMaxDeg: deg(Math.max(...W.map((d) => d.knL))), footLiftM: r(Math.max(...fyL) - Math.min(...fyL)),
    handSwingM: r(Math.max(...W.map((d) => d.haL)) - Math.min(...W.map((d) => d.haL))), handAboveShoulderM: r(Math.max(...W.map((d) => d.handUp)), 3),
    armVsOppThighDeg: phaseLag(thR, W.map((d) => d.uaL), cyc), upperArmFwdBackDeg: [deg(Math.max(...W.map((d) => d.uaL))), deg(-Math.min(...W.map((d) => d.uaL)))], handFwdOfChestM: [r(Math.min(...W.map((d) => d.haL))), r(Math.max(...W.map((d) => d.haL)))], handLRDeg: phaseLag(W.map((d) => d.haL), W.map((d) => d.haR), cyc),
    pelvisBobM: r(Math.max(...hipsY) - Math.min(...hipsY), 3), headBobM: r(Math.max(...headY) - Math.min(...headY), 3),
    torsoTwistP2PDeg: deg(Math.max(...twist) - Math.min(...twist)), leanDeg: deg(mean(W.map((d) => d.lean))),
    loSpeedStd: r(std(W.map((d) => d.lspeed)), 3), accelRms: r(Math.sqrt(mean(W.slice(2).map((d, i) => ((d.vx - W[i + 1].vx) * 60) ** 2 + ((d.vz - W[i + 1].vz) * 60) ** 2))), 1),
    extrapFrames: W.filter((d) => d.extrap).length, backward: r(W.filter((d) => d.back).length / W.length),
  };
}

/** Steady windows per scenario (seconds). */
const STEADY = { jog: [1.4, 2.95], sprint: [1.6, 2.95], strafe: [1.0, 2.45], backpedal: [1.0, 2.45], runturn: [1.2, 2.4], land: [0.6, 1.3] };

function analyse(race, name, frames) {
  const L = derive(frames, 'L'), O = derive(frames, 'O');
  const res = { race, scenario: name };
  if (STEADY[name]) { res.local = gaitStats(L, ...STEADY[name]); res.others = gaitStats(O, ...STEADY[name]); }
  const cam = frames.map((f) => f.cam);
  if (STEADY[name]) {
    const [a, b] = STEADY[name];
    const C = cam.filter((_, i) => frames[i].t >= a && frames[i].t < b);
    const dd = (k) => C.slice(2).map((c, i) => c[k] - 2 * C[i + 1][k] + C[i][k]);
    // screen jitter of the hips in the chase camera, in pixels of a 1080-line screen (tile is 240 lines)
    res.chaseCam = { hipsScreenJitterPx1080: r(Math.sqrt(mean([...dd('sy'), ...dd('sx')].map((x) => x * x))), 2), hipsScreenYRangePx1080: r(Math.max(...C.map((c) => c.sy)) - Math.min(...C.map((c) => c.sy)), 1), hipsScreenXRangePx1080: r(Math.max(...C.map((c) => c.sx)) - Math.min(...C.map((c) => c.sx)), 1) };
  }
  if (name === 'jog' || name === 'sprint') {
    const tSp = (lo, hi, from) => { const top = Math.max(...L.map((d) => d.speedPhys)); const a = L.find((d) => d.t >= from && d.speedPhys >= lo * top); const b = L.find((d) => d.t >= from && d.speedPhys >= hi * top); return r(b.t - a.t, 3); };
    const rel = 3.0, after = L.filter((d) => d.t >= rel);
    const stopT = after.find((d) => d.speedPhys < 0.5)?.t;
    let steps = 0; for (let i = 1; i < after.length; i++) for (const k of ['plL', 'plR']) if (after[i - 1][k] && !after[i][k]) steps++;
    const settled = after.find((d, i) => d.plL && d.plR && after.slice(i).every((e) => e.plL && e.plR))?.t;
    const startLifts = L.filter((d, i) => i && d.t >= 0.3 && d.t < 0.8 && ((L[i - 1].plL && !d.plL) || (L[i - 1].plR && !d.plR))).map((d) => r(d.t - 0.3, 3));
    res.startStop = {
      accel10to90s: tSp(0.1, 0.9, 0.3), firstLiftsAfterPress: startLifts.slice(0, 3), stopTo05ms: r(stopT - rel, 3),
      stepsAfterRelease: steps, feetSettledAfterS: settled ? r(settled - rel, 3) : null,
      maxBackLeanDeg: deg(Math.min(...after.map((d) => d.lean))), maxFwdLeanStartDeg: deg(Math.max(...L.filter((d) => d.t < 1).map((d) => d.lean))),
      stopSlide: gaitStats(L, rel, rel + 0.7)?.slidePlanted,
    };
  }
  if (name === 'jump' || name === 'land') {
    const air = L.filter((d) => !frames[Math.round(d.t * 60)].ground);
    const t0 = air[0]?.t, t1 = air[air.length - 1]?.t;
    const before = mean(L.filter((d) => d.t < (t0 ?? 0) - 0.05 && d.t > (t0 ?? 0) - 0.3).map((d) => d.hipsY - d.py));
    const post = L.filter((d) => d.t > t1 && d.t < t1 + 0.6);
    const minH = Math.min(...post.map((d) => d.hipsY - d.py));
    res.jump = {
      airTimeS: r(t1 - t0 + 1 / 60, 3), apexM: r(Math.max(...L.map((d) => d.py)), 2), landingDipM: r(before - minH, 3),
      dipAtS: r(post.find((d) => d.hipsY - d.py === minH)?.t - t1, 3), recover90S: r((post.find((d, i) => i > 2 && d.hipsY - d.py > before - 0.1 * (before - minH) && post[i - 1].hipsY - post[i - 1].py < d.hipsY - d.py)?.t ?? NaN) - t1, 3),
      airKneeMaxDeg: deg(Math.max(...air.map((d) => Math.max(d.knL, d.knR)))),
    };
  }
  if (name === 'turn') {
    let steps = 0; for (let i = 1; i < L.length; i++) for (const k of ['plL', 'plR']) if (L[i - 1][k] && !L[i][k]) steps++;
    const lag = frames.map((f) => Math.abs(Math.atan2(Math.sin(f.L.legWorld - f.aim), Math.cos(f.L.legWorld - f.aim))));
    res.turn = { pivotSteps: steps, maxPelvisLagDeg: deg(Math.max(...lag)), settledLagDeg: deg(lag[lag.length - 1]), slideM: r(gaitStats(L, 0, 2.6)?.slidePlanted * 0 + (() => { let s = 0; for (let i = 1; i < L.length; i++) for (const k of ['L', 'R']) if (L[i - 1][`pl${k}`] && L[i][`pl${k}`]) s += Math.hypot(L[i][`f${k}`][0] - L[i - 1][`f${k}`][0], L[i][`f${k}`][2] - L[i - 1][`f${k}`][2]); return s; })(), 3) };
  }
  if (['melee', 'heavy', 'lunge', 'stagger', 'ranged', 'recoilheavy', 'jog', 'sprint', 'strafe', 'backpedal', 'aim'].includes(name)) {
    const G = L.filter((d) => d.gun);
    const dist = (d, s) => Math.hypot(d.gun[0] - d[`hand${s}w`][0], d.gun[1] - d[`hand${s}w`][1], d.gun[2] - d[`hand${s}w`][2]);
    const near = G.map((d) => Math.min(dist(d, 'L'), dist(d, 'R')));
    const moving = G.filter((d) => d.sp > 2).map((d) => Math.min(dist(d, 'L'), dist(d, 'R')));
    res.weapon = { gunToNearestHandM: [r(Math.min(...near)), r(Math.max(...near))], whileMovingM: moving.length ? [r(Math.min(...moving)), r(Math.max(...moving))] : null };
  }
  if (name === 'death') {
    const last = frames[frames.length - 1], P = last.L.P;
    const dx = P.Head[0] - last.px, dz = P.Head[2] - last.pz;
    res.death = { headEndY: r(P.Head[1]), fallDirVsFacingDeg: deg(Math.atan2(Math.sin(Math.atan2(dx, dz) - last.aim), Math.cos(Math.atan2(dx, dz) - last.aim))), legsMovedAfterDeathM: r((() => { const a = frames.find((f) => f.t >= 0.8); const b = last; return Math.abs((a.L.P.LeftFoot[1] - a.L.P.RightFoot[1]) - (b.L.P.LeftFoot[1] - b.L.P.RightFoot[1])); })(), 3) };
  }
  if (name === 'idle') {
    const hy = L.map((d) => d.hipsY), hd = L.map((d) => d.headY);
    res.idle = { hipsMoveMm: Math.round((Math.max(...hy) - Math.min(...hy)) * 1000), headMoveMm: Math.round((Math.max(...hd) - Math.min(...hd)) * 1000), twistDeg: deg(Math.max(...L.map((d) => d.twist)) - Math.min(...L.map((d) => d.twist))) };
  }
  return res;
}

// ------------------------------------------------------------------ run
const proportions = [], metrics = [];
for (const race of races) {
  const t0 = Date.now();
  proportions.push(await page.evaluate((race) => window.MC.proportions(race), race));
  const res = await page.evaluate(([race, scen, arrival]) => window.MC.captureRace(race, scen || Object.keys(window.MC.SCENARIOS), { arrival }), [race, scen, arrival]);
  if (!res.model) console.warn(`${race}: GLB did not load; the built-in rig was captured`);
  const csv = ['scenario,view,t,px,py,pz,aim,speed,lspeed,phi,clock,backward,plL,plR,footYL,footYR,thighL,thighR,kneeL,kneeR,handFwdL,handFwdR,hipsY,headY,leanDeg,twistDeg'];
  for (const [name, fr] of Object.entries(res.frames)) {
    fs.writeFileSync(path.join(out, `${race}-${name}${sfx}.png`), Buffer.from(res.sheets[name].split(',')[1], 'base64'));
    for (const view of ['L', 'O']) {
      for (const d of derive(fr, view)) {
        csv.push([name, view === 'L' ? 'local' : 'others', d.t, r(d.gx, 3), r(d.py, 3), r(d.gz, 3), r(d.aim, 3), r(d.speedPhys, 3), r(d.lspeed, 3), r(d.phi, 3), d.clock ? 1 : 0, d.back ? 1 : 0,
          d.plL ? 1 : 0, d.plR ? 1 : 0, r(d.fyL, 3), r(d.fyR, 3), deg(d.thL), deg(d.thR), deg(d.knL), deg(d.knR), r(d.haL, 3), r(d.haR, 3), r(d.hipsY, 3), r(d.headY, 3), deg(d.lean), deg(d.twist)].join(','));
      }
    }
    metrics.push(analyse(race, name, fr));
  }
  fs.writeFileSync(path.join(out, 'dump', `${race}${sfx}.csv`), csv.join('\n') + '\n');
  console.log(`${race}: ${Object.keys(res.frames).length} scenarios in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}
fs.writeFileSync(path.join(out, `proportions${sfx}.json`), JSON.stringify(proportions, null, 2));
fs.writeFileSync(path.join(out, `metrics${sfx}.json`), JSON.stringify(metrics, null, 2));

// text report
const lines = [];
lines.push('PROPORTIONS (rest pose, metres)');
for (const p of proportions) lines.push(`${p.race.padEnd(8)} model ${p.height} hitbox ${p.hitbox} hip ${p.hipY} (${r(p.hipY / p.height)} of h) thigh ${p.thigh} shin ${p.shin} upperArm ${p.upperArm} foreArm ${p.foreArm} shoulderW ${p.shoulderW} hipW ${p.hipW}`);
lines.push('', 'GAIT (steady windows). view: local = my third-person body, others = through 20 Hz snapshots + interp');
const cols = ['speed', 'cycleS', 'cadenceSpm', 'stepM', 'liftPhaseDeg', 'rhythm', 'thighPhaseDeg', 'footYPhaseDeg', 'footYcorr', 'flightSolver', 'bothFeetUp5cm', 'doubleSupport', 'slidePlanted', 'slideGround', 'thighFwdBackDeg', 'kneeMaxDeg', 'footLiftM', 'handSwingM', 'handFwdOfChestM', 'upperArmFwdBackDeg', 'handAboveShoulderM', 'armVsOppThighDeg', 'pelvisBobM', 'headBobM', 'torsoTwistP2PDeg', 'leanDeg', 'loSpeedStd', 'accelRms', 'extrapFrames', 'backward'];
lines.push(['race', 'scenario', 'view', ...cols].join('\t'));
for (const m of metrics) for (const v of ['local', 'others']) if (m[v]) lines.push([m.race, m.scenario, v, ...cols.map((c) => JSON.stringify(m[v][c]))].join('\t'));
lines.push('', 'OTHER');
for (const m of metrics) {
  const rest = Object.fromEntries(Object.entries(m).filter(([k]) => !['race', 'scenario', 'local', 'others'].includes(k)));
  if (Object.keys(rest).length) lines.push(`${m.race} ${m.scenario}: ${JSON.stringify(rest)}`);
}
fs.writeFileSync(path.join(out, `metrics${sfx}.txt`), lines.join('\n') + '\n');
console.log(lines.join('\n'));
await browser.close();
server.kill();
process.exit(0);
