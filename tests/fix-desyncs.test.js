import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { generateMap } from '../shared/game/map.js';
import { MATCH } from '../shared/game/data.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };

test('multi-client broadcast delivers aliendel, sdel, and boom to all teammates', () => {
  const m = new Match({ seed: 7, soldiers: 0 });
  const got1 = [], got2 = [];
  const c1 = m.addClient((msg) => got1.push(msg));
  const c2 = m.addClient((msg) => got2.push(msg));
  m.message(c1, { t: 'join', deploy: true, name: 'P1', team: 0, role: 'soldier' });
  m.message(c2, { t: 'join', deploy: true, name: 'P2', team: 0, role: 'soldier' });
  run(m, MATCH.firstSpawnTime + 0.5);

  const p1 = c1.player;
  // Place an alien next to p1 so team 0 sees it, then kill/remove it
  const e = m.addEntity({ id: 'a999', kind: 'alien', team: -1, pos: { x: p1.pos.x + 5, y: p1.pos.y, z: p1.pos.z }, vel: { x: 0, y: 0, z: 0 }, radius: 1, height: 2 });
  m.broadcast({ t: 'alienadd', id: e.id, kind: 'skitter', x: e.pos.x, y: e.pos.y, z: e.pos.z });
  m.removeEntity(e);
  m.broadcast({ t: 'aliendel', id: e.id });

  assert.ok(got1.some((g) => g.t === 'aliendel' && g.id === e.id));
  assert.ok(got2.some((g) => g.t === 'aliendel' && g.id === e.id));

  // Enemy structure seen then destroyed -> both teammates get sdel
  const s = m.addStructure(1, 'pylon', p1.pos.x + 8, p1.pos.z, 0, 1);
  m.broadcast({ t: 'sadd', s: { id: s.id, team: s.team, type: s.type, x: s.x, y: s.y, z: s.z, rot: 0, hp: s.hp, maxHp: s.maxHp, progress: 1 } });
  m.broadcast({ t: 'sdel', id: s.id });

  assert.ok(got1.some((g) => g.t === 'sdel' && g.id === s.id));
  assert.ok(got2.some((g) => g.t === 'sdel' && g.id === s.id));

  // Projectile seen then exploded -> both teammates get boom
  m.broadcast({ t: 'proj', id: 777, kind: 'rocket', team: 1, pos: [p1.pos.x + 5, p1.pos.y + 1, p1.pos.z], vel: [0, 0, 0] });
  m.broadcast({ t: 'boom', id: 777, kind: 'rocket', pos: [p1.pos.x + 500, 0, p1.pos.z + 500] });

  assert.ok(got1.some((g) => g.t === 'boom' && g.id === 777));
  assert.ok(got2.some((g) => g.t === 'boom' && g.id === 777));
});

test('welcome includes mapOpts so client generates matching field count', () => {
  const m = new Match({ seed: 1, soldiers: 0, settings: { fields: 3, outposts: false } });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'P1', team: 0, role: 'soldier' });
  const w = got.find((g) => g.t === 'welcome');
  assert.ok(w?.mapOpts);
  assert.equal(w.mapOpts.fields, 3);
  assert.equal(w.mapOpts.outposts, false);
  const clientMap = generateMap(w.seed, w.mapOpts);
  assert.equal(clientMap.fields.length, m.map.fields.length);
  assert.equal(clientMap.outposts.length, m.map.outposts.length);
});
