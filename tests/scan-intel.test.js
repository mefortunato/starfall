// The Window Intel and Deep Scan commander modules.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { WINDOWS } from '../shared/game/fields-data.js';

const mod = (base) => ({ uid: `${base}#1`, base: `module.${base}`, tier: 1, traits: [], found: 0 });

/** A match with one person per team; team 0's commander carries `equip`. AI commanders have no gear (budget 0). */
function setup(equip, settings = {}, seed = 5) {
  const m = new Match({ seed, soldiers: 2, systems: SYSTEMS, settings: { gearBudget: 0, ...settings } });
  const orig = m.inventory.modulesOf;
  m.inventory.modulesOf = (p) => (p.name === 'Cmd' ? equip : orig(p));
  const join = (name, team, role) => {
    const got = [];
    const c = m.addClient((msg) => got.push(msg));
    m.message(c, { t: 'join', deploy: true, name, team, role });
    return { p: c.player, got };
  };
  return { m, a: join('Cmd', 0, 'commander'), b: join('Foe', 1, 'soldier') };
}
const run = (m, until) => { while (m.time < until && !m.over) m.tick(0.05); };

test('Window Intel: the team hears of a field window 30 s before everybody else, once', () => {
  // Fog off: a team only hears of a field it has found, and which fields each AI team finds by then is down to chance.
  const { m, a, b } = setup([mod('windowintel')], { vision: false });
  const at = WINDOWS.openingAt + WINDOWS.every;
  const anns = (who) => who.got.filter((g) => g.t === 'fld' && g.k === 'ann' && g.w === 'field');
  run(m, at - WINDOWS.announce - 31);
  assert.equal(anns(a).length, 0);
  run(m, at - WINDOWS.announce - 25);
  assert.equal(anns(a).length, 1);
  assert.equal(anns(b).length, 0);
  const [n] = anns(a)[0].f;
  assert.equal(m.fields.get(n, 0).win?.state, 'announced');
  assert.equal(m.fields.get(n, 1).win, null, 'the other team knows nothing yet');
  assert.equal(m.fields.get(n).win, null);
  assert.equal(m.fields.nextWindow(0).announced, true);
  assert.equal(m.fields.nextWindow(1).announced, false);
  run(m, at - WINDOWS.announce + 1);
  assert.equal(anns(a).length, 1, 'not told twice');
  assert.equal(anns(b).length, 1);
  assert.deepEqual(anns(b)[0].f, [n], 'the same field');
});

test('Deep Scan: the team knows every nest and is sent nests and crates; the other team is not', () => {
  const { m, a, b } = setup([mod('deepscan')]);
  run(m, 3);
  m.inventory.spawnCrate({ x: 10, z: 10, kind: 'supply', items: [m.inventory.newItem({ base: 'module.deepscan', tier: 1, traits: [] })] });
  run(m, 5);
  const last = a.got.filter((g) => g.t === 'deepscan').at(-1);
  assert.equal(last.n.length, m.map.nests.length);
  assert.ok(last.c.some(([x, z, supply]) => x === 10 && z === 10 && supply === 1));
  assert.ok(m.map.nests.every((nest) => m.vision.knows(0, 'nest', nest.id)));
  assert.ok(!m.map.nests.every((nest) => m.vision.knows(1, 'nest', nest.id)));
  assert.ok(!b.got.some((g) => g.t === 'deepscan'));
});

test('without the modules nothing is told early or scanned', () => {
  const { m, a } = setup([]);
  run(m, WINDOWS.openingAt + WINDOWS.every - WINDOWS.announce - 5);
  assert.ok(!a.got.some((g) => g.t === 'deepscan' || (g.t === 'fld' && g.k === 'ann' && g.w === 'field')));
});
