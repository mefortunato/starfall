import test from 'node:test';
import assert from 'node:assert/strict';
import { PREVIEW, modeSpeed, newPreview, cycleMode, setMode, stepPreview } from '../client/src/racepicker-data.js';
import { JOG_SPEED, SPRINT_SPEED } from '../shared/constants.js';
import { RACES, RACE_IDS } from '../shared/races.js';

test('mode speeds are the real game speeds per race', () => {
  for (const id of RACE_IDS) {
    const k = RACES[id].speed;
    assert.equal(modeSpeed('idle', k), 0);
    assert.equal(modeSpeed('jog', k), JOG_SPEED * k);
    assert.equal(modeSpeed('sprint', k), SPRINT_SPEED * k);
  }
});

test('speed eases toward the target without overshoot and settles', () => {
  const st = setMode(newPreview(), 'sprint');
  let prev = 0;
  for (let i = 0; i < 6; i++) { stepPreview(st, 1 / 60, 1); assert.ok(st.speed > prev && st.speed < SPRINT_SPEED); prev = st.speed; }
  for (let i = 0; i < 120; i++) stepPreview(st, 1 / 60, 1);
  assert.equal(st.speed, SPRINT_SPEED);
  setMode(st, 'idle');
  for (let i = 0; i < 180; i++) stepPreview(st, 1 / 60, 1);
  assert.equal(st.speed, 0);
});

test('automatic loop visits idle, jog, sprint and shows motion over 80% of the time', () => {
  const st = newPreview();
  const seen = new Set();
  let moving = 0, n = 0;
  for (let i = 0; i < 60 * 40; i++) {
    stepPreview(st, 1 / 60, 1);
    seen.add(st.mode);
    n++; if (st.speed > PREVIEW.moving) moving++;
  }
  assert.deepEqual([...seen].sort(), ['idle', 'jog', 'sprint']);
  assert.ok(moving / n > 0.8, `moving fraction ${moving / n}`);
  assert.equal(cycleMode(0), 'idle');
});

test('manual mode stops the loop; auto resumes it', () => {
  const st = setMode(newPreview(), 'jog');
  for (let i = 0; i < 60 * 20; i++) stepPreview(st, 1 / 60, 1);
  assert.equal(st.mode, 'jog');
  setMode(st, 'auto');
  assert.equal(st.auto, true);
});

test('turntable spins only while idle; running settles on the side view', () => {
  const st = newPreview();
  stepPreview(st, 1, 1);
  assert.ok(Math.abs(st.azimuth - PREVIEW.turnRate) < 1e-9);
  setMode(st, 'jog');
  for (let i = 0; i < 300; i++) stepPreview(st, 1 / 60, 1);
  assert.ok(Math.abs(st.azimuth - PREVIEW.sideAngle) < 0.01);
});

test('slow motion scales preview time and the ground scroll', () => {
  const a = setMode(newPreview(), 'jog'), b = setMode(newPreview(), 'jog');
  b.slow = true;
  assert.equal(stepPreview(b, 0.1, 1), 0.1 * PREVIEW.slowFactor);
  assert.equal(stepPreview(a, 0.1, 1), 0.1);
  for (let i = 0; i < 100; i++) { stepPreview(a, 1 / 60, 1); stepPreview(b, 1 / 60, 1); }
  assert.ok(b.t < a.t * 0.5);
});
