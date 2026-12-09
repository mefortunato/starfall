import test from 'node:test';
import assert from 'node:assert/strict';
import { HPBARS } from '../client/src/hpbars-data.js';
import {
  targetState, relationOf, distanceAlpha, distanceScale, hpStage, barColor, hpFraction, barAlpha, onScreen, keepNearest,
  normalizePrefs, loadPrefs, savePrefs,
} from '../client/src/hpbars-logic.js';
import { TARGET } from '../client/src/minimap-data.js';

test('target state: the fight wins, then the aim, else none', () => {
  assert.equal(targetState('p1', 'p1', 'p1'), 'fight');
  assert.equal(targetState('p1', 'p1', 'p2'), 'aim');
  assert.equal(targetState('p2', 'p1', 'p2'), 'fight');
  assert.equal(targetState('p3', 'p1', 'p2'), null);
  assert.equal(targetState(null, null, null), null);
});

test('plate colours match the minimap target marks', () => {
  assert.equal(HPBARS.plate.states.fight.color, TARGET.fight);
  assert.equal(HPBARS.plate.states.aim.color, TARGET.aim);
});

test('relation: me, friend, enemy, neutral (team null)', () => {
  assert.equal(relationOf({ team: 0, myTeam: 0, me: true }), 'me');
  assert.equal(relationOf({ team: 0, myTeam: 0 }), 'friend');
  assert.equal(relationOf({ team: 1, myTeam: 0 }), 'enemy');
  assert.equal(relationOf({ team: null, myTeam: 0 }), 'neutral');
});

test('distance fade: full, then fading, gone at the range', () => {
  assert.equal(distanceAlpha(10, 60), 1);
  const start = 60 * (1 - HPBARS.fadeFrac);
  assert.equal(distanceAlpha(start, 60), 1);
  assert.ok(Math.abs(distanceAlpha((start + 60) / 2, 60) - 0.5) < 1e-9);
  assert.equal(distanceAlpha(60, 60), 0);
  assert.equal(distanceAlpha(200, 60), 0);
});

test('scale stays inside its bounds', () => {
  const b = HPBARS.bar;
  assert.equal(distanceScale(0.5), b.maxScale);
  assert.equal(distanceScale(500), b.minScale);
  assert.equal(distanceScale(b.refDist), 1);
  assert.ok(distanceScale(20) < distanceScale(10));
});

test('hp stages and colours', () => {
  assert.equal(hpStage(1), 0);
  assert.equal(hpStage(HPBARS.lowHp), 1);
  assert.equal(hpStage(HPBARS.critHp), 2);
  assert.equal(barColor('enemy', 0), HPBARS.colors.enemy[0]);
  assert.equal(barColor('nope', 1), HPBARS.colors.neutral[1]);
  assert.equal(hpFraction(null, 100), 1);
  assert.equal(hpFraction(50, 100), 0.5);
  assert.equal(hpFraction(500, 100), 1);
});

test('an unhurt bar is dimmer than a hurt one, both fade with distance', () => {
  assert.ok(barAlpha(10, 60, 1) < barAlpha(10, 60, 0.5));
  assert.equal(barAlpha(70, 60, 0.5), 0);
});

test('on-screen test and nearest selection', () => {
  assert.ok(onScreen(0, 0, true));
  assert.ok(!onScreen(0, 0, false));
  assert.ok(!onScreen(1.5, 0, true));
  const list = Array.from({ length: 50 }, (_, i) => ({ dist: 50 - i }));
  keepNearest(list, 40);
  assert.equal(list.length, 40);
  assert.equal(list[0].dist, 1);
});

test('options: defaults on, bad values fall back, saved and loaded', () => {
  assert.deepEqual(normalizePrefs(null), { on: true, range: HPBARS.defaults.range });
  assert.deepEqual(normalizePrefs({ on: false, range: 7 }), { on: false, range: HPBARS.defaults.range });
  const store = new Map();
  const ls = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.deepEqual(loadPrefs(ls), normalizePrefs(null));
  savePrefs(ls, { on: false, range: 90 });
  assert.deepEqual(loadPrefs(ls), { on: false, range: 90 });
  assert.deepEqual(loadPrefs(null), normalizePrefs(null));
});
