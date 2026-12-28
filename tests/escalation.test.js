// Escalation: threat schedule per pressure, raids from threat 5, Hive Surge, no overtime.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Match } from '../shared/game/match.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { ESCALATION as E } from '../shared/game/escalation-data.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };
const mk = (settings = {}) => new Match({ seed: 6, soldiers: 0, settings: { lanes: false, ...settings } }); // open ground: the tests place things by coordinates
const threatAfter = (m, s) => { run(m, s); return m.threat; };

test('threat steps every 3 min (2 high, 4 low) up to 8 and is announced', () => {
  for (const [pressure, step] of [['normal', 180], ['high', 120], ['low', 240]]) {
    const m = mk({ pressure });
    m.finish = () => {}; // with no soldiers the AIs and raids can end the match before threat 8 (~1600 s); this test is about the schedule
    const seen = [];
    const orig = m.broadcast.bind(m);
    m.broadcast = (msg) => { if (msg.t === 'threat') seen.push(msg); orig(msg); };
    assert.equal(m.threat, 1);
    assert.equal(threatAfter(m, step - 1), 1, pressure);
    assert.equal(threatAfter(m, 2), 2, pressure);
    assert.equal(seen[0].level, 2);
    assert.equal(seen[0].next, step * 2);
    run(m, step * 8);
    assert.equal(m.threat, 8, pressure);
    assert.equal(seen.length, 7);
    assert.equal(seen.at(-1).next, null);
  }
});

test('welcome carries level and next', () => {
  const m = mk();
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'A', race: 'terran', team: 0, role: 'soldier' });
  const w = got.find((x) => x.t === 'welcome');
  assert.deepEqual(w.sys.escalation, { level: 1, next: 180, breachAt: 1800 });
});

test('no raids before threat 5; then one every 2 min marching at the leader', () => {
  const m = mk();
  const spawns = [];
  const real = m.aliens.spawn;
  m.aliens.spawn = (type, x, z, o) => { spawns.push({ type, x, z, o, t: m.time }); return real(type, x, z, o); };
  run(m, 4 * 180 + 1);
  assert.equal(m.threat, 5);
  assert.equal(spawns.length, 0);
  run(m, E.raidEvery);
  assert.ok(spawns.length > 0, 'first raid');
  const first = spawns.length;
  assert.ok(spawns.every((s) => s.o.march && s.o.threat === m.threat));
  const edge = Math.hypot(spawns[0].x, spawns[0].z);
  assert.ok(edge > m.map.radius - E.raidMargin - E.raidSpread - 1);
  run(m, E.raidEvery);
  assert.ok(spawns.length > first, 'second raid');
});

test('raids march at the leading team: more structures, higher perk level', () => {
  const m = mk();
  m.perks = { level: (t) => (t === 1 ? 3 : 1) };
  assert.equal(m.escalation.leader(), 1);
  m.perks = { level: () => 1 };
  m.addStructure(0, 'sentry', m.map.bases[0].x + 20, m.map.bases[0].z + 20, 0, 1);
  assert.equal(m.escalation.leader(), 0);
  m.perks = { level: (t) => (t === 1 ? 2 : 1) };
  const spawns = [];
  const real = m.aliens.spawn;
  m.aliens.spawn = (type, x, z, o) => { spawns.push(o); return real(type, x, z, o); };
  m.threat = 5;
  const r = m.escalation.raid();
  assert.equal(r.team, 1);
  const sh = m.teams[1].stronghold;
  assert.ok(spawns.length > 0 && spawns.every((o) => Math.hypot(o.march.x - sh.x, o.march.z - sh.z) < 130));
});

test('Hive Surge at threat 7 sets lateGame and structure damage escalates', () => {
  const m = mk({ bulwark: false }); // exact stronghold damage: no Bulwark (P3.4)
  m.aliens.spawn = () => null; // raids (from threat 5) would otherwise kill the empty strongholds before the surge
  const sh = m.teams[1].stronghold;
  const dmg = () => { const b = sh.hp; m.damageStructure(sh, 10, null); return b - sh.hp; };
  assert.ok(Math.abs(dmg() - 10) < 1e-6);
  assert.equal(m.lateGame, false);
  run(m, 6 * 180 + 1);
  assert.equal(m.threat, 7);
  assert.equal(m.lateGame, true);
  // (the AI commanders may have built pylons by now, which shield the stronghold: compare the multiplier itself)
  const d1 = m.escalation.damageMul();
  assert.ok(d1 >= E.surgeDamage && dmg() > 0, 'surge damage');
  run(m, E.surgeStepSeconds * 2);
  assert.ok(m.escalation.damageMul() > d1, 'escalates');
});

test('overtime is gone', () => {
  assert.ok(!SYSTEMS.some((s) => s.name === 'overtime'));
  assert.ok(!fs.existsSync(new URL('../shared/game/systems/overtime.js', import.meta.url)));
});

test('raids are spread: the leader is raided at most raidStreakMax times in a row', () => {
  const m = mk();
  m.perks = { level: (t) => (t === 1 ? 3 : 1) }; // team 1 always leads
  m.threat = 5;
  const teams = [];
  for (let i = 0; i < 6; i++) teams.push(m.escalation.raid().team);
  assert.ok(teams.includes(0), 'the other team gets a raid too');
  let run1 = 0, max = 0;
  teams.forEach((t, i) => { run1 = i && teams[i - 1] === t ? run1 + 1 : 1; max = Math.max(max, run1); });
  assert.ok(max <= E.raidStreakMax);
});
