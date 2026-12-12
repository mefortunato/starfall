// M.3e: the gait metrics of the diagnosis (foot slide, double-flight fraction, step timing) for both gait looks and all four
// races, computed frame by frame from the real client locomotion (pure Node, no browser), at the real jog and sprint speeds.
// Usage: node tools/gait-metrics.mjs [--out artifacts/stepM2/v3/gaits.txt] [--quiet]
// Also imported by tests/gait-presets.test.js (gaitMetrics).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Locomotion } from '../client/src/locomotion.js';
import { GAIT_LOOKS, GAIT_LABELS } from '../client/src/anim-data.js';
import { JOG_SPEED, SPRINT_SPEED } from '../shared/constants.js';
import { RACES, RACE_IDS } from '../shared/races.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const DIMS = JSON.parse(fs.readFileSync(path.join(here, '..', 'tests', 'fixtures', 'gait-dims.json'), 'utf8'));
const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
const DT = 1 / 120;

/**
 * Runs `race` at a steady `speed` (the shared ground ease from standing) and measures the steady window.
 * Sole heights are the swing foot's lift plus the heel rise (a planted flat foot is 0). Slide is how far planted feet moved
 * over the distance travelled. Returns fractions of frames, steps per minute and metres.
 */
export function gaitMetrics(race, look, speed, { seconds = 8, settle = 3 } = {}) {
  const d = DIMS[race];
  const loco = new Locomotion(d, race, look);
  let v = 0, z = 0;
  const rows = [], lands = [];
  const prev = [true, true], anchor = [null, null];
  let slide = 0, dist = 0;
  for (let f = 0, n = Math.round(seconds / DT); f < n; f++) {
    const t = f * DT;
    v += (speed - v) * (1 - Math.exp(-DT * 12));
    z += v * DT;
    loco.update(DT, { x: 0, y: 0, z, aim: 0, airborne: false });
    const win = t >= settle;
    if (win) dist += v * DT;
    const sole = loco.legs.map((g) => (g.planted ? 0 : g.lift) + (g.heel || 0));
    for (let i = 0; i < 2; i++) {
      const g = loco.legs[i];
      if (win && prev[i] && g.planted && anchor[i]) slide += Math.hypot(g.az - anchor[i][1], g.ax - anchor[i][0]);
      if (win && !prev[i] && g.planted) lands.push({ t, i, z: g.az });
      anchor[i] = g.planted ? [g.ax, g.az] : null;
      prev[i] = g.planted;
    }
    if (win) rows.push({ pl: loco.legs.map((g) => g.planted), sole, pelvis: loco.pose.pelvisY, pulled: loco.debug.pulled });
  }
  const n = rows.length;
  const frac = (fn) => rows.filter(fn).length / n;
  const steps = [];
  for (let i = 1; i < lands.length; i++) if (lands[i].i !== lands[i - 1].i) steps.push({ dt: lands[i].t - lands[i - 1].t, len: lands[i].z - lands[i - 1].z });
  const stepDt = mean(steps.map((s) => s.dt));
  const iv = [0, 1].map((k) => mean(steps.filter((_, j) => (j % 2) === k).map((s) => s.dt)));
  const planted = rows.flatMap((r) => r.pl.map((p, i) => (p ? 1 : 0))).reduce((s, x) => s + x, 0) / (2 * n);
  const ys = rows.map((r) => r.pelvis);
  return {
    race, look, speed: +speed.toFixed(2),
    slidePct: +(100 * slide / Math.max(dist, 0.01)).toFixed(1),            // planted feet moving, % of the distance travelled
    flightPct: +(100 * frac((r) => !r.pl[0] && !r.pl[1])).toFixed(0),       // neither foot planted
    doubleFlightPct: +(100 * frac((r) => r.sole[0] > 0.03 && r.sole[1] > 0.03)).toFixed(0), // both soles more than 3 cm up
    contactPct: +(100 * planted).toFixed(0),                                // share of foot-time on the ground
    stepsPerMin: Math.round(60 / stepDt),
    stepLenM: +mean(steps.map((s) => s.len)).toFixed(2),
    stepRhythm: +(Math.min(...iv) / Math.max(...iv)).toFixed(2),
    pelvisBobCm: +((Math.max(...ys) - Math.min(...ys)) * 100).toFixed(1),
  };
}

export function allMetrics() {
  const out = [];
  for (const race of RACE_IDS) for (const look of GAIT_LOOKS) for (const [mode, sp] of [['jog', JOG_SPEED], ['sprint', SPRINT_SPEED]]) {
    out.push({ mode, ...gaitMetrics(race, look, sp * RACES[race].speed) });
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const o = args.indexOf('--out');
  const rows = allMetrics();
  const cols = ['race', 'mode', 'look', 'speed', 'slidePct', 'flightPct', 'doubleFlightPct', 'contactPct', 'stepsPerMin', 'stepLenM', 'stepRhythm', 'pelvisBobCm'];
  const text = [cols.join('\t'), ...rows.map((r) => cols.map((c) => (c === 'look' ? GAIT_LABELS[r.look] : r[c])).join('\t'))].join('\n') + '\n';
  if (o >= 0) fs.writeFileSync(path.resolve(here, '..', args[o + 1]), text);
  if (!args.includes('--quiet')) process.stdout.write(text);
}
