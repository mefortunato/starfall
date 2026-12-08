// Minimap maths (client/src/minimap.js): world <-> map, rotation, facing arrow, zoom, options, markers.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeView, worldToMap, mapToWorld, yawToArrow, horizontalFov, coneHalf, markScale, pulseRings, rimDirection,
  nextZoom, clampZoom, toggleOrient, loadPrefs, savePrefs, forwardOf, targetMarks, targetPulse,
} from '../client/src/minimap.js';
import { ZOOMS, PREF_KEY, PULSE } from '../client/src/minimap-data.js';
import { COMMANDS } from '../client/src/keybinds.js';

const R = 300, N = 220, base = { x: 120, z: 240 };
const near = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
const up = -Math.PI / 2;
const angDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

test('fixed view puts your base at the bottom middle and the map centre in the middle', () => {
  const v = makeView({ orient: 'fixed', zoom: 0, radius: R, base, pos: { x: 10, z: 20 } });
  const [bx, by] = worldToMap(base.x, base.z, v, N);
  near(bx, N / 2, 1e-6);
  assert.ok(by > N / 2);
  const [cx, cy] = worldToMap(0, 0, v, N);
  near(cx, N / 2); near(cy, N / 2);
});

test('mapToWorld inverts worldToMap in every orientation and zoom', () => {
  for (const orient of ['fixed', 'rotate']) {
    for (let zoom = 0; zoom < ZOOMS.length; zoom++) {
      const v = makeView({ orient, zoom, radius: R, base, pos: { x: -80, z: 60 }, yaw: 1.1 });
      for (const [x, z] of [[0, 0], [50, -70], [-120, 200]]) {
        const [px, py] = worldToMap(x, z, v, N);
        const [wx, wz] = mapToWorld(px, py, v, N);
        near(wx, x, 1e-6); near(wz, z, 1e-6);
      }
    }
  }
});

test('rotate view: you are in the middle and what you face is at the top, whatever the yaw', () => {
  for (const yaw of [0, 0.7, Math.PI / 2, 2.5, -1.3, Math.PI]) {
    const pos = { x: 40, z: -30 };
    const v = makeView({ orient: 'rotate', zoom: 0, radius: R, base, pos, yaw });
    const [mx, my] = worldToMap(pos.x, pos.z, v, N);
    near(mx, N / 2, 1e-6); near(my, N / 2, 1e-6);
    near(yawToArrow(yaw, v), up, 1e-9);
    const [fx, fz] = forwardOf(yaw);
    const [ax, ay] = worldToMap(pos.x + fx * 50, pos.z + fz * 50, v, N);
    near(ax, N / 2, 1e-6);
    assert.ok(ay < N / 2, 'a point ahead is above you');
  }
});

test('fixed view: the arrow turns with the yaw, quarter turns are quarter turns', () => {
  const v = makeView({ orient: 'fixed', zoom: 0, radius: R, base: { x: 0, z: 200 }, pos: { x: 0, z: 0 } }); // base at the bottom, no rotation
  near(v.angle, 0);
  near(yawToArrow(0, v), up);                 // facing -z is up
  near(angDiff(yawToArrow(Math.PI / 2, v), Math.PI), 0);  // forward is -x: left
  near(yawToArrow(-Math.PI / 2, v), 0);       // +x: right
  near(angDiff(yawToArrow(Math.PI, v), Math.PI / 2), 0); // +z: down
  // the arrow agrees with where a point ahead lands on the map
  const yaw = 0.9, [fx, fz] = forwardOf(yaw);
  const [x0, y0] = worldToMap(0, 0, v, N), [x1, y1] = worldToMap(fx * 10, fz * 10, v, N);
  near(angDiff(Math.atan2(y1 - y0, x1 - x0), yawToArrow(yaw, v)), 0, 1e-9);
});

test('the arrow matches the map for a rotated fixed view too', () => {
  const v = makeView({ orient: 'fixed', zoom: 0, radius: R, base, pos: { x: 0, z: 0 } });
  for (const yaw of [0.3, 2, -2.4]) {
    const [fx, fz] = forwardOf(yaw);
    const [x0, y0] = worldToMap(5, 5, v, N), [x1, y1] = worldToMap(5 + fx, 5 + fz, v, N);
    near(angDiff(Math.atan2(y1 - y0, x1 - x0), yawToArrow(yaw, v)), 0, 1e-9);
  }
});

test('zoom: each step shows less ground, centred on you, and the first step shows the whole map', () => {
  const pos = { x: 60, z: -40 };
  const spans = ZOOMS.map((_, zoom) => makeView({ orient: 'fixed', zoom, radius: R, base, pos }).span);
  assert.equal(spans[0], R);
  for (let i = 1; i < spans.length; i++) assert.ok(spans[i] < spans[i - 1]);
  const v = makeView({ orient: 'fixed', zoom: 2, radius: R, base, pos });
  const [mx, my] = worldToMap(pos.x, pos.z, v, N);
  near(mx, N / 2, 1e-6); near(my, N / 2, 1e-6);
  // a point 1/zoom of the radius away reaches the edge
  const [ex] = worldToMap(pos.x + R / ZOOMS[2], pos.z, makeView({ orient: 'rotate', zoom: 2, radius: R, base, pos, yaw: Math.PI / 2 }), N);
  assert.ok(ex >= 0 && ex <= N);
});

test('a zoomed fixed map near the edge stays on the battlefield', () => {
  const v = makeView({ orient: 'fixed', zoom: 2, radius: R, base, pos: { x: 290, z: 0 } });
  assert.ok(Math.hypot(v.cx, v.cz) <= R - v.span * 0.4 + 1e-9);
});

test('zoom and orientation options cycle and clamp', () => {
  assert.equal(nextZoom(0), 1);
  assert.equal(nextZoom(ZOOMS.length - 1), 0);
  assert.equal(clampZoom(99), ZOOMS.length - 1);
  assert.equal(clampZoom('x'), 0);
  assert.equal(toggleOrient('fixed'), 'rotate');
  assert.equal(toggleOrient('rotate'), 'fixed');
});

test('options persist and bad data falls back to the defaults', () => {
  const mem = new Map();
  const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.deepEqual(loadPrefs(store), { orient: 'fixed', zoom: 0 });
  savePrefs(store, { orient: 'rotate', zoom: 2 });
  assert.deepEqual(loadPrefs(store), { orient: 'rotate', zoom: 2 });
  mem.set(PREF_KEY, '{"orient":"sideways","zoom":42}');
  assert.deepEqual(loadPrefs(store), { orient: 'fixed', zoom: ZOOMS.length - 1 });
  mem.set(PREF_KEY, 'not json');
  assert.deepEqual(loadPrefs(store), { orient: 'fixed', zoom: 0 });
  assert.deepEqual(loadPrefs(null), { orient: 'fixed', zoom: 0 });
});

test('field of view: cone half-angle follows the camera and stays drawable', () => {
  const h = horizontalFov((75 * Math.PI) / 180, 16 / 9);
  assert.ok(h > 1.7 && h < 2.1);
  near(coneHalf(1.2), 0.6);
  assert.ok(coneHalf(3.1) <= 1.25);
  assert.ok(coneHalf(0.1) >= 0.25);
  assert.ok(coneHalf(NaN) > 0 && coneHalf(undefined) > 0);
});

test('markers get larger when the map is displayed small', () => {
  near(markScale(220, 220), 1);
  assert.ok(markScale(220, 110) > markScale(220, 220) * 2); // canvas is scaled down, and the boost applies
  assert.ok(markScale(220, 100) >= 220 / 100);
  assert.ok(markScale(220, 0) > 0);
});

test('the spawn pulse starts, ends and fades', () => {
  assert.equal(pulseRings(-1).length, 0);
  assert.ok(pulseRings(0.5).length >= 1);
  const a = pulseRings(0.4)[0], b = pulseRings(0.9)[0];
  assert.ok(b.r > a.r && b.alpha < a.alpha);
  assert.equal(pulseRings(PULSE.seconds + PULSE.gap * PULSE.rings + 0.1).length, 0);
});

test('targetMarks: the fighting target first, the aim only when it differs, junk ignored', () => {
  assert.deepEqual(targetMarks('p3', 'p3'), [{ id: 'p3', kind: 'fight' }]);
  assert.deepEqual(targetMarks('a5', 'p3'), [{ id: 'p3', kind: 'fight' }, { id: 'a5', kind: 'aim' }]);
  assert.deepEqual(targetMarks('a5', null), [{ id: 'a5', kind: 'aim' }]);
  assert.deepEqual(targetMarks(null, undefined), []);
  assert.deepEqual(targetMarks(7, ''), []);
  near(targetPulse(0.55, 1.1), 0.5); near(targetPulse(-0.1, 1), 0.9);
});

test('rimDirection points at things beyond the circle only', () => {
  assert.equal(rimDirection(N / 2, N / 2, N), null);
  const d = rimDirection(N, N / 2, N);
  near(d[0], 1); near(d[1], 0);
});

test('the minimap keys are free of numpad, navigation and function keys and collide with nothing', () => {
  const mine = COMMANDS.filter((c) => c.id.startsWith('minimap'));
  assert.ok(mine.length >= 2);
  const others = COMMANDS.filter((c) => !c.id.startsWith('minimap')).flatMap((c) => c.def.filter(Boolean));
  for (const c of mine) for (const k of c.def.filter(Boolean)) {
    assert.ok(!/^(Numpad|F\d|Home|End|Page|Insert|Delete|NumLock)/.test(k), k);
    assert.ok(!others.includes(k), `${k} is already bound`);
  }
});
