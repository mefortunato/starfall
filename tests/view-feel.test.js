// The weight of the first-person view (client/src/view-feel.js) and forgiving jumps (jump-assist.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ViewFeel, loadViewMotion, saveViewMotion } from '../client/src/view-feel.js';
import { VIEW_FEEL as C } from '../client/src/view-feel-data.js';
import { makeJumpAssist, stepJumpAssist } from '../client/src/jump-assist.js';
import { CONTROLS } from '../client/src/controls-data.js';

const base = { f: 0, l: 0, onGround: true, vy: 0, y: 0, yaw: 0, pitch: 0, jog: 8.5, sprint: 13, sprinting: false, busy: false };
/** Runs `secs` at `fps`; `at(t)` gives what differs from standing still. Returns every frame's eye and weapon. */
function play(secs, at, { fps = 60, motion = 'full', feel = new ViewFeel() } = {}) {
  const rows = [];
  for (let i = 0; i < secs * fps; i++) { const o = feel.update(1 / fps, { ...base, ...at(i / fps) }, motion); rows.push({ ...o, weapon: { ...o.weapon } }); }
  return rows;
}
const most = (rows, k) => Math.max(...rows.map((r) => Math.abs(r[k])));

test('standing still, the view stands still', () => {
  const r = play(1, () => ({}));
  for (const k of ['x', 'y', 'roll', 'fov']) assert.ok(most(r, k) < 1e-9, k);
});

test('running bobs the head a little, sprinting more and with a wider view that comes back', () => {
  const jog = play(2, () => ({ f: 8.5 })), run = play(2, () => ({ f: 13, sprinting: true }));
  assert.ok(most(jog, 'y') > 0.01 && most(jog, 'y') < 0.03, `jog ${most(jog, 'y')}`);
  assert.ok(most(run, 'y') > most(jog, 'y') && most(run, 'y') < 0.05);
  assert.ok(most(jog, 'fov') < 0.01); assert.ok(Math.abs(run.at(-1).fov - C.fov) < 0.1);
  assert.ok(play(4, (t) => (t < 1 ? { f: 13, sprinting: true } : {})).at(-1).fov < 0.01);
});

test('nothing jumps from one frame to the next, at any frame rate', () => {
  for (const fps of [30, 60, 144]) {
    const r = play(3, (t) => (t < 1 ? { f: 8.5 } : t < 2 ? { l: -6.8 } : { f: 13, sprinting: true }), { fps });
    for (let i = 1; i < r.length; i++) assert.ok(Math.abs(r[i].y - r[i - 1].y) < 0.8 / fps + 0.002, `${fps} fps, frame ${i}: ${r[i].y - r[i - 1].y}`);
  }
});

test('a landing dips the eye, a high one deeper, and it settles', () => {
  const drop = (vy) => play(1.5, (t) => (t < 0.3 ? { onGround: false, vy: -vy } : {}));
  const low = drop(11), high = drop(22), dip = (r) => -Math.min(...r.map((o) => o.y));
  assert.ok(dip(low) > 0.03 && dip(low) < 0.1, `jump ${dip(low)}`); assert.ok(dip(high) > dip(low) * 1.5 && dip(high) < 0.2, `fall ${dip(high)}`);
  assert.ok(Math.abs(low.at(-1).y) < 0.003);
});

test('a step up glides instead of jerking; a slope is followed at once', () => {
  const kerb = play(0.6, (t) => ({ f: 5, y: t < 0.3 ? 0 : 0.4 }), { motion: 'off' });
  assert.ok(Math.min(...kerb.map((o) => o.y)) < -0.25); assert.ok(Math.abs(kerb.at(-1).y) < 0.01);
  assert.ok(most(play(1, (t) => ({ f: 8.5, y: t * 8.5 * 0.4 }), { motion: 'off' }), 'y') < 1e-9);
});

test('the view leans into a strafe and the weapon trails a turn, held still in a swing', () => {
  assert.ok(play(1, () => ({ l: 6.8 })).at(-1).roll < -0.005); assert.ok(play(1, () => ({ l: -6.8 })).at(-1).roll > 0.005);
  const turn = (busy) => play(0.5, (t) => ({ yaw: t * 4, busy })).at(-1).weapon.ry;
  assert.ok(turn(false) < -0.03 && turn(false) > -0.06); assert.ok(Math.abs(turn(true)) < Math.abs(turn(false)) * 0.4);
  assert.ok(Math.abs(play(0.2, (t) => ({ yaw: t < 0.1 ? 3.1 : -3.1 })).at(-1).weapon.ry) < 0.06, 'wrapping round is no spin');
});

test('Camera motion Off keeps the head still; the choice is kept, and a system that asks for less motion is heard', () => {
  const r = play(2, () => ({ f: 13, l: 3, sprinting: true }), { motion: 'off' });
  for (const k of ['x', 'y', 'roll', 'fov']) assert.ok(most(r, k) < 1e-9, k);
  const m = new Map(), store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  assert.equal(loadViewMotion(store), 'full'); saveViewMotion('reduced', store); assert.equal(loadViewMotion(store), 'reduced'); saveViewMotion('junk', store); assert.equal(loadViewMotion(store), 'full');
  m.clear(); globalThis.matchMedia = () => ({ matches: true }); try { assert.equal(loadViewMotion(store), 'reduced'); } finally { delete globalThis.matchMedia; }
});

test('jumps: early and late presses count, a press in mid air does not, holding still hops', () => {
  const J = CONTROLS.jump, dt = 1 / 60;
  const run = (secs, at) => { const s = makeJumpAssist(), out = []; for (let i = 0; i < secs * 60; i++) { const r = stepJumpAssist(s, { vy: 0, ...at(i * dt), dt }, J); if (r.jump) out.push(+(i * dt).toFixed(3)); } return out; };
  assert.equal(run(1, (t) => ({ down: t > 0.4 && t < 0.45, onGround: t >= 0.5, vy: -5 })).length, 1, 'just before landing');
  assert.equal(run(1, (t) => ({ down: t > 0.2 && t < 0.25, onGround: t >= 0.5, vy: -5 })).length, 0, 'long before landing');
  assert.equal(run(1, (t) => ({ down: t > 0.55 && t < 0.6, onGround: t < 0.5, vy: -1 })).length, 1, 'just after an edge');
  assert.equal(run(1, (t) => ({ down: t > 0.7 && t < 0.75, onGround: t < 0.5, vy: -1 })).length, 0, 'long after an edge');
  assert.equal(run(1, (t) => ({ down: t > 0.55 && t < 0.6, onGround: t < 0.5, vy: 3 })).length, 0, 'thrown up: no second jump');
  assert.ok(run(1, () => ({ down: true, onGround: true })).length > 10, 'held');
});
