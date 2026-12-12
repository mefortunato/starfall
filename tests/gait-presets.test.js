// M.3e: gait looks. 'sprinter' (A) is today's physics-true gait and stays the default; 'runner' (B) keeps the feet on the
// ground longer at the price of a bounded foot slide. Pure tests on the data and on the real locomotion (tools/gait-metrics.mjs).

import test from 'node:test';
import assert from 'node:assert/strict';
import { GAIT, RACE_GAIT, GAIT_LOOKS, DEFAULT_GAIT, GAIT_RUNNER, RACE_GAIT_RUNNER, gaitTable, gaitTune } from '../client/src/anim-data.js';
import { loadGait, saveGait, normalizeGait, GAIT_KEY } from '../client/src/gait-look.js';
import { gaitMetrics } from '../tools/gait-metrics.mjs';
import { Locomotion } from '../client/src/locomotion.js';
import { JOG_SPEED, SPRINT_SPEED } from '../shared/constants.js';
import { RACES, RACE_IDS } from '../shared/races.js';
import { stopGoSpeed, newPreview, setMode, stepPreview, PREVIEW } from '../client/src/racepicker-data.js';

const memory = (init = {}) => { const m = { ...init }; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = String(v); }, m }; };

test('the default look is the sprinter and an unknown look falls back to it', () => {
  assert.equal(DEFAULT_GAIT, 'sprinter');
  assert.deepEqual(GAIT_LOOKS, ['sprinter', 'runner']);
  assert.equal(gaitTable('sprinter'), GAIT);
  assert.equal(gaitTable('nonsense'), GAIT);
  assert.equal(gaitTune('sprinter', 'kestrel'), RACE_GAIT.kestrel);
  assert.equal(gaitTune('nonsense', 'kestrel'), RACE_GAIT.kestrel);
  assert.equal(gaitTune('runner', 'kestrel'), RACE_GAIT_RUNNER.kestrel);
  assert.equal(gaitTune('runner', 'unknown'), RACE_GAIT_RUNNER.terran);
});

test('the base table has no slide, the runner overrides stay on the same speed grid', () => {
  assert.ok(GAIT.slip.every((x) => x === 0));
  const T = gaitTable('runner');
  for (const [col, ys] of Object.entries(GAIT_RUNNER)) assert.equal(ys.length, GAIT.speed.length, col);
  assert.equal(T.speed, GAIT.speed);
  assert.equal(T.yaw, GAIT.yaw);                       // columns not listed come from the base table
  assert.equal(T.duty, GAIT_RUNNER.duty);
  // below a jog the two looks are the same gait
  for (const col of Object.keys(GAIT_RUNNER)) for (let i = 0; i < 4; i++) assert.equal(T[col][i], GAIT[col][i], `${col}[${i}]`);
  for (const id of RACE_IDS) assert.ok(RACE_GAIT_RUNNER[id], id);
});

test('the setting is stored as starfall.gait, defaults to the sprinter and ignores junk', () => {
  assert.equal(GAIT_KEY, 'starfall.gait');
  assert.equal(loadGait(memory()), 'sprinter');
  assert.equal(loadGait(memory({ 'starfall.gait': 'runner' })), 'runner');
  assert.equal(loadGait(memory({ 'starfall.gait': 'x' })), 'sprinter');
  assert.equal(loadGait(null), 'sprinter');
  const s = memory();
  saveGait('runner', s);
  assert.equal(s.m['starfall.gait'], 'runner');
  saveGait('bogus', s);
  assert.equal(s.m['starfall.gait'], 'sprinter');
  assert.equal(normalizeGait(undefined), 'sprinter');
});

test('a Locomotion built without a look is the sprinter', () => {
  assert.equal(new Locomotion({ thigh: 0.46, shin: 0.46, hipH: 0.99, ankleH: 0.08 }).look, 'sprinter');
  assert.equal(new Locomotion({ thigh: 0.46, shin: 0.46, hipH: 0.99, ankleH: 0.08 }, 'lumen', 'runner').G, gaitTable('runner'));
});

// Bands from artifacts/stepM2/v3/gaits.txt (tools/gait-metrics.mjs): the sprinter reproduces the diagnosis (flight 40-65 %,
// both soles up in 48-61 %), the runner cuts both and pays with a bounded slide.
for (const race of RACE_IDS) {
  for (const [mode, sp] of [['jog', JOG_SPEED], ['sprint', SPRINT_SPEED]]) {
    test(`${race} ${mode}: sprinter is locked and bounding, runner has less air time within the slide budget`, () => {
      const v = sp * RACES[race].speed;
      const a = gaitMetrics(race, 'sprinter', v), b = gaitMetrics(race, 'runner', v);
      assert.equal(a.slidePct, 0, 'sprinter never slides');
      assert.ok(a.flightPct >= 38 && a.doubleFlightPct >= 45, `sprinter bounds: ${JSON.stringify(a)}`);
      assert.ok(b.slidePct >= 3 && b.slidePct <= 12, `runner slide ${b.slidePct}`);
      assert.ok(b.flightPct <= a.flightPct - 8, `flight ${b.flightPct} vs ${a.flightPct}`);
      assert.ok(b.doubleFlightPct <= a.doubleFlightPct - 5, `double flight ${b.doubleFlightPct} vs ${a.doubleFlightPct}`);
      assert.ok(b.contactPct >= a.contactPct + 5, `contact ${b.contactPct} vs ${a.contactPct}`);
      assert.ok(b.doubleFlightPct <= 50, `runner double flight ${b.doubleFlightPct}`);
      assert.ok(b.stepsPerMin > a.stepsPerMin - 1 && b.stepsPerMin <= 440, `cadence ${a.stepsPerMin} -> ${b.stepsPerMin}`);
      assert.ok(b.stepRhythm >= 0.93, `rhythm ${b.stepRhythm}`);
    });
  }
}

test('the races differ in the runner look: Graven plants longest, Lumen floats longest', () => {
  const m = (race) => gaitMetrics(race, 'runner', JOG_SPEED * RACES[race].speed);
  const r = Object.fromEntries(RACE_IDS.map((id) => [id, m(id)]));
  assert.ok(r.graven.flightPct < r.terran.flightPct, 'graven is more planted than terran');
  assert.ok(r.lumen.flightPct > r.terran.flightPct, 'lumen floats longer than terran');
  assert.ok(r.graven.stepsPerMin < r.terran.stepsPerMin, 'graven steps slower');
});

test('stop-and-go preview mode alternates a jog and a stand', () => {
  assert.equal(stopGoSpeed(0.5, 1), JOG_SPEED);
  assert.equal(stopGoSpeed(PREVIEW.stopGo.run + 0.1, 1), 0);
  assert.equal(stopGoSpeed(PREVIEW.stopGo.run + PREVIEW.stopGo.stand + 0.1, 1.1), JOG_SPEED * 1.1);
  const st = setMode(newPreview(), 'stopgo');
  const seen = new Set();
  for (let i = 0; i < 60 * 10; i++) { stepPreview(st, 1 / 60, 1); seen.add(st.speed > 1 ? 'run' : st.speed < 0.2 ? 'stand' : 'mid'); }
  assert.ok(seen.has('run') && seen.has('stand'));
});

test('a fixed preview never orbits', () => {
  const st = newPreview();
  st.fixed = true;
  for (let i = 0; i < 600; i++) stepPreview(st, 1 / 60, 1);
  assert.ok(Math.abs(st.azimuth - PREVIEW.sideAngle) < 0.01, `azimuth ${st.azimuth}`);
});
