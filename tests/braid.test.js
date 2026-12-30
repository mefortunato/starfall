// The Braid (lanes-data.js BRAID): the second map's shape, placement and AI. Run: node --test tests/braid.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMap, mapTerrain } from '../shared/game/map.js';
import { backRoadPoint } from '../shared/game/lanes.js';
import { BRAID } from '../shared/game/lanes-data.js';
import { Match } from '../shared/game/match.js';

const SEEDS = [1, 7, 11, 23, 42, 101];

/** Can the walker get from a to b on the walkable ground (4 m grid), keeping out of the `shut` circles? */
function connected(map, a, b, shut = []) {
  const t = mapTerrain(map), S = 4, R = map.radius, n = Math.ceil(2 * R / S);
  const cell = (p) => [Math.floor((p.x + R) / S), Math.floor((p.z + R) / S)];
  const open = (i, j) => {
    const x = -R + (i + 0.5) * S, z = -R + (j + 0.5) * S;
    return i >= 0 && j >= 0 && i < n && j < n && t.walkable(x, z, 0) && shut.every((c) => Math.hypot(x - c.x, z - c.z) > c.r);
  };
  const seen = new Uint8Array(n * n), goal = cell(b).join(), queue = [cell(a)];
  while (queue.length) {
    const [i, j] = queue.pop();
    if (`${i},${j}` === goal) return true;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const x = i + di, z = j + dj;
      if (open(x, z) && !seen[z * n + x]) { seen[z * n + x] = 1; queue.push([x, z]); }
    }
  }
  return false;
}

const knots = (map) => map.fields.filter((f) => f.kind === 'home');
const shutKnot = (f) => ({ x: f.x, z: f.z, r: 82 }); // the clearing and the arms where they still touch
const posterns = (map, team) => map.lanes.gates.filter((g) => g.team === team && g.kind === 'postern').map((g) => ({ x: g.x + g.dx * 25, z: g.z + g.dz * 25, r: 24 }));
const fronts = (map, team) => map.lanes.gates.filter((g) => g.team === team && g.kind === 'front').map((g) => ({ x: g.x + g.dx * 14, z: g.z + g.dz * 14, r: 22 }));

test('braid: a mirrored map with front gates, rear gates and five fields', () => {
  for (const seed of SEEDS) {
    const map = generateMap(seed, { layout: 'braid' });
    assert.equal(map.lanes.layout, 'braid');
    for (const team of [0, 1]) {
      const mine = map.lanes.gates.filter((g) => g.team === team);
      assert.deepEqual(mine.map((g) => g.kind).sort(), ['front', 'front', 'postern', 'postern']);
    }
    for (const g of map.lanes.gates.filter((q) => q.team === 0)) assert.ok(map.lanes.gates.some((o) => o.team === 1 && Math.hypot(o.x + g.x, o.z + g.z) < 1e-6));
    assert.equal(map.fields.length, 5);
    const t = mapTerrain(map);
    for (const p of [...map.fields, ...map.wells, ...map.nests]) assert.ok(t.walkable(p.x, p.z, 0), `seed ${seed}: something stands up the cliffs`);
    assert.equal(map.nests.length, 7);
    assert.ok(map.outposts.length >= 2, `seed ${seed}: outposts`);
  }
});

test('braid: the back roads bypass the knots, and each way in can be shut on its own', () => {
  for (const seed of SEEDS) {
    const map = generateMap(seed, { layout: 'braid' }), [a, b] = map.bases;
    const k = knots(map).map(shutKnot);
    assert.ok(connected(map, a, b, k), `seed ${seed}: no way round the knots`);
    // Shut the knots and the rear gates: the two strands all cross at the knots, so nothing is left.
    assert.ok(!connected(map, a, b, [...k, ...posterns(map, 0)]), `seed ${seed}: a third way out`);
    assert.ok(connected(map, a, b, posterns(map, 0)), `seed ${seed}: the front does not connect`);
    assert.ok(connected(map, a, b, fronts(map, 0)), `seed ${seed}: the rear does not connect`);
  }
});

test('braid: the AI sends some late assaults round a back road, and walls both kinds of gate', () => {
  const m = new Match({ seed: 7, soldiers: 2, skill: 0.5, log: () => {}, settings: { map: 'braid' } });
  assert.equal(m.mapOpts.layout, 'braid');
  m.tick(0.05);
  const ai = m.teams[0].ai;
  assert.ok(ai, 'an AI commander');
  const foe = m.map.bases[1];
  m.time = BRAID.backAttack.after + 1;
  const ways = Array.from({ length: BRAID.backAttack.every * 2 }, () => ai.backRoad(foe)).filter(Boolean);
  assert.equal(ways.length, 2);
  assert.deepEqual(ways, [backRoadPoint(m.map, 1, 1, BRAID.backAttack.t), backRoadPoint(m.map, 1, -1, BRAID.backAttack.t)]);
  assert.ok(ways.every((p) => m.terrain.walkable(p.x, p.z, 0)));
});

test('braid: an assault forms up on its own end of a back road, marches along it, then goes in', () => {
  const B = BRAID.backAttack;
  const m = new Match({ seed: 7, soldiers: 4, skill: 0.5, log: () => {}, settings: { map: 'braid' } });
  m.tick(0.05);
  const ai = m.teams[0].ai, foe = m.map.bases[1];
  const squad = [...m.players.values()].filter((p) => p.team === 0 && p.role === 'soldier');
  const stand = (at) => squad.forEach((p) => { p.alive = true; p.pos.x = at.x; p.pos.z = at.z; });
  const members = new Set(squad.map((p) => p.id));
  const start = () => { ai.wave = null; ai.assault = { members, size: members.size, since: m.time }; return ai.gatherWave(foe, null, members); };
  m.time = B.after + 1;
  ai.waves = B.every - 1; // the next assault is one that goes the long way
  stand(m.map.bases[0]);
  assert.ok(start());
  assert.ok(ai.wave.back);
  const side = ai.stats.backRoads % 2 ? 1 : -1;
  assert.deepEqual(ai.wave.rally, backRoadPoint(m.map, 0, -side, B.start), 'own end of the same road');
  assert.ok(ai.gatherWave(foe, null, members));
  stand(ai.wave.rally);
  assert.ok(ai.gatherWave(foe, null, members));
  assert.equal(ai.wave.phase, 'march');
  assert.deepEqual(ai.wave.rally, backRoadPoint(m.map, 1, side, B.t));
  stand(ai.wave.rally);
  assert.equal(ai.gatherWave(foe, null, members), false);
  assert.equal(ai.wave.phase, 'push');
  // Called again within the same assault (the wave was reset), it keeps its road.
  const picked = ai.stats.backRoads;
  ai.wave = null;
  ai.gatherWave(foe, null, members);
  assert.equal(ai.stats.backRoads, picked);
  assert.ok(ai.wave.back);
  // An ordinary wave (no members) never takes a back road.
  stand(m.map.bases[0]);
  ai.assault = null;
  ai.wave = null;
  ai.gatherWave(foe);
  assert.ok(!ai.wave.back);
});

test('the default map is still the Passes', () => {
  assert.equal(generateMap(7).lanes.layout, undefined);
  assert.equal(new Match({ seed: 7, soldiers: 1, log: () => {} }).mapOpts.layout, 'passes');
});
