// Motion capture for M.1 (movement and animation feel). Drives the real client (solo) in headless Chromium on a
// VIRTUAL CLOCK (fixed 60 Hz frames, performance.now and requestAnimationFrame replaced), presses real keys, and samples
// every frame: the soldier's world motion, the third-person model's bone world positions and rotations, the camera,
// and a remote bot's body. Writes metrics-<label>.json, frames-<label>/*.png and one contact sheet per scenario.
//   node artifacts/stepM1/capture.mjs --label before --port 3511 [--only run,strafe] [--shots 1]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const label = opt('label', 'before'), port = Number(opt('port', 3511));
const only = opt('only', '') ? opt('only', '').split(',') : null;
const wantShots = opt('shots', '1') !== '0';
const view = opt('view', 'default'); // 'side': hold the camera at the character's side, close, HUD hidden (contact sheets)
const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, '../..');
const base = `http://localhost:${port}`;
const framesDir = path.join(here, `frames-${label}`);
mkdirSync(framesDir, { recursive: true });
const { chromium } = createRequire(import.meta.url)('playwright');

const server = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore' });
process.on('exit', () => server.kill());
for (let i = 0; i < 80; i++) { try { if ((await fetch(base)).ok) break; } catch { /* not up */ } await new Promise((r) => setTimeout(r, 500)); }

const DT = 1000 / 60; // ms per virtual frame
const PLANT = 0.02; // m: an ankle within this of its standing height counts as planted (ground contact)

// ------------------------------------------------------------------ scenarios
// Each segment: frames (multiple of 5), keys held, optional walk toggle, optional yaw rate override.
const K = { fwd: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', sl: 'KeyZ', sr: 'KeyC', jump: 'Space' };
const SCEN = [
  { name: 'idle', seg: [{ f: 120, keys: [] }] },
  { name: 'walk', walk: true, seg: [{ f: 30, keys: [] }, { f: 150, keys: [K.fwd] }] },
  { name: 'run', seg: [{ f: 30, keys: [] }, { f: 180, keys: [K.fwd] }] },
  { name: 'strafe', seg: [{ f: 30, keys: [] }, { f: 120, keys: [K.sr] }, { f: 120, keys: [K.sl] }] },
  { name: 'backpedal', seg: [{ f: 30, keys: [] }, { f: 150, keys: [K.back] }] },
  { name: 'diagonal', seg: [{ f: 30, keys: [] }, { f: 150, keys: [K.fwd, K.sr] }] },
  { name: 'jump_run', shotFrom: 85, seg: [{ f: 90, keys: [K.fwd] }, { f: 5, keys: [K.fwd, K.jump] }, { f: 115, keys: [K.fwd] }] },
  { name: 'jump_stand', shotFrom: 55, seg: [{ f: 60, keys: [] }, { f: 5, keys: [K.jump] }, { f: 115, keys: [] }] },
  { name: 'turn_run', shotFrom: 55, seg: [{ f: 60, keys: [K.fwd] }, { f: 90, keys: [K.fwd, K.left] }, { f: 60, keys: [K.fwd] }] },
  { name: 'turn_idle', shotFrom: 25, seg: [{ f: 30, keys: [] }, { f: 60, keys: [K.left] }, { f: 60, keys: [] }, { f: 60, keys: [K.right] }, { f: 30, keys: [] }] },
  { name: 'transitions', shotFrom: 40, seg: [{ f: 45, keys: [] }, { f: 90, keys: [K.fwd] }, { f: 90, keys: [] }, { f: 90, keys: [K.fwd] }, { f: 60, keys: [K.back] }, { f: 60, keys: [] }] },
  { name: 'walk_run_toggle', shotFrom: 45, seg: [{ f: 60, keys: [K.fwd], walk: true }, { f: 90, keys: [K.fwd], walk: false }, { f: 60, keys: [K.fwd], walk: true }] },
];

// ------------------------------------------------------------------ in-page instrumentation
const INIT = () => {
  const realRaf = window.requestAnimationFrame.bind(window), realNow = performance.now.bind(performance);
  window.__virt = false; window.__vt = 0; window.__q = [];
  performance.now = () => (window.__virt ? window.__vt : realNow());
  window.requestAnimationFrame = (cb) => { if (window.__virt) { window.__q.push(cb); return window.__q.length; } return realRaf(cb); };
  window.__step = (ms) => { window.__vt += ms; const q = window.__q.splice(0); for (const cb of q) cb(window.__vt); };
};

const SETUP = () => {
  const g = window.starfall.game, THREE_V = g.camera.position.constructor;
  window.__g = g;
  const m = g.net.match;
  g.net.close(); // stop the solo timer: this harness ticks the match itself
  window.__tick = 0;
  window.__v = { a: new THREE_V(), b: new THREE_V(), c: new THREE_V() };
  const c = g.myBody;
  const find = (re) => { let o = null; c.model.scene.traverse((n) => { if (!o && n.isBone && re.test(n.name)) o = n; }); return o; };
  window.__bones = {
    footL: find(/LeftFoot$/), footR: find(/RightFoot$/), toeL: find(/LeftToeBase$/), toeR: find(/RightToeBase$/),
    hipL: find(/LeftUpLeg$/), hipR: find(/RightUpLeg$/), kneeL: find(/LeftLeg$/), kneeR: find(/RightLeg$/),
    hips: find(/Hips$/), spine: find(/Spine$/), spine2: find(/Spine2$/), head: find(/Head$/),
    armL: find(/LeftArm$/), armR: find(/RightArm$/), foreL: find(/LeftForeArm$/), foreR: find(/RightForeArm$/), handL: find(/LeftHand$/), handR: find(/RightHand$/),
  };
  const Q = g.camera.quaternion.constructor;
  window.__q0 = new Q();
  // One sample per frame.
  window.__rec = () => {
    const s = g.soldier, out = { t: performance.now(), pos: s.pos.toArray(), vel: s.vel.toArray(), yaw: s.yaw, onGround: s.onGround, speed: s.speed, anim: s.anim };
    out.ground = g.terrain.heightAt(s.pos.x, s.pos.z);
    out.cam = g.camera.position.toArray();
    out.camYaw = s.rig.yaw; out.camActual = s.rig.actual;
    out.grp = { p: c.group.position.toArray(), ry: c.group.rotation.y, visible: c.group.visible };
    const P = {}, R = {};
    for (const [k, b] of Object.entries(window.__bones)) {
      if (!b) continue;
      b.getWorldPosition(window.__v.a); P[k] = window.__v.a.toArray();
      b.getWorldQuaternion(window.__q0); R[k] = window.__q0.toArray();
    }
    out.P = P; out.R = R;
    const lo = c.loco; if (lo) out.loco = { legs: lo.legs.map((l) => ({ pl: l.planted, hx: l.hx, hz: l.hz, ox: l.ox, oz: l.oz, lift: l.lift, gy: l.gy, w: l.w })), Pc: lo.Pc, legWorld: lo.legWorld, osc: lo.osc.yaw, pulled: lo.debug.pulled };
    return out;
  };
  // Remote bodies sample (for interpolation metrics).
  window.__recRemote = () => [...g.bodies.entries()].filter(([, b]) => b.alive && b.character.group.visible).map(([id, b]) => {
    const f = (re) => { let o = null; b.character.model?.scene.traverse((n) => { if (!o && n.isBone && re.test(n.name)) o = n; }); return o; };
    b.__fb ||= { fl: f(/LeftFoot$/), fr: f(/RightFoot$/) };
    const P = {};
    for (const k of ['fl', 'fr']) if (b.__fb[k]) { b.__fb[k].getWorldPosition(window.__v.b); P[k] = window.__v.b.toArray(); }
    return { id, p: b.character.group.position.toArray(), ry: b.character.group.rotation.y, P, a: 0 };
  });
  window.__frame = (n, matchEvery = 3) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      window.__step(1000 / 60);
      window.__tick++;
      if (window.__tick % matchEvery === 0) m.tick(1 / 20);
      out.push(window.__rec());
    }
    return out;
  };
  window.__place = (x, z, yaw) => {
    const me = m.players.get(g.myId), s = g.soldier, y = m.terrain.heightAt(x, z) + 0.1;
    me.maxHp = me.hp = 99999; me.pos.x = x; me.pos.y = y; me.pos.z = z; if (me.vel) { me.vel.x = 0; me.vel.y = 0; me.vel.z = 0; }
    s.pos.set(x, y, z); s.vel.set(0, 0, 0); s.yaw = yaw; s.rig.orbit = 0; s.rig.pitch = -0.2;
    if (window.__view === 'side') { s.rig.orbiting = true; s.rig.orbit = 1.35; s.rig.pitch = -0.08; s.rig.zoomTarget = s.rig.dist = 3.4; document.getElementById('hud').style.display = 'none'; }
    g.controls.walk = false;
  };
};

// ------------------------------------------------------------------ analysis (node side)
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const hyp = (a, b) => Math.hypot(a, b);
const quatAng = (a, b) => { const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]); return 2 * Math.acos(Math.min(1, d)); };
const pct = (arr, p) => { if (!arr.length) return 0; const s = [...arr].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const r3 = (v) => Math.round(v * 1000) / 1000;

function analyse(sc, samples, restFootH) {
  const n = samples.length, out = { frames: n, seconds: r3(n / 60) };
  // body speed from positions (independent of s.speed)
  const spd = samples.map((s, i) => (i ? hyp(s.pos[0] - samples[i - 1].pos[0], s.pos[2] - samples[i - 1].pos[2]) * 60 : 0));
  out.speedMax = r3(Math.max(...spd)); out.distance = r3(spd.reduce((a, b) => a + b, 0) / 60);
  // foot slide: planted = ankle within +plantTol of the rest standing ankle height, on the ground, body moving
  // A foot counts as planted while its ankle stays within PLANT of its standing height. The first and last frame of each
  // contact are touch-down and lift-off, not stance, so slide is measured from the third frame of a contact on.
  const slide = { L: [], R: [] }, plantedFrames = { L: 0, R: 0 }, footLift = { L: [], R: [] }, mv = [];
  let clipMax = 0;
  for (let i = 2; i < n; i++) {
    const s0 = samples[i - 2], a = samples[i - 1], b = samples[i];
    if (!s0.onGround || !a.onGround || !b.onGround) continue;
    for (const side of ['L', 'R']) {
      const low = (s) => s.P[`foot${side}`][1] - s.ground <= restFootH + PLANT;
      const hb = b.P[`foot${side}`][1] - b.ground;
      footLift[side].push(hb - restFootH);
      clipMax = Math.max(clipMax, restFootH - hb);
      if (low(b)) plantedFrames[side]++;
      if (low(s0) && low(a) && low(b)) {
        const fa = a.P[`foot${side}`], fb = b.P[`foot${side}`];
        const v = hyp(fb[0] - fa[0], fb[2] - fa[2]) * 60;
        slide[side].push(v);
        if (spd[i] > 2) mv.push(v / spd[i]);
      }
    }
  }
  const all = [...slide.L, ...slide.R];
  out.foot = {
    plantedFraction: r3((plantedFrames.L + plantedFrames.R) / Math.max(1, 2 * (n - 2))),
    slideMean: r3(mean(all)), slideP95: r3(pct(all, 0.95)), slideMax: r3(Math.max(0, ...all)),
    ankleLiftMax: r3(Math.max(0, ...footLift.L, ...footLift.R)), groundClipMax: r3(clipMax),
  };
  out.foot.slideRatioMovingMean = r3(mean(mv)); out.foot.slideRatioMovingP95 = r3(pct(mv, 0.95));
  // stride: foot offset from the hip along the heading, per leg, p2p over the steady last 40% (only where moving)
  const steady = samples.map((s, i) => [s, i]).filter(([, i]) => spd[i] > 1.5).map(([s]) => s);
  if (steady.length > 30) {
    const ss = steady.slice(Math.floor(steady.length * 0.4));
    const sp = mean(ss.map((s) => hyp(s.vel[0], s.vel[2])));
    const dir = [mean(ss.map((s) => s.vel[0])) / (sp || 1), mean(ss.map((s) => s.vel[2])) / (sp || 1)];
    const offs = ['L', 'R'].map((side) => ss.map((s) => { const d = sub(s.P[`foot${side}`], s.P[`hip${side}`]); return d[0] * dir[0] + d[2] * dir[1]; }));
    const p2p = offs.map((o) => Math.max(...o) - Math.min(...o));
    let cross = 0; const o0 = offs[0], m0 = mean(o0);
    for (let i = 1; i < o0.length; i++) if ((o0[i - 1] - m0) * (o0[i] - m0) < 0) cross++;
    const T = ss.length / 60;
    out.stride = { speed: r3(sp), footOffsetP2P: r3(mean(p2p)), cyclesPerSec: r3(cross / 2 / T), strideLengthPerCycle: r3(sp / Math.max(0.01, cross / 2 / T)) };
    const armOff = ['L', 'R'].map((side) => ss.map((s) => { const d = sub(s.P[`hand${side}`], s.P.spine2); return d[0] * dir[0] + d[2] * dir[1]; }));
    out.stride.handSwingP2P = r3(mean(armOff.map((o) => Math.max(...o) - Math.min(...o))));
    out.stride.pelvisBobP2P = r3((() => { const y = ss.map((s) => s.P.hips[1] - s.ground); return Math.max(...y) - Math.min(...y); })());
  }
  // bone angular speed and its frame-to-frame spikes (pop): per limb bone
  const names = ['hipL', 'hipR', 'kneeL', 'kneeR', 'armL', 'armR', 'foreL', 'foreR', 'spine', 'head'];
  const angv = {}; let popMax = 0, popAt = 0, popUpper = 0;
  for (const nm of names) {
    const av = [];
    for (let i = 1; i < n; i++) av.push(quatAng(samples[i - 1].R[nm], samples[i].R[nm]) * 60);
    angv[nm] = { max: r3(Math.max(...av)), p95: r3(pct(av, 0.95)) };
    for (let i = 2; i < av.length; i++) { const jerk = Math.abs(av[i] - av[i - 1]) * 60; if (jerk > popMax) { popMax = jerk; popAt = i; } if (['armL', 'armR', 'spine', 'head'].includes(nm) && jerk > popUpper) popUpper = jerk; }
  }
  out.angularSpeed = angv;
  out.popJerkMax = r3(popMax); out.popAtFrame = popAt; out.popJerkUpperBody = r3(popUpper);
  // Group heading vs aim and vs velocity
  out.maxGroupTurnRate = r3(Math.max(...samples.slice(1).map((s, i) => Math.abs(Math.atan2(Math.sin(s.grp.ry - samples[i].grp.ry), Math.cos(s.grp.ry - samples[i].grp.ry))) * 60)));
  // Camera: per-frame displacement, relative to character; pops
  const cd = []; const rel = [];
  for (let i = 1; i < n; i++) { cd.push(Math.hypot(...sub(samples[i].cam, samples[i - 1].cam)) * 60); rel.push(Math.hypot(...sub(samples[i].cam, samples[i].pos))); }
  out.camera = { speedMax: r3(Math.max(...cd)), distFromCharMin: r3(Math.min(...rel)), distFromCharMax: r3(Math.max(...rel)), distJumpMax: r3(Math.max(...rel.slice(1).map((v, i) => Math.abs(v - rel[i])))) };
  return out;
}

// Blend time: input onset -> envelope of leg swing reaches 90% of steady-state (needs a segment boundary).
function blendTime(samples, startFrame, restFootH) {
  // envelope = per-frame max over a 12-frame window of |foot offset along heading| (leg swing reach), L+R
  const off = samples.map((s) => { const d = hyp(...[sub(s.P.footL, s.P.hipL), sub(s.P.footR, s.P.hipR)].map((v) => hyp(v[0], v[2])).slice(0, 2)); return d; });
  const env = off.map((_, i) => Math.max(...off.slice(Math.max(0, i - 11), i + 1)));
  const tail = env.slice(-30), target = mean(tail), base = env[Math.max(0, startFrame - 1)];
  if (target - base < 0.05) return null;
  for (let i = startFrame; i < env.length; i++) if ((env[i] - base) / (target - base) >= 0.9) return r3((i - startFrame) / 60);
  return null;
}

// ------------------------------------------------------------------ run
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
await ctx.addInitScript(INIT);
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
await page.goto(base);
await page.evaluate(() => { localStorage.setItem('starfall.nolock', 'true'); localStorage.setItem('starfall.quality', 'low'); for (const [k, v] of Object.entries({ role: 'soldier', team: 0, size: 3, nolock: true })) localStorage.setItem(`starfall.${k}`, JSON.stringify(v)); });
await page.goto(`${base}/?solo`);
await page.waitForFunction(() => window.starfall?.game, null, { timeout: 60000 });
await page.waitForTimeout(2500);
await page.keyboard.press('Space');
await page.waitForTimeout(500);
// virtual clock on
await page.evaluate(() => { window.__vt = performance.now() + 200; window.__virt = true; });
await page.waitForFunction(() => window.__q.length > 0, null, { timeout: 10000 });
await page.evaluate((v) => { window.__view = v; }, view);
await page.evaluate(SETUP);
await page.waitForFunction(() => window.__g.myBody.model, null, { timeout: 30000 }).catch(() => console.log('model not loaded'));
await page.evaluate(() => { window.__frame(60); });
console.log('state', await page.evaluate(() => ({ alive: window.__g.soldier.alive, mode: window.__g.mode, model: !!window.__g.myBody.model, third: window.__g.soldier.rig.thirdPerson, actual: window.__g.soldier.rig.actual })));

// Pick a start spot: scan around the own stronghold for a clear straight 70 m line (flat, no colliders).
const spot = await page.evaluate(() => {
  const g = window.__g, m = g.net.match, me = m.players.get(g.myId), st = m.teams[me.team].stronghold;
  let best = null;
  for (let r = 60; r <= 200; r += 20) for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2, x0 = st.x + Math.cos(a) * r, z0 = st.z + Math.sin(a) * r;
    for (let h = 0; h < 12; h++) {
      const yaw = (h / 12) * Math.PI * 2; let worst = 0, y0 = g.terrain.heightAt(x0, z0), ok = true;
      for (let d = -40; d <= 110; d += 3) { const x = x0 - Math.sin(yaw) * d, z = z0 - Math.cos(yaw) * d; const hy = g.terrain.heightAt(x, z); worst = Math.max(worst, Math.abs(hy - y0)); if (Math.hypot(x, z) > g.map.radius - 80) ok = false; }
      if (ok && (!best || worst < best.worst)) best = { x: x0, z: z0, yaw, worst };
    }
  }
  return best;
});
console.log('start spot', JSON.stringify(spot));

const results = {};
let restFootH = null;
const sheetPage = await ctx.newPage();
const t0 = Date.now();
for (const sc of SCEN) {
  if (only && !only.includes(sc.name)) continue;
  // each scenario faces +/- along the flat line; strafe/back scenarios start mid-line
  await page.evaluate(([sp, startBack]) => { const back = startBack; window.__place(sp.x - Math.sin(sp.yaw) * back, sp.z - Math.cos(sp.yaw) * back, sp.yaw + Math.PI * 0); window.__frame(45); }, [spot, sc.name === 'backpedal' ? -30 : sc.name === 'strafe' ? -10 : 0]);
  await page.evaluate((w) => { window.__g.controls.walk = !!w; }, !!sc.walk);
  const samples = []; const shots = []; const held = new Set(); let frameNo = 0, segStarts = [];
  for (const seg of sc.seg) {
    segStarts.push(frameNo);
    const want = new Set(seg.keys);
    for (const k of [...held]) if (!want.has(k)) { await page.keyboard.up(k); held.delete(k); }
    for (const k of want) if (!held.has(k)) { await page.keyboard.down(k); held.add(k); }
    if (seg.walk !== undefined) await page.evaluate((w) => { window.__g.controls.walk = w; }, seg.walk);
    for (let f = 0; f < seg.f; f += 5) {
      const got = await page.evaluate(() => window.__frame(5));
      samples.push(...got); frameNo += 5;
      if (wantShots && frameNo >= (sc.shotFrom ?? 30) && frameNo % 5 === 0 && shots.length < 24) {
        const file = path.join(framesDir, `${sc.name}-${String(shots.length).padStart(2, '0')}.png`);
        await page.screenshot({ path: file, clip: view === 'side' ? { x: 330, y: 110, width: 300, height: 340 } : { x: 300, y: 90, width: 360, height: 400 } });
        shots.push(file);
      }
    }
  }
  for (const k of [...held]) await page.keyboard.up(k);
  if (sc.name === 'idle') {
    // rest ankle height above ground, measured from the idle scenario (average of both feet)
    restFootH = mean(samples.slice(30).flatMap((s) => [s.P.footL[1] - s.ground, s.P.footR[1] - s.ground]));
  }
  const rf = restFootH ?? mean(samples.slice(0, 20).flatMap((s) => [s.P.footL[1] - s.ground, s.P.footR[1] - s.ground]));
  const a = analyse(sc, samples, rf);
  a.restAnkleHeight = r3(rf);
  a.segmentStarts = segStarts;
  a.blendTimes = segStarts.slice(1).map((sf) => blendTime(samples, sf, rf));
  a.speedSeries = samples.filter((_, i) => i % 6 === 0).map((s) => r3(hyp(s.vel[0], s.vel[2])));
  results[sc.name] = a;
  writeFileSync(path.join(here, `raw-${label}-${sc.name}.json`), JSON.stringify(samples.map((s) => ({ t: s.t, pos: s.pos, speed: s.speed, anim: s.anim, yaw: s.yaw, onGround: s.onGround, ground: s.ground, ry: s.grp.ry, cam: s.cam, loco: s.loco, P: { footL: s.P.footL, footR: s.P.footR, hipL: s.P.hipL, hipR: s.P.hipR, hips: s.P.hips, handL: s.P.handL, handR: s.P.handR, head: s.P.head } }))));
  console.log(sc.name, JSON.stringify({ dist: a.distance, vmax: a.speedMax, foot: a.foot, stride: a.stride, blend: a.blendTimes, pop: a.popJerkMax }));
  if (shots.length) {
    // contact sheet: 6 columns x 4 rows of the 24 frames
    const urls = shots.map((f) => 'data:image/png;base64,' + readFileB64(f));
    const sheet = await sheetPage.evaluate(async (urls) => {
      const imgs = await Promise.all(urls.map((u) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = u; })));
      const w = 180, h = 200, cols = 6, rows = Math.ceil(imgs.length / cols);
      const c = document.createElement('canvas'); c.width = w * cols; c.height = h * rows; const x = c.getContext('2d');
      imgs.forEach((im, i) => x.drawImage(im, (i % cols) * w, Math.floor(i / cols) * h, w, h));
      return c.toDataURL('image/png');
    }, urls);
    writeFileSync(path.join(here, `sheet-${label}-${sc.name}.png`), Buffer.from(sheet.split(',')[1], 'base64'));
  }
}

// Remote bodies: interpolation smoothness and foot slide of bots (a short run with the match going).
if (!only || only.includes('remote')) {
  await page.evaluate(() => { window.__g.net.match.tick(0.05); });
  const rem = []; const gsamp = [];
  for (let i = 0; i < 40; i++) { const got = await page.evaluate(() => { window.__frame(15); return window.__recRemote(); }); rem.push(got); gsamp.push(i); }
  // per remote id: per-frame displacement jitter (second difference of the render position) and group yaw jumps
  const byId = new Map();
  rem.forEach((fr, i) => { for (const b of fr) { if (!byId.has(b.id)) byId.set(b.id, []); byId.get(b.id)[i] = b; } });
  const rr = [];
  for (const [id, arr] of byId) {
    const pts = arr.filter(Boolean); if (pts.length < 20) continue;
    // sampled every 15 frames (0.25 s): not frame-level. Report heading jumps and speed.
    const sp = pts.slice(1).map((p, i) => hyp(p.p[0] - pts[i].p[0], p.p[2] - pts[i].p[2]) / 0.25);
    rr.push({ id, samples: pts.length, speedMean: r3(mean(sp)), speedMax: r3(Math.max(...sp)) });
  }
  results.remote = rr.slice(0, 6);
}
function readFileB64(f) { return readFileSync(f).toString('base64'); }
writeFileSync(path.join(here, `metrics-${label}.json`), JSON.stringify({ label, restFootH, spot, scenarios: results }, null, 2));
console.log('done in', ((Date.now() - t0) / 1000).toFixed(0), 's');
await browser.close(); server.kill(); process.exit(0);
import { readFileSync } from 'node:fs';
