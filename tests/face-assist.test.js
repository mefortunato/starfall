import test from 'node:test';
import assert from 'node:assert/strict';
import { newFaceAssist, stepFaceAssist, yawToward } from '../client/src/face-assist.js';
import { CONTROLS as C } from '../client/src/controls-data.js';

const base = (o = {}) => ({ enabled: true, soldier: true, rightHeld: false, turnKey: false, orbiting: false, hasTarget: true, los: () => true, error: () => 0.4, ...o });
const run = (s, secs, i, dt = 0.05) => { let sum = 0; for (let t = 0; t < secs - 1e-9; t += dt) sum += stepFaceAssist(s, dt, i); return sum; };

test('yawToward faces the point (forward is -sin, -cos)', () => {
  assert.ok(Math.abs(yawToward(0, 0, 0, -5)) < 1e-9);
  assert.ok(Math.abs(yawToward(0, 0, -5, 0) - Math.PI / 2) < 1e-9);
});

test('a pulse fires about every faceAssistEvery and turns by the error, eased', () => {
  const s = newFaceAssist();
  assert.equal(run(s, C.faceAssistEvery * 0.9, base()), 0, 'nothing before the first pulse');
  const first = run(s, C.faceAssistEase + 0.2, base());
  assert.ok(Math.abs(first - 0.4) < 1e-6, `turned ${first}`);
  const s2 = newFaceAssist(); s2.wait = 0;
  const d = stepFaceAssist(s2, 0.05, base());
  assert.ok(d > 0 && d < 0.4, 'the first frame of a pulse turns only part of it');
  assert.equal(run(s, C.faceAssistEvery - 0.5, base()), 0, 'quiet between pulses');
  assert.ok(Math.abs(run(s, 0.8, base()) - 0.4) < 1e-6, 'the next pulse comes about a second later');
});

test('holding the right mouse button never turns, and cancels a turn in progress', () => {
  const s = newFaceAssist(); s.wait = 0;
  assert.ok(stepFaceAssist(s, 0.05, base()) > 0);
  assert.equal(run(s, 3, base({ rightHeld: true })), 0);
  assert.ok(Math.abs(run(s, 0.5, base()) - 0.4) < 1e-6, 'resumes with a fresh pulse once released');
});

test('a pulse never turns more than the max step, either way', () => {
  const s = newFaceAssist(); s.wait = 0;
  assert.ok(Math.abs(run(s, 0.5, base({ error: () => 3 })) - C.faceAssistMaxStep) < 1e-9);
  const t = newFaceAssist(); t.wait = 0;
  assert.ok(Math.abs(run(t, 0.5, base({ error: () => -3 })) + C.faceAssistMaxStep) < 1e-9);
});

test('no target, blocked line of sight, turn key, orbit, commander view and the option off do nothing', () => {
  for (const o of [{ hasTarget: false }, { los: () => false }, { turnKey: true }, { orbiting: true }, { soldier: false }, { enabled: false }]) {
    const s = newFaceAssist(); s.wait = 0;
    assert.equal(run(s, 3, base(o)), 0, JSON.stringify(o));
  }
});

test('a tiny error is left alone and line of sight is only asked on a pulse', () => {
  const s = newFaceAssist(); s.wait = 0;
  assert.equal(run(s, 1, base({ error: () => C.faceAssistMin / 2 })), 0);
  let calls = 0;
  run(newFaceAssist(), 0.5, base({ los: () => { calls++; return true; } }));
  assert.equal(calls, 0);
});

test('face assist never redirects the camera while the soldier is moving, and resumes when they stop', () => {
  const s = newFaceAssist();
  const mv = { ...base(), moving: true };
  assert.equal(run(s, 3, mv), 0, 'running: no redirect');
  const d = run(s, 2, { ...base(), moving: false });
  assert.ok(Math.abs(d) > 0, 'standing still: the assist works again');
});
