import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { NAV } from '../shared/game/nav-data.js';

test('NavGrid cellOf(NaN, NaN) returns -1 and costsFor uses Float32Array', () => {
  const m = new Match({ seed: 1, soldiers: 0 });
  assert.equal(m.nav.cellOf(NaN, NaN), -1);
  assert.ok(m.nav.costsFor(0) instanceof Float32Array);
});

test('NavGrid fieldBudgeted enforces NAV.buildsPerTick even when stale fields exist', () => {
  const m = new Match({ seed: 1, soldiers: 0 });
  let builds = 0;
  const origBuild = m.nav.build.bind(m.nav);
  m.nav.build = (...args) => { builds++; return origBuild(...args); };

  // Seed two fields at t = 0
  const g1 = { kind: 'point', x: 10, z: 10 };
  const g2 = { kind: 'point', x: -20, z: -20 };
  m.nav.field(0, g1, 0);
  m.nav.field(0, g2, 0);
  assert.equal(builds, 2);

  // Invalidate version so both cached fields are stale
  m.nav.version++;
  builds = 0;

  // On a single tick t = 5, fieldBudgeted must rebuild at most NAV.buildsPerTick (1)
  const f1 = m.nav.fieldBudgeted(0, g1, 5);
  const f2 = m.nav.fieldBudgeted(0, g2, 5);
  assert.ok(f1 && f2);
  assert.equal(builds, NAV.buildsPerTick);
  assert.equal(NAV.buildsPerTick, 1);
});

test('NavGrid dijkstra handles duplicate seeds and edge cells', () => {
  const m = new Match({ seed: 1, soldiers: 0 });
  const nav = m.nav;
  const c0 = 0; // corner (0, 0)
  const c1 = nav.cellOf(0, 0);
  const dist = nav.dijkstra(0, [c0, c0, c1]);
  assert.equal(dist[c0], 0);
  assert.equal(dist[c1], 0);
  assert.ok(dist[c1 + 1] > 0 && Number.isFinite(dist[c1 + 1]));
  assert.ok(dist[c1 + nav.n] > 0 && Number.isFinite(dist[c1 + nav.n]));
});
