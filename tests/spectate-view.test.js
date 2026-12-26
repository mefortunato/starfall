// The spectator's camera and player list (client/src/spectate-logic.js), and what runs for a spectator.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fieldOrder, stepPlayer, nextFilter, keyOf, placeOfKey, flyStep, followStep, forward, turn, wrap } from '../client/src/spectate-logic.js';
import { SPECTATE_VIEW as V } from '../client/src/spectate-data.js';
import { escOpensMenu } from '../client/src/game-menu-data.js';

const P = (id, team, alive = true, role = 'soldier') => ({ id, team, alive, role });
const roster = [P(7, 1), P(2, 0), P(9, 0, true, 'commander'), P(4, 1, false), P(5, 0), P(8, 1)];
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);
const flat = { wall: (o, d, dist) => dist, ground: () => 0 };

test('the list: team by team, without commanders', () => {
  assert.deepEqual(fieldOrder(roster).map((r) => r.id), [2, 5, 4, 7, 8]);
});

test('switching goes round the living, both ways, inside the chosen team', () => {
  const o = fieldOrder(roster);
  assert.equal(stepPlayer(o, 2, 1), 5);
  assert.equal(stepPlayer(o, 5, 1), 7, 'the fallen one is passed over');
  assert.equal(stepPlayer(o, 8, 1), 2);
  assert.equal(stepPlayer(o, 2, -1), 8);
  assert.equal(stepPlayer(o, 5, 1, 0), 2);
  assert.equal(stepPlayer(o, 2, 1, 1), 7);
  assert.equal(stepPlayer(o, null, 1), 2);
  assert.equal(stepPlayer(o, null, -1), 8);
  assert.equal(stepPlayer(o, 99, 1), 2, 'the one followed left');
  assert.equal(stepPlayer(fieldOrder([P(1, 0), P(2, 1, false)]), 1, 1), 1, 'the last one standing');
  assert.equal(stepPlayer([], null, 1), null);
  assert.equal(stepPlayer(fieldOrder([P(1, 0, false)]), 1, 1), null);
});

test('number keys and the team filter', () => {
  assert.deepEqual([0, 8, 9, 10].map(keyOf), ['1', '9', '0', '']);
  assert.deepEqual(['Digit1', 'Digit9', 'Digit0', 'Numpad3', 'KeyA'].map(placeOfKey), [0, 8, 9, 2, -1]);
  assert.deepEqual([null, 0, 1].map(nextFilter), [0, 1, null]);
});

test('the camera stands behind the player and looks where they look', () => {
  const s = { dist: 6, actual: 6, idle: 99 }, at = { x: 10, y: 0, z: 20, yaw: Math.PI / 2, pitch: 0, height: 1.8 };
  let c;
  for (let i = 0; i < 120; i++) c = followStep(s, at, 1 / 60, flat);
  assert.ok(c.pos[0] > 10 + 5, 'facing -x: the camera is on the +x side');
  near(c.pos[2], 20, 1e-3);
  near(c.yaw, Math.PI / 2, 1e-3);
  assert.ok(c.pos[1] > 1.8);
});

test('a wall pulls the camera in and the ground holds it up', () => {
  const at = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, height: 1.8 }, s = { dist: 6, actual: 6, idle: 99 };
  let c;
  for (let i = 0; i < 120; i++) c = followStep(s, at, 1 / 60, { wall: () => 2, ground: () => 0 });
  near(s.actual, 2 - V.follow.wall, 1e-2);
  c = followStep(s, at, 1 / 60, { wall: (o, d, n) => n, ground: () => 5 });
  assert.equal(c.pos[1], 5 + V.follow.floor);
});

test('your own turn of the view is kept for a while, then the camera swings back; another player is a cut', () => {
  const at = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, height: 1.8 }, s = { dist: 6, actual: 6, idle: 99 };
  followStep(s, at, 1 / 60, flat);
  s.offYaw = 1; s.idle = 0;
  for (let i = 0; i < 60; i++) followStep(s, at, 1 / 60, flat);
  assert.equal(s.offYaw, 1);
  for (let i = 0; i < 60 * 8; i++) followStep(s, at, 1 / 60, flat);
  assert.ok(Math.abs(s.offYaw) < 0.01);
  s.offYaw = 1;
  followStep(s, { ...at, x: 200, yaw: 2 }, 1 / 60, flat);
  assert.equal(s.x, 200); near(s.yaw, 2); assert.equal(s.offYaw, 0);
});

test('the free camera flies where it looks and stays over the map', () => {
  const fresh = (o = {}) => ({ x: 0, y: 50, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, speed: 20, ...o }), on = { ground: () => 0, radius: 100 };
  const run = (s, keys, n = 120) => { for (let i = 0; i < n; i++) flyStep(s, { fwd: 0, right: 0, up: 0, ...keys }, 1 / 60, on); return s; };
  const a = run(fresh(), { fwd: 1 });
  assert.ok(a.z < -30 && Math.abs(a.x) < 1e-6);
  near(Math.hypot(a.vx, a.vy, a.vz), 20, 0.01);
  assert.ok(Math.hypot(run(fresh(), { fwd: 1, right: 1 }).vx, run(fresh(), { fwd: 1, right: 1 }).vz) < 20.01, 'no faster on the diagonal');
  assert.ok(run(fresh(), { fwd: 1, fast: true }, 30).z < run(fresh(), { fwd: 1 }, 30).z);
  near(Math.hypot(...(({ x, z }) => [x, z])(run(fresh(), { right: 1 }, 2000))), 100 * V.free.radius, 1e-6);
  assert.equal(run(fresh(), { up: -1 }, 2000).y, V.free.floor);
  assert.equal(run(fresh(), { up: 1 }, 2000).y, V.free.ceiling);
  const r = run(run(fresh(), { fwd: 1 }), {}, 200);
  assert.ok(Math.hypot(r.vx, r.vz) < 0.01, 'it stops when the keys are let go');
});

test('looking around: limits, and forward matches the view', () => {
  const v = turn({ yaw: 0, pitch: 0 }, 0, -1e6, V.free);
  assert.equal(v.pitch, V.free.pitchMax);
  const f = forward(Math.PI, 0);
  near(f[2], 1); near(wrap(3 * Math.PI), Math.PI, 1e-9);
});

test('Esc opens the game menu for a spectator', () => {
  assert.equal(escOpensMenu({ mode: 'spectate' }), true);
});
