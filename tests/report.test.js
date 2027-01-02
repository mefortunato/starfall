// The after-battle report (systems/report.js, DESIGN §17.31) and the pure parts of its client.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import report from '../shared/game/systems/report.js';
import { REPORT } from '../shared/game/report-data.js';
import { niceTop, linePoints, nearestSample, playerTables } from '../client/src/report-view.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };

function setup() {
  const m = new Match({ seed: 7, soldiers: 0 });
  const got = [[], []];
  const clients = [0, 1].map((team) => {
    const c = m.addClient((msg) => got[team].push(msg));
    m.message(c, { t: 'join', name: `P${team}`, team, role: 'soldier' });
    return c;
  });
  run(m, 1);
  for (const c of clients) m.message(c, { t: 'deploy' });
  run(m, 20);
  const [a, b] = clients.map((c) => c.player);
  assert.ok(a.alive && b.alive);
  return { m, a, b, got };
}

test('the report is the last system, so it counts damage after the others', () => assert.equal(SYSTEMS.at(-1), report));

test('a death tells the person what did it, biggest first, and counts it for the end', () => {
  const { m, a, b, got } = setup();
  a.spawnedAt = -10;
  m.damagePlayer(a, 5, null, 'alien');
  m.damagePlayer(a, 10000, b, 'blade');
  const recap = got[0].find((x) => x.t === 'recap');
  assert.equal(recap.rows[0][0], 'P1, Service Blade');
  assert.equal(recap.rows[1][0], 'The wildlife');
  assert.equal(got[1].some((x) => x.t === 'recap'), false, 'only the one who died is told');
  m.finish(1);
  const types = got[0].map((x) => x.t);
  assert.ok(types.lastIndexOf('report') < types.indexOf('end'), 'the report is there before the end screen');
  assert.deepEqual(got[0].find((x) => x.t === 'report' && x.mine).mine, [['P1, Service Blade', 1]]);
  const data = got[0].find((x) => x.t === 'report' && x.samples);
  assert.ok(data.samples.length >= 2);
  assert.ok(data.samples.every((r) => r.length === 5 && r[3] >= 0 && r[3] <= 100));
  assert.equal(data.awards.find((x) => x.id === 'fighter')?.pid ?? b.id, b.id);
  assert.equal(data.players.find((r) => r[0] === b.id)[1] > 0, true);
});

test('old harm is forgotten and a long battle keeps a bounded number of points', () => {
  const { m, a } = setup();
  a.spawnedAt = -10;
  m.damagePlayer(a, 5, null, 'alien');
  run(m, REPORT.recapWindow + 1);
  assert.deepEqual(m.report.summary(a), []);
  for (let i = 0; i < REPORT.maxSamples + 20; i++) { m.time += REPORT.every * 4; m.systems.find((s) => s.id === 'report').tick(0.05); }
  assert.ok(m.report.samples().length <= REPORT.maxSamples);
});

test('chart geometry and the player tables', () => {
  assert.equal(niceTop(0), 1);
  assert.equal(niceTop(730), 800);
  assert.equal(niceTop(210), 250);
  const samples = [[0, 0], [60, 50], [120, 100]];
  assert.equal(linePoints(samples, 1, 100, 10, 10), '0.0,10.0 5.0,5.0 10.0,0.0');
  assert.equal(nearestSample(samples, 0.6)[0], 60);
  const [t0, t1] = playerTables([{ id: 1, team: 0, name: 'A', kills: 1, deaths: 2, assists: 0 }, { id: 2, team: 0, name: 'B', kills: 3, deaths: 0, assists: 1 }], [[1, 10, 20, 30]]);
  assert.deepEqual(t0.rows.map((r) => r.name), ['B', 'A']);
  assert.deepEqual(t0.totals, [4, 2, 1, 10, 20, 30]);
  assert.equal(t1.rows.length, 0);
});
