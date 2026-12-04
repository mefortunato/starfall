// Core checks for the shared simulation. Run with `npm test` (node --test, no dependencies).
// Every mechanic added to the match should add a file like this one in tests/.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { generateMap } from '../shared/game/map.js';
import { canPlace } from '../shared/game/rules.js';
import { MATCH } from '../shared/game/data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';

const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };

test('maps are deterministic and mirrored', () => {
  const a = generateMap(42), b = generateMap(42);
  assert.deepEqual(a, b);
  assert.equal(a.bases.length, 2);
  assert.equal(a.wells.length % 2, 0);
  const [b0, b1] = a.bases;
  assert.ok(Math.abs(b0.x + b1.x) < 1e-6 && Math.abs(b0.z + b1.z) < 1e-6, 'bases mirror through the centre');
});

test('a new match has strongholds and a full bot roster', () => {
  const m = new Match({ seed: 3, soldiers: 4 });
  for (const t of m.teams) {
    assert.equal(t.stronghold.type, 'stronghold');
    assert.equal([...m.players.values()].filter((p) => p.team === t.id && p.bot).length, 4);
  }
});

test('placement rules: territory and flux', () => {
  const m = new Match({ seed: 5, soldiers: 1 });
  const base = m.map.bases[0];
  const far = canPlace(m.placementContext(0), 0, 'sentry', -base.x, -base.z, 0);
  assert.equal(far.ok, false);
  const ctx = { ...m.placementContext(0), flux: 0 };
  assert.equal(canPlace(ctx, 0, 'sentry', base.x + 30, base.z, 0).reason, 'Not enough flux');
});

test('AI-only match runs, builds and fights without throwing', () => {
  const m = new Match({ seed: 11, soldiers: 3 });
  run(m, 240);
  for (const t of m.teams) assert.ok(t.built > 0 || [...m.structures.values()].some((s) => s.team === t.id && s.type !== 'stronghold'), `team ${t.id} built something`);
  assert.ok([...m.players.values()].some((p) => p.kills > 0 || p.damage > 0), 'someone dealt damage');
});

test('a human can join, spawn and receive snapshots', () => {
  const m = new Match({ seed: 9, soldiers: 2 });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', name: 'Tester', race: 'terran', team: 1, role: 'soldier' });
  run(m, MATCH.firstSpawnTime + 1);
  assert.ok(got.some((g) => g.t === 'welcome'));
  assert.ok(got.some((g) => g.t === 'spawn' && g.id === c.player.id));
  assert.ok(got.some((g) => g.t === 'snap'));
});

test('system hooks: tick, spawn, messages, data, damage, finish', () => {
  const seen = { tick: 0, spawn: 0, msg: null, finish: null };
  const probe = (match) => ({
    id: 'probe',
    tick() { seen.tick++; },
    onSpawn() { seen.spawn++; },
    messages: { probe(p, msg) { seen.msg = msg.v; } },
    welcome: () => ({ hello: 1 }),
    snapshot: () => ({ t: Math.round(match.time) }),
    modifyStructureDamage: (dmg) => dmg * 2,
    onFinish(over) { seen.finish = over.winner; },
  });
  let ended = null;
  const m = new Match({ seed: 4, soldiers: 1, systems: [...SYSTEMS, probe], onEnd: (o) => { ended = o; } });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', name: 'P', team: 0, role: 'soldier' });
  assert.deepEqual(got.find((g) => g.t === 'welcome').sys.probe, { hello: 1 });
  m.message(c, { t: 'probe', v: 7 });
  assert.equal(seen.msg, 7);
  run(m, 5);
  assert.ok(seen.tick >= 99 && seen.spawn > 0);
  assert.ok(got.filter((g) => g.t === 'snap').at(-1).sys.probe.t >= 4);

  const sh = m.teams[1].stronghold;
  const before = sh.hp;
  m.damageStructure(sh, 10, null);
  assert.ok(Math.abs(before - sh.hp - 20) < 1e-6, 'modifier doubled the damage');
  m.damageStructure(sh, 1e9, null);
  assert.equal(seen.finish, 0);
  assert.equal(ended.winner, 0);
});

test('overtime system scales structure damage late in the match', () => {
  const m = new Match({ seed: 4, soldiers: 1 });
  const sh = m.teams[1].stronghold;
  m.time = MATCH.overtime + 1;
  const before = sh.hp;
  m.damageStructure(sh, 100, null);
  assert.ok(before - sh.hp > 100 + 1e-6);
  assert.equal(m.lateGame, false);
  m.tick(0.05);
  assert.equal(m.lateGame, true, 'overtime puts the AI commanders into late-game mode');
});

test('match settings default and merge', () => {
  assert.deepEqual(new Match({ seed: 1, soldiers: 0 }).settings, { sandbox: false, gearBudget: 0 });
  const m = new Match({ seed: 1, soldiers: 0, settings: { gearBudget: 500, extra: 1 } });
  assert.deepEqual(m.settings, { sandbox: false, gearBudget: 500, extra: 1 });
});
