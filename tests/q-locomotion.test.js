// Track Q.1b: the hip-to-torso twist of the Quaternius character must never spin, whatever the input does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeLocoState, locoStep, torsoTwist } from '../client/src/q-locomotion.js';
import { Q_MOTION as P } from '../client/src/q-character-data.js';

const DT = 1 / 60;
const run = (st, seq) => { const out = [st]; for (const [f, l, dt = DT] of seq) { st = locoStep(st, f, l, dt, P); out.push(st); } return out; };
const dirTo = (deg, sp) => [Math.cos(deg * Math.PI / 180) * sp, Math.sin(deg * Math.PI / 180) * sp];
const settle = (st, f, l, n = 90) => run(st, Array.from({ length: n }, () => [f, l])).at(-1);

test('standing still keeps the legs under the aim', () => {
  const st = settle(makeLocoState(), 0, 0);
  assert.equal(st.offset, 0); assert.equal(st.mode, 1);
});

test('jogging forward does not twist; strafing twists the legs by at most the clamp', () => {
  assert.ok(Math.abs(settle(makeLocoState(), 8.5, 0).offset) < 1e-6);
  for (const side of [1, -1]) {
    const st = settle(makeLocoState(), ...dirTo(90 * side, 8.5), 240);
    assert.ok(Math.abs(Math.abs(st.offset) - P.maxTwist) < 0.02, `strafe offset ${st.offset}`);
    assert.equal(Math.sign(st.offset), side);
    assert.equal(st.mode, 1, 'pure strafe plays the jog forward');
  }
});

test('backpedalling plays the jog in reverse with the legs straight', () => {
  const st = settle(makeLocoState(), -8.5, 0, 240);
  assert.equal(st.mode, -1);
  assert.ok(Math.abs(st.offset) < 0.02);
  assert.ok(st.dir < -0.99, `clip direction ${st.dir}`);
});

test('the twist never exceeds the clamp, at any input direction and speed', () => {
  for (let deg = -180; deg <= 180; deg += 5) for (const sp of [0.3, 1, 3, 8.5, 13]) {
    const st = settle(makeLocoState(), ...dirTo(deg, sp), 200);
    assert.ok(Math.abs(st.offset) <= P.maxTwist + 1e-9, `deg ${deg} speed ${sp}: ${st.offset}`);
    assert.ok(Number.isFinite(st.offset) && Number.isFinite(st.dir));
  }
});

test('a full circle of travel directions never swings faster than the turn-rate cap and never spins', () => {
  // the player runs a circle (direction sweeps 360 deg in 2 s, relative to the aim) then back the other way
  let st = makeLocoState(), prev = st.offset, worst = 0, maxAbs = 0, flips = 0, lastMode = 1;
  const seq = [];
  for (let i = 0; i < 240; i++) seq.push(dirTo((i / 120) * 360, 8.5));
  for (let i = 0; i < 240; i++) seq.push(dirTo(360 - (i / 120) * 360, 8.5));
  for (const [f, l] of seq) {
    st = locoStep(st, f, l, DT, P);
    worst = Math.max(worst, Math.abs(st.offset - prev) / DT); prev = st.offset; maxAbs = Math.max(maxAbs, Math.abs(st.offset));
    if (st.mode !== lastMode) { flips++; lastMode = st.mode; }
  }
  assert.ok(worst <= P.maxTurnRate + 1e-6, `fastest swing ${worst} rad/s`);
  assert.ok(maxAbs <= P.maxTwist + 1e-9);
  assert.ok(flips <= 8, `${flips} forward/reverse switches in two circles`);
});

test('a flick of direction (left strafe straight to right strafe) swings through at most 2 x clamp, at the capped rate', () => {
  let st = settle(makeLocoState(), ...dirTo(90, 8.5), 240);
  const seq = Array.from({ length: 60 }, () => dirTo(-90, 8.5));
  const out = run(st, seq);
  const total = Math.max(...out.map((s) => Math.abs(s.offset)));
  assert.ok(total <= P.maxTwist + 1e-9);
  for (let i = 1; i < out.length; i++) assert.ok(Math.abs(out[i].offset - out[i - 1].offset) / DT <= P.maxTurnRate + 1e-6);
  assert.ok(out.at(-1).offset < -P.maxTwist * 0.95, 'ends turned the other way');
});

test('direction noise at the reverse boundary does not chatter (hysteresis)', () => {
  let st = makeLocoState(), flips = 0, last = 1;
  // oscillate +-4 deg around 120 deg (between the exit 105 and enter 135 thresholds), 600 frames
  for (let i = 0; i < 600; i++) {
    const [f, l] = dirTo(120 + (i % 2 ? 4 : -4), 8.5);
    st = locoStep(st, f, l, DT, P);
    if (st.mode !== last) { flips++; last = st.mode; }
  }
  assert.equal(flips, 0);
  // and around the enter threshold only a few switches while the input crosses back and forth
  st = makeLocoState(); flips = 0; last = 1;
  for (let i = 0; i < 600; i++) { const [f, l] = dirTo(135 + (i % 2 ? 6 : -6), 8.5); st = locoStep(st, f, l, DT, P); if (st.mode !== last) { flips++; last = st.mode; } }
  assert.ok(flips <= 1, `${flips} switches`);
});

test('camera yaw spin: the aim turning fast while moving keeps the offset bounded and smooth', () => {
  // world velocity fixed, aim rotating at 6 rad/s (a flick turn): the velocity in the aim frame rotates at the same rate
  let st = makeLocoState(), prev = 0, worst = 0;
  for (let i = 0; i < 360; i++) {
    const aim = (i / 60) * 6, th = -aim;       // travel direction relative to the aim
    const [f, l] = [Math.cos(th) * 8.5, Math.sin(th) * 8.5];
    st = locoStep(st, f, l, DT, P);
    worst = Math.max(worst, Math.abs(st.offset - prev) / DT); prev = st.offset;
    assert.ok(Math.abs(st.offset) <= P.maxTwist + 1e-9);
  }
  assert.ok(worst <= P.maxTurnRate + 1e-6);
});

test('slow shuffles barely twist and stopping returns the legs under the aim', () => {
  const slow = settle(makeLocoState(), ...dirTo(90, P.idleBelow + 0.2), 200);
  assert.ok(Math.abs(slow.offset) < P.maxTwist * 0.5, `slow strafe offset ${slow.offset}`);
  let st = settle(makeLocoState(), ...dirTo(90, 8.5), 200);
  st = settle(st, 0, 0, 120);
  assert.ok(Math.abs(st.offset) < 1e-3);
});

test('the torso takes back exactly the leg twist', () => {
  const tw = torsoTwist(0.9, P.chestShare);
  assert.ok(Math.abs(tw.reduce((a, b) => a + b, 0) + 0.9) < 1e-9);
  assert.equal(P.chestShare.reduce((a, b) => a + b, 0).toFixed(6), '1.000000');
});

test('locoStep does not modify its input', () => {
  const st = makeLocoState(), copy = { ...st };
  locoStep(st, 3, 4, DT, P);
  assert.deepEqual(st, copy);
});
