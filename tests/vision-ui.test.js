// B.2: the pure logic of the client half of vision (client/src/vision-ui.js): sources and fog circles, hidden bodies, ghosts, placement.

import test from 'node:test';
import assert from 'node:assert/strict';
import { radiiOf, visionSources, seenAt, fogCircles, sourcesKey, bodyHidden, ghostAlpha, Ghosts, clampToRange, scoutPlacement, barOf } from '../client/src/vision-ui.js';
import { VISION_UI as U } from '../client/src/vision-ui-data.js';
import { SCOUT } from '../shared/game/vision-data.js';

const radii = radiiOf({ r: { soldier: 80, pet: 40, beacon: 90, structure: { stronghold: 140, extractor: 50 } } });

test('radii come from the welcome and fall back to the shared numbers', () => {
  assert.equal(radii.soldier, 80);
  assert.equal(radii.structure.stronghold, 140);
  assert.equal(radiiOf(undefined).beacon, SCOUT.reveal);
});

test('sources: own soldiers, structures by type, beacons and pets; dead structures give nothing', () => {
  const src = visionSources({
    soldiers: [{ x: 0, z: 0 }], structures: [{ x: 100, z: 0, type: 'stronghold' }, { x: 0, z: 100, type: 'extractor', hp: 0 }, { x: 0, z: 200, type: 'unknown' }],
    beacons: [{ x: -200, z: 0 }], pets: [{ x: 0, z: -200 }],
  }, radii);
  assert.deepEqual(src.map((s) => s.r), [80, 140, radii.fallback, 90, 40]);
  assert.ok(seenAt(src, 70, 0));
  assert.ok(!seenAt(src, 0, 300), 'nothing sees there');
  assert.ok(seenAt(src, -280, 0), 'a beacon sees 90 m');
  assert.ok(!seenAt(src, -300, 0));
  assert.ok(seenAt(src, 0, 130, 60), 'padding reaches a structure edge');
});

test('no sources: nothing is seen (a commander with no soldiers or structures)', () => {
  assert.ok(!seenAt([], 0, 0));
});

test('fog circles map world metres to image pixels', () => {
  const c = fogCircles([{ x: 0, z: 0, r: 100 }, { x: -500, z: 500, r: 50 }], 500, 100);
  assert.deepEqual(c[0], { x: 50, y: 50, r: 10 });
  assert.deepEqual(c[1], { x: 0, y: 100, r: 5 });
});

test('sources key changes with movement of a few metres, not a few centimetres', () => {
  const a = sourcesKey([{ x: 10, z: 10, r: 80 }]);
  assert.equal(a, sourcesKey([{ x: 10.4, z: 10.2, r: 80 }]));
  assert.notEqual(a, sourcesKey([{ x: 30, z: 10, r: 80 }]));
});

test('hidden bodies: only living enemies, only with the fog on, only after hideAfter without a row', () => {
  const base = { on: true, enemy: true, alive: true, seenMs: 1000, nowMs: 1100 };
  assert.equal(bodyHidden(base), false, 'just seen');
  assert.equal(bodyHidden({ ...base, nowMs: 1000 + U.hideAfter * 1000 + 5 }), true);
  assert.equal(bodyHidden({ ...base, nowMs: 9999, enemy: false }), false, 'allies are never hidden');
  assert.equal(bodyHidden({ ...base, nowMs: 9999, on: false }), false, 'no fog: nothing is hidden');
  assert.equal(bodyHidden({ ...base, nowMs: 9999, alive: false }), false, 'a corpse keeps its fall');
});

test('ghost alpha: full, then fading, then gone', () => {
  assert.equal(ghostAlpha(0), U.ghostAlpha);
  assert.equal(ghostAlpha(U.ghostSeconds - U.ghostFade), U.ghostAlpha);
  const mid = ghostAlpha(U.ghostSeconds - U.ghostFade / 2);
  assert.ok(mid > 0 && mid < U.ghostAlpha);
  assert.equal(ghostAlpha(U.ghostSeconds), 0);
  assert.equal(ghostAlpha(-1), 0);
});

test('ghosts: shown only after the enemy is lost, expire, and drop on death', () => {
  const g = new Ghosts();
  g.seen('p3', 10, 20, 100);
  assert.deepEqual(g.list(101), [], 'seen enemies are drawn as dots, not ghosts');
  g.lost('p3', 102);
  const l = g.list(103);
  assert.equal(l.length, 1);
  assert.deepEqual([l[0].x, l[0].z], [10, 20]);
  assert.equal(g.list(102 + U.ghostSeconds + 1).length, 0, 'expired');
  assert.equal(g.m.size, 0, 'and forgotten');
  g.seen('p4', 0, 0, 200); g.lost('p4', 201); g.drop('p4');
  assert.equal(g.list(202).length, 0);
  g.seen('p5', 1, 1, 300); g.lost('p5', 301); g.seen('p5', 2, 2, 302);
  assert.equal(g.list(303).length, 0, 'seen again: no ghost');
});

test('clamp to range keeps the direction', () => {
  const r = clampToRange(10, 0, { x: 0, z: 0 }, 3);
  assert.deepEqual([r.x, r.z, r.clamped], [3, 0, true]);
  assert.equal(clampToRange(1, 1, { x: 0, z: 0 }, 3).clamped, false);
});

const ctx = (over = {}) => ({ at: [1, 1], from: { x: 0, z: 0 }, heightAt: () => 5, blocked: () => false, sea: 0, radius: 600, own: [], carried: 1, ...over });

test('placement: valid ground, and the reasons it is refused', () => {
  assert.equal(scoutPlacement(ctx()).ok, true);
  assert.equal(scoutPlacement(ctx({ carried: 0 })).why, 'none');
  assert.equal(scoutPlacement(ctx({ heightAt: () => -3 })).why, 'water');
  assert.equal(scoutPlacement(ctx({ blocked: () => true })).why, 'blocked');
  assert.equal(scoutPlacement(ctx({ from: { x: 590, z: 0 }, at: [591, 0] })).why, 'edge');
  assert.equal(scoutPlacement(ctx({ own: [{ x: 5, z: 0 }] })).why, 'spacing');
  const full = Array.from({ length: SCOUT.perTeam }, (_, i) => ({ x: 100 + i * 50, z: 0 }));
  assert.equal(scoutPlacement(ctx({ own: full })).why, 'team');
  const bad = scoutPlacement(ctx({ blocked: () => true }));
  assert.ok(bad.text.length > 0);
});

test('placement: an aim far away is brought within the place range', () => {
  const p = scoutPlacement(ctx({ at: [50, 0] }));
  assert.ok(Math.hypot(p.x, p.z) <= SCOUT.placeRange + 1e-9);
  assert.equal(p.ok, true);
});

test('hp bar fractions', () => {
  assert.deepEqual(barOf(30, 60), { frac: 0.5, low: false });
  assert.equal(barOf(10, 60).low, true);
  assert.equal(barOf(5, 0).frac, 0);
});
