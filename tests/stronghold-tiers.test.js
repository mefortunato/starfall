// Stronghold II and III (DESIGN §17.19 D): researched at the stronghold, they open units and siege gear and are told to both teams.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { STRUCTURES, WEAPONS, structureName, weaponUnlocked } from '../shared/game/data.js';
import { unitUnlocked } from '../shared/game/units-data.js';
import { RESEARCH } from '../shared/game/production-data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';

const run = (m, s) => { for (let i = 0; i < Math.round(s / 0.05); i++) m.tick(0.05); };
function setup() {
  const m = new Match({ seed: 5, soldiers: 0, settings: { opening: false }, systems: SYSTEMS }), got = [[], []];
  const cmd = [0, 1].map((team) => { const c = m.addClient((x) => got[team].push(x)); m.message(c, { t: 'join', name: `C${team}`, team, role: 'commander' }); return c; });
  m.teams[0].flux = 1e5;
  const hold = m.teams[0].stronghold;
  const put = (type, dx) => { const s = m.addStructure(0, type, hold.x + dx, hold.z + 30, 0, 1); m.refreshTech(0); return s; };
  const queue = (job) => m.production.queue(0, hold.id, job);
  return { m, cmd, got, hold, put, queue };
}

test('Stronghold II needs the Armory, III needs II and a lab or a foundry', () => {
  const { m, hold, put, queue } = setup();
  assert.match(queue('tech.hold2').error, new RegExp(structureName('armory', 0)));
  put('armory', 20);
  assert.match(queue('tech.hold3').error, /Stronghold II|or/);
  const flux = m.teams[0].flux;
  assert.ok(queue('tech.hold2').ok);
  assert.ok(flux - m.teams[0].flux === RESEARCH.hold2.cost);
  run(m, RESEARCH.hold2.time + 1);
  assert.equal(m.production.tierOf(0), 2);
  assert.match(m.production.check(0, hold.id, 'tech.hold3'), new RegExp(`${structureName('nanolab', 0)} or ${structureName('siege', 0)}`));
  put('siege', -25);
  assert.ok(queue('tech.hold3').ok);
  run(m, RESEARCH.hold3.time + 1);
  assert.equal(m.production.tierOf(0), 3);
  assert.equal(m.production.tierOf(1), 1);
});

test('each tier opens its units and siege gear, for that team only', () => {
  const { m, put } = setup();
  for (const [t, x] of [['armory', 20], ['nanolab', -20], ['siege', 40]]) put(t, x);
  const open = () => { const t = m.teams[0].tech; return [unitUnlocked(2, t), unitUnlocked(3, t), weaponUnlocked('ram', t), STRUCTURES.cannon.req.every((r) => t.has(r))]; };
  assert.deepEqual(open(), [false, false, false, false]);
  m.production.grant(0, 'hold2');
  assert.deepEqual(open(), [true, false, true, false]);
  m.production.grant(0, 'hold3');
  assert.deepEqual(open(), [true, true, true, true]);
  assert.ok(!unitUnlocked(2, m.teams[1].tech));
  assert.ok(weaponUnlocked('carbine', m.teams[0].tech) && !WEAPONS.carbine.req.includes('hold2'), 'guns stay on buildings and ranks');
});

test('both teams are told, and a lost building closes what it opened', () => {
  const { m, got, put, queue } = setup();
  const armory = put('armory', 20);
  assert.ok(queue('tech.hold2').ok);
  run(m, RESEARCH.hold2.time + 1);
  for (const g of got) assert.ok(g.some((x) => x.t === 'tier' && x.team === 0 && x.tier === 2));
  assert.ok(got[1].some((x) => x.t === 'note' && x.m.includes('War Hall') === false && x.m.includes('Stronghold II')));
  assert.ok(unitUnlocked(2, m.teams[0].tech));
  m.destroyStructure(armory, null);
  assert.ok(!unitUnlocked(2, m.teams[0].tech) && m.teams[0].tech.has('hold2'), 'the tier stands, the unit needs the armory again');
});
