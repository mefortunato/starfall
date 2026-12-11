// M.3b: transitions. A stop takes steps and leans back instead of braking like a car, a turn on the spot is made with
// pivot steps (the planted foot keeps its place and its heading while the pelvis turns), a hitching frame does not
// disturb the gait clock, and real bot streams (which start, stop and reverse all the time) give regular steps while
// running. Pure client code (locomotion.js, interp.js) at each race's measured leg dimensions.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Locomotion } from '../client/src/locomotion.js';
import { SnapshotBuffer, ServerClock } from '../client/src/interp.js';
import { LOCO } from '../client/src/anim-data.js';

const DIMS = JSON.parse(fs.readFileSync(new URL('./fixtures/gait-dims.json', import.meta.url), 'utf8'));
const BOTS = JSON.parse(fs.readFileSync(new URL('./fixtures/bot-streams.json', import.meta.url), 'utf8'));
const RACE_IDS = Object.keys(DIMS);
const DT = 1 / 120;
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const std = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((x) => (x - m) ** 2))); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function rng(s) { let a = s >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Lift-off times of both legs and the stride numbers of a Locomotion run. */
function watch(loco) {
  const prev = [true, true], lifts = [[], []], lands = [[], []];
  return { lifts, lands, step(t) { for (let i = 0; i < 2; i++) { const p = loco.legs[i].planted; if (prev[i] && !p) lifts[i].push(t); if (!prev[i] && p) lands[i].push(t); prev[i] = p; } } };
}
/** Step-timing spread: the coefficient of variation of the interval between successive touch-downs while running (pauses excluded). */
function runCV(w, from = 0) {
  const td = [...w.lands[0].map((t) => [t, 0]), ...w.lands[1].map((t) => [t, 1])].filter(([t]) => t >= from).sort((a, b) => a[0] - b[0]);
  const iv = [];
  for (let i = 1; i < td.length; i++) if (td[i][1] !== td[i - 1][1] && td[i][0] - td[i - 1][0] <= 0.8) iv.push(td[i][0] - td[i - 1][0]);
  return { cv: std(iv) / mean(iv), n: iv.length };
}

function stopRun(race, speed) {
  const loco = new Locomotion(DIMS[race], race), w = watch(loco);
  let v = speed, z = 0, minLean = 9, steady = 0, vis = [];
  for (let f = 0; f < 120 * 5; f++) {
    const t = f * DT;
    v += ((t < 3 ? speed : 0) - v) * (1 - Math.exp(-DT * 12));          // the ground ease of moveBody: 8.5 -> 0 m/s in 0.23 s
    z += v * DT;
    const p = loco.update(DT, { x: 0, y: 0, z, aim: 0, airborne: false });
    w.step(t);
    if (t < 3) steady = Math.max(steady, p.lean);
    if (t >= 3 && t < 4) { minLean = Math.min(minLean, p.lean); vis.push(loco.speed); }
  }
  const steps = w.lifts.flat().filter((t) => t > 3 && t < 3.9).length;
  return { steps, minLean, steady, vis, loco };
}

test('a stop from a jog or a sprint takes at least 2 steps and leans back (not the 0-2 steps and 3 deg of a brake)', () => {
  for (const race of RACE_IDS) {
    for (const speed of [8.5, 13]) {
      const r = stopRun(race, speed);
      assert.ok(r.steps >= 2, `${race} ${speed} m/s: ${r.steps} steps after releasing the key`);
      assert.ok(r.minLean < -0.06, `${race} ${speed} m/s: leans back only ${(r.minLean * 57.3).toFixed(1)} deg`);
      // the gait is drawn for a velocity that comes down at the visual rate, not in 0.23 s
      let worst = 0;
      for (let i = 1; i < r.vis.length; i++) worst = Math.max(worst, (r.vis[i - 1] - r.vis[i]) / DT);
      assert.ok(worst <= LOCO.visDecel * 1.05, `${race}: visual deceleration ${worst.toFixed(1)} m/s^2`);
    }
  }
});

for (const [name, turn, minSteps] of [['90 degrees', Math.PI / 2, 2], ['180 degrees', Math.PI * 0.97, 3]]) {
  test(`turning ${name} on the spot is done in pivot steps, with the planted foot keeping its place and heading`, () => {
    for (const race of RACE_IDS) {
      const loco = new Locomotion(DIMS[race], race), w = watch(loco);
      const prev = [true, true], anchor = [null, null], yaw = [null, null];
      let slide = 0, yawMove = 0, aim = 0;
      for (let f = 0; f < 120 * 3; f++) {
        const t = f * DT;
        if (t > 0.5) aim = turn;
        const p = loco.update(DT, { x: 0, y: 0, z: 0, aim, airborne: false });
        w.step(t);
        for (let i = 0; i < 2; i++) {
          const g = loco.legs[i], fw = loco.legWorld + loco.osc.yaw + p.legs[i].yaw;    // the foot's world yaw
          if (prev[i] && g.planted && anchor[i]) { slide += Math.hypot(g.ax - anchor[i][0], g.az - anchor[i][1]); yawMove = Math.max(yawMove, Math.abs(wrap(fw - yaw[i]))); }
          anchor[i] = [g.ax, g.az]; yaw[i] = fw; prev[i] = g.planted;
        }
      }
      const steps = w.lifts.flat().length;
      assert.ok(steps >= minSteps, `${race} ${name}: ${steps} pivot steps`);
      assert.ok(slide < 0.1, `${race} ${name}: planted feet slid ${slide.toFixed(3)} m`);
      assert.ok(yawMove < 0.02, `${race} ${name}: a planted foot turned ${yawMove.toFixed(3)} rad in one frame`);
      assert.equal(loco.debug.pulled, 0, `${race} ${name}: a planted foot was pulled past the leg's reach`);
      assert.ok(Math.abs(wrap(loco.legWorld - aim)) <= LOCO.pivotDone + 1e-6, `${race} ${name}: the pelvis ended ${wrap(loco.legWorld - aim).toFixed(2)} rad off the aim`);
      for (let i = 0; i < 2; i++) assert.ok(Math.abs(wrap(loco.legs[i].fw - loco.legWorld)) <= LOCO.pivotAlign + 1e-6, `${race} ${name}: foot ${i} left crooked`);
      assert.ok(loco.legs[0].planted && loco.legs[1].planted && !loco.pv, 'ends standing on both feet');
    }
  });
}

test('a small aim change stands still (the chest twists), and a turn while running does not trigger pivot steps', () => {
  const race = 'terran', loco = new Locomotion(DIMS[race], race), w = watch(loco);
  for (let f = 0; f < 120 * 2; f++) { const t = f * DT; loco.update(DT, { x: 0, y: 0, z: 0, aim: t > 0.5 ? 0.4 : 0, airborne: false }); w.step(t); }
  assert.equal(w.lifts.flat().length, 0, 'a 23 degree aim change takes no step');
  const run = new Locomotion(DIMS[race], race);
  let x = 0, z = 0;
  for (let f = 0; f < 120 * 3; f++) {
    const t = f * DT, aim = t > 1.5 ? Math.min(1.5, (t - 1.5) * 3) : 0;
    x += Math.sin(aim) * 8.5 * DT; z += Math.cos(aim) * 8.5 * DT;
    run.update(DT, { x, y: 0, z, aim, airborne: false });
    assert.ok(!run.pv, 'no pivot step while moving');
  }
});

test('a hitching frame (1 in 30 lasting 50-100 ms) does not disturb the gait clock', () => {
  for (const race of RACE_IDS) {
    for (const speed of [8.5, 13]) {
      const loco = new Locomotion(DIMS[race], race), w = watch(loco), rand = rng(11);
      let z = 0, t = 0;
      while (t < 10) {
        const dt = rand() < 1 / 30 ? 0.05 + rand() * 0.05 : 1 / 60 + (rand() - 0.5) * 0.004;
        t += dt; z += speed * dt;
        loco.update(dt, { x: 0, y: 0, z, aim: 0, airborne: false });
        w.step(t);
      }
      const a = w.lifts[0].filter((x) => x > 3), b = w.lifts[1].filter((x) => x > 3);
      const ph = b.map((tb) => { const ta = a.filter((x) => x <= tb).pop(); const nx = a.find((x) => x > tb); return ta === undefined || nx === undefined ? null : ((tb - ta) / (nx - ta)) * 360; }).filter((x) => x != null);
      assert.ok(Math.abs(mean(ph) - 180) < 15 && std(ph) < 30, `${race} ${speed} m/s: right leg lifts ${mean(ph).toFixed(0)} +- ${std(ph).toFixed(0)} deg after the left`);
      const cv = runCV(w, 3);
      assert.ok(cv.cv < 0.2, `${race} ${speed} m/s: step interval CV ${cv.cv.toFixed(2)}`);
      assert.equal(loco.debug.pulled, 0);
    }
  }
});

test('real bot streams (starts, stops, reversals) through the snapshot buffer give regular steps while running (CV < 0.4)', () => {
  assert.ok(BOTS.streams.length >= 3);
  for (const st of BOTS.streams) {
    for (const arrival of ['ideal', 'solo']) {
      const rand = rng(21), buf = new SnapshotBuffer(), clock = new ServerClock(), loco = new Locomotion(DIMS[st.race], st.race), w = watch(loco);
      const S = st.s.map(([t, x, y, z, r, a]) => ({ t, x, y, z, r, a }));
      // arrival: ideal = 40 ms after the tick; solo = ticks are caught up two at a time behind long frames, so now and then pairs arrive together
      const arr = S.map((s) => s.t + 40 + (arrival === 'solo' ? (rand() < 0.1 ? 40 * rand() : 0) : 0));
      for (let i = 1; i < arr.length; i++) arr[i] = Math.max(arr[i], arr[i - 1] + 1);
      let k = 0;
      const end = S[S.length - 1].t;
      for (let now = S[0].t; now < end; now += 1000 / 60) {
        while (k < S.length && arr[k] <= now) { buf.push(clock.stamp(S[k].t, arr[k]), S[k], arr[k]); k++; }
        const q = buf.sample(now);
        if (!q) continue;
        loco.update(1 / 60, { x: q.x, y: q.y, z: q.z, aim: q.r, airborne: q.a === 3 });
        w.step(now / 1000);
      }
      const cv = runCV(w, S[0].t / 1000 + 2);
      assert.ok(cv.n > 30, `${st.race}: only ${cv.n} running steps`);
      assert.ok(cv.cv < 0.4, `${st.race} (${arrival}): running step interval CV ${cv.cv.toFixed(2)} over ${cv.n} steps`);
    }
  }
});
