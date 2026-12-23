// Aiming, client side: the pure parts (hit merging, crosshair and fire gating, the hint line).
import test from 'node:test';
import assert from 'node:assert/strict';
import { aimHelp, shouldFire, nextShotAt, swingEnd, crosshairState, HitMerger, markerKind, wireDir } from '../client/src/aim-ui-logic.js';
import { AIM_UI } from '../client/src/aim-ui-data.js';
import { comboLabel, defaultBindings } from '../client/src/keybinds.js';
import { AIM } from '../shared/game/aim-data.js';
import { OPTIONS } from '../client/src/lobby-data.js';

test('firing: hold for automatic weapons, one shot per click otherwise, nothing while paused', () => {
  const base = { on: true, soldier: true, lookOk: true, held: false, auto: false, edge: false, ready: true };
  assert.equal(shouldFire(base), false);
  assert.equal(shouldFire({ ...base, edge: true }), true, 'a click fires a single-fire weapon');
  assert.equal(shouldFire({ ...base, held: true }), true, 'holding repeats every weapon, single-fire and melee too');
  assert.equal(shouldFire({ ...base, auto: true, held: true }), true);
  assert.equal(shouldFire({ ...base, auto: true, edge: true }), true);
  assert.equal(shouldFire({ ...base, auto: true, held: true, ready: false }), false, 'rate, ammo and reload gate it');
  assert.equal(shouldFire({ ...base, held: true, ready: false }), false, 'held while reloading: nothing goes out');
  assert.equal(shouldFire({ ...base, held: true, lookOk: false }), false, 'held with the pointer lock lost: stops');
  assert.equal(shouldFire({ ...base, held: true, on: false }), false, 'held after leaving the seat: stops');
  assert.equal(shouldFire({ ...base, edge: true, lookOk: false }), false, 'a lost pointer lock pauses firing');
  assert.equal(shouldFire({ ...base, edge: true, on: false }), false);
  assert.equal(shouldFire({ ...base, edge: true, soldier: false }), false);
});

test('crosshair state', () => {
  const s = { on: true, lookOk: true, reloading: false, ammo: 10 };
  assert.equal(crosshairState({ ...s, on: false }), 'off');
  assert.equal(crosshairState({ ...s, lookOk: false }), 'paused');
  assert.equal(crosshairState({ ...s, reloading: true }), 'reloading');
  assert.equal(crosshairState({ ...s, ammo: 0 }), 'empty');
  assert.equal(crosshairState({ ...s, ammo: Infinity }), 'ready');
  assert.equal(crosshairState({ ...s, ammo: undefined }), 'ready');
});

test('hit merging: the pellets of one scatter shot become one feedback', () => {
  const m = new HitMerger(70);
  for (let i = 0; i < 5; i++) m.push({ a: 'p1', v: 'p2', w: 'scatter', r: 1, n: 6 }, 1000 + i);
  m.push({ a: 'p1', v: 'p2', w: 'scatter', r: 2, n: 9, head: 1 }, 1005);
  m.push({ a: 'p1', v: 'p3', w: 'scatter', r: 1, n: 7 }, 1006);
  assert.deepEqual(m.take(1030), [], 'still inside the window');
  const out = m.take(1100);
  assert.equal(out.length, 2);
  const g2 = out.find((g) => g.v === 'p2');
  assert.equal(g2.pellets, 6);
  assert.equal(g2.n, 39);
  assert.equal(g2.head, true);
  assert.equal(g2.r, 2);
  assert.equal(out.find((g) => g.v === 'p3').head, false);
  assert.deepEqual(m.take(5000), [], 'taken groups are gone');
  assert.equal(markerKind(g2, false), 'head');
  assert.equal(markerKind(g2, true), 'kill');
  assert.equal(markerKind(out.find((g) => g.v === 'p3'), false), 'hit');
});

test('the wire direction is a unit vector the server accepts', () => {
  const d = wireDir([3, 4, 12]);
  assert.ok(Math.abs(Math.hypot(...d) - 1) < AIM.dirSlack);
  assert.deepEqual(wireDir([0, 0, -2]), [0, 0, -1]);
});

test('no combat option in the lobby and solo form: everyone aims', () => {
  assert.equal(OPTIONS.combat, undefined);
});

test('the hint line: live bindings, unbound keys dropped', () => {
  const b = defaultBindings();
  assert.match(aimHelp(b, comboLabel), /LMB attack \(hold\) · RMB guard · .*Tab/);
  b.targetNext = ['KeyV', null]; b['slot.R'] = ['KeyJ', null];
  assert.match(aimHelp(b, comboLabel), /V mark.*J reload/);
  b.targetNext = [null, null];
  assert.doesNotMatch(aimHelp(b, comboLabel), /mark/);
});

test('kill attribution window is data', () => {
  assert.ok(AIM_UI.killAttributeMs > 0 && AIM_UI.killAttributeMs < 2000);
});

test('hold repeat: shots are spaced by the weapon interval (and the fire-rate stat) plus the margin, never closer', () => {
  const interval = 0.5;
  let t = 10, at = 0, shots = [];
  for (let k = 0; k < 600; k++, t += 1 / 60) {          // a 60 fps frame loop with the button held
    if (shouldFire({ on: true, soldier: true, lookOk: true, held: true, edge: false, ready: t >= at })) {
      shots.push(t); at = nextShotAt(t, interval, 1);
    }
  }
  assert.ok(shots.length >= 18 && shots.length <= 20, `10 s at 0.5 s: ${shots.length}`);
  for (let i = 1; i < shots.length; i++) assert.ok(shots[i] - shots[i - 1] >= interval, 'never faster than the server rate');
  assert.ok(Math.abs(nextShotAt(0, 1, 2, 0) - 0.5) < 1e-9, 'the fire-rate stat shortens the wait');
});

test('a melee swing end is range metres along the view, so a whiff still has a swish', () => {
  assert.deepEqual(swingEnd([1, 2, 3], [0, 0, -1], 3), [1, 2, 0]);
});
