// M.2 diagnosis: drive the real client locomotion (client/src/locomotion.js, pure math) at constant speeds and
// measure the gait numerically, without a browser. Prints per race and speed: cycle time, the right leg's lift-off
// phase relative to the left (180 deg = alternating, 0 = both legs together), flight / double-support / single-support
// fractions, stride length, peak hip and knee angles, and the hip-angle cross-correlation phase.
//
//   node artifacts/stepM2/gait-sim.mjs [--json out.json] [--trace terran:8.5]
//
// Leg dimensions are the ones the GLB models report (dimsFromRest), captured by capture.mjs into dims.json; when that
// file is missing a Terran-like default is used for every race.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Locomotion } from '../../client/src/locomotion.js';
import { JOG_SPEED, SPRINT_SPEED } from '../../shared/constants.js';
import { RACES } from '../../shared/races.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const DEFAULT_DIMS = { thigh: 0.45, shin: 0.44, hipH: 0.97, ankleH: 0.086, hipHalf: 0.095, thighRest: 0, kneeRest: 0.04 };
let DIMS = {};
try { DIMS = JSON.parse(fs.readFileSync(path.join(here, 'dims.json'), 'utf8')); } catch { /* defaults */ }

/** Run one race at a constant ground speed; returns the measured gait. */
export function measure(race, speed, { seconds = 10, dt = 1 / 60, dims = DIMS[race] || DEFAULT_DIMS, from = speed } = {}) {
  const L = new Locomotion(dims, race);
  const lift = [[], []], land = [[], []], prev = [true, true], rows = [];
  let z = 0, v = from;
  const n = Math.round(seconds / dt);
  for (let f = 0; f < n; f++) {
    const t = f * dt;
    v += (speed - v) * (1 - Math.exp(-dt * 12));      // the ground ease of shared/game/physics.js moveBody
    z += v * dt;
    const p = L.update(dt, { x: 0, y: 0, z, aim: 0, airborne: false });
    for (let i = 0; i < 2; i++) {
      const pl = L.legs[i].planted;
      if (prev[i] && !pl) lift[i].push(t);
      if (!prev[i] && pl) land[i].push({ t, z: z + L.legs[i].oz });
      prev[i] = pl;
    }
    if (t > seconds / 2) rows.push({ t, hip: [p.legs[0].hip, p.legs[1].hip], knee: [p.legs[0].knee, p.legs[1].knee], pl: [L.legs[0].planted, L.legs[1].planted], arm: [p.arms[0].shoulder, p.arms[1].shoulder], y: p.pelvisY });
  }
  const a = lift[0].filter((t) => t > seconds / 2), b = lift[1].filter((t) => t > seconds / 2);
  const cycle = a.length > 1 ? (a[a.length - 1] - a[0]) / (a.length - 1) : NaN;
  const phases = b.map((tb) => { const ta = a.filter((t) => t <= tb).pop(); return ta === undefined ? null : ((tb - ta) / cycle) * 360; })
    .filter((v) => v != null);
  const liftPhase = phases.length ? phases.reduce((s, v) => s + v, 0) / phases.length : NaN;
  const frac = (fn) => rows.filter(fn).length / rows.length;
  // phase of the right hip-angle curve relative to the left one (cross-correlation over one cycle)
  const hipPhase = xcorrPhase(rows.map((r) => r.hip[0]), rows.map((r) => r.hip[1]), cycle / dt);
  const armPhase = xcorrPhase(rows.map((r) => r.arm[0]), rows.map((r) => r.arm[1]), cycle / dt);
  const range = (k, i) => { const v = rows.map((r) => r[k][i]); return [Math.min(...v), Math.max(...v)]; };
  const ys = rows.map((r) => r.y);
  // step rhythm: touchdown-to-touchdown intervals L->R and R->L (a run is even, ratio 1; a gallop is uneven)
  const tds = [...land[0].map((e) => ({ t: e.t, s: 0 })), ...land[1].map((e) => ({ t: e.t, s: 1 }))].filter((e) => e.t > seconds / 2).sort((p, q) => p.t - q.t);
  const iv = [[], []];
  for (let i = 1; i < tds.length; i++) if (tds[i].s !== tds[i - 1].s) iv[tds[i - 1].s].push(tds[i].t - tds[i - 1].t);
  const mLR = iv[0].length ? iv[0].reduce((s, x) => s + x, 0) / iv[0].length : NaN, mRL = iv[1].length ? iv[1].reduce((s, x) => s + x, 0) / iv[1].length : NaN;
  const rhythm = Math.min(mLR, mRL) / Math.max(mLR, mRL);
  return {
    race, speed: +speed.toFixed(2), cycle: +cycle.toFixed(3), cadenceSpm: +(120 / cycle).toFixed(0),
    strideM: +(speed * cycle).toFixed(2), liftPhaseDeg: +liftPhase.toFixed(0), hipPhaseDeg: +hipPhase.toFixed(0),
    armPhaseDeg: +armPhase.toFixed(0), stepRhythm: Number.isFinite(rhythm) ? +rhythm.toFixed(2) : 0, flight: +frac((r) => !r.pl[0] && !r.pl[1]).toFixed(2),
    doubleSupport: +frac((r) => r.pl[0] && r.pl[1]).toFixed(2), single: +frac((r) => r.pl[0] !== r.pl[1]).toFixed(2),
    dutyL: +frac((r) => r.pl[0]).toFixed(2), dutyR: +frac((r) => r.pl[1]).toFixed(2),
    hipRangeL: range('hip', 0).map((v) => +v.toFixed(2)), kneeMaxL: +range('knee', 0)[1].toFixed(2),
    armRangeL: range('arm', 0).map((v) => +v.toFixed(2)), pelvisBobM: +(Math.max(...ys) - Math.min(...ys)).toFixed(3),
    rows,
  };
}

/** Lag (deg of one cycle, 0..360) that best aligns series b onto series a. */
function xcorrPhase(a, b, period) {
  if (!Number.isFinite(period) || period < 2) return NaN;
  const m = a.length, mean = (s) => s.reduce((x, y) => x + y, 0) / s.length;
  const ma = mean(a), mb = mean(b);
  let best = -Infinity, lag = 0;
  for (let k = 0; k < Math.round(period); k++) {
    let s = 0;
    for (let i = 0; i + k < m; i++) s += (a[i] - ma) * (b[i + k] - mb);
    if (s > best) { best = s; lag = k; }
  }
  return (360 - (lag / period) * 360) % 360;
}

function strip(r) { const { rows, ...rest } = r; return rest; }

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const out = [];
  console.log('race     speed  cycle  spm  stride  liftPh hipPh armPh rhythm  flight dbl  single dutyL dutyR  hipL[min,max]  kneeMax bob');
  for (const race of Object.keys(RACES)) {
    const k = RACES[race].speed;
    for (const [label, v] of [['picker', 6], ['walk', 3], ['jog', JOG_SPEED * k], ['sprint', SPRINT_SPEED * k]]) {
      const r = measure(race, v);
      out.push({ label, ...strip(r) });
      console.log(`${race.padEnd(8)} ${label.padEnd(6)}${String(r.speed).padStart(6)} ${r.cycle.toFixed(2)} ${String(r.cadenceSpm).padStart(4)} ${r.strideM.toFixed(2).padStart(6)}  ${String(r.liftPhaseDeg).padStart(5)} ${String(r.hipPhaseDeg).padStart(5)} ${String(r.armPhaseDeg).padStart(5)}  ${r.stepRhythm.toFixed(2)}   ${r.flight.toFixed(2)}  ${r.doubleSupport.toFixed(2)}  ${r.single.toFixed(2)}  ${r.dutyL.toFixed(2)}  ${r.dutyR.toFixed(2)}  [${r.hipRangeL.join(',')}]  ${r.kneeMaxL}  ${r.pelvisBobM}`);
    }
  }
  const sw = opt('--sweep');
  if (sw) {
    console.log(`\nsweep ${sw}: speed -> lift-off phase (deg), flight fraction`);
    const line = [];
    for (let v = 1; v <= 16.01; v += 0.5) {
      const r = measure(sw, v);
      line.push(`${v.toFixed(1)}:${r.liftPhaseDeg}/${r.flight.toFixed(2)}`);
    }
    console.log(line.join('  '));
  }
  if (args.includes('--starts')) {
    // the game never runs at a constant speed from frame 0: start from standing, and change gear jog <-> sprint
    console.log('\nstarts and gear changes (lift-off phase deg / flight) per race:');
    for (const race of Object.keys(RACES)) {
      const k = RACES[race].speed, j = JOG_SPEED * k, s = SPRINT_SPEED * k;
      const cases = [['0->jog', 0, j], ['0->sprint', 0, s], ['jog->sprint', j, s], ['sprint->jog', s, j]];
      console.log(`${race.padEnd(8)} ` + cases.map(([l, a, b]) => { const r = measure(race, b, { from: a }); return `${l} ${r.liftPhaseDeg}/${r.flight.toFixed(2)}`; }).join('   '));
    }
  }
  const tr = opt('--trace');
  if (tr) {
    const [race, sp] = tr.split(':');
    const r = measure(race, +sp);
    console.log(`\ntrace ${race} @ ${sp} m/s (60 Hz, last ${r.rows.length} frames): L/R planted (1) or swinging (.)`);
    console.log('L ' + r.rows.slice(0, 90).map((x) => (x.pl[0] ? '1' : '.')).join(''));
    console.log('R ' + r.rows.slice(0, 90).map((x) => (x.pl[1] ? '1' : '.')).join(''));
  }
  const j = opt('--json');
  if (j) fs.writeFileSync(j, JSON.stringify(out, null, 2));
}
