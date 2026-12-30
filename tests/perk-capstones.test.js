// The Tamer and Requisition capstones (shared/game/systems/tamer.js, requisition.js).

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { POWERS } from '../shared/game/data.js';
import { TAMER, REQUISITION } from '../shared/game/perks-data.js';
import { NEST_REGROW } from '../shared/game/aliens-data.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };

/** A full match with people in both commander chairs and no bots, so nothing moves on its own. */
function setup() {
  const m = new Match({ seed: 11, soldiers: 0 });
  const seats = [0, 1].map((team) => {
    const got = [];
    const c = m.addClient((msg) => got.push(msg));
    m.message(c, { t: 'join', deploy: true, name: `Cmd${team}`, team, role: 'commander' });
    return { c, got };
  });
  return { m, seats };
}
const homeNest = (m, team) => m.map.nests.find((n) => n.kind === 'home' && n.side === team);
/** Kills the Broodmother of nest n. */
const clear = (m, n) => m.aliens.kill(m.aliens.nestById(n.id).core);

test('tamer: a cleared nest near home sends a brood to fight for the team until it regrows', () => {
  const { m } = setup();
  const nest = homeNest(m, 0);
  clear(m, nest);
  run(m, TAMER.hatch + 1);
  assert.equal(m.tamer.of(0).length, 0, 'nothing without the card');
  m.perks.grant(0, TAMER.card);
  run(m, TAMER.hatch + 1);
  const brood = m.tamer.of(0);
  assert.equal(brood.length, TAMER.brood.home.length);
  assert.ok(brood.every((a) => a.team === 0));
  assert.ok(!m.aliens.list().some((a) => a.tamed !== undefined), 'not listed among the wild Vey');
  assert.deepEqual(m.tamer.against(1), brood);
  assert.deepEqual(m.tamer.against(0), []);
  run(m, NEST_REGROW + 30);
  assert.ok(m.aliens.nestById(nest.id).alive, 'the nest is back');
  assert.equal(m.tamer.of(0).length, 0, 'and the brood is gone');
});

test('tamer: the lair and nests far from the team are left alone', () => {
  const { m } = setup();
  m.perks.grant(0, TAMER.card);
  const far = homeNest(m, 1);
  clear(m, far);
  run(m, TAMER.hatch + 2);
  assert.equal(m.tamer.of(0).length, 0);
});

test('tamer: the brood attacks an enemy soldier at the nest, not its own side', () => {
  const { m } = setup();
  const nest = homeNest(m, 0);
  m.perks.grant(0, TAMER.card);
  clear(m, nest);
  run(m, TAMER.hatch + 1);
  const soldier = (team) => {
    const c = m.addClient(() => {});
    m.message(c, { t: 'join', deploy: true, name: `S${team}`, team, role: 'soldier' });
    const p = c.player;
    if (!p.alive) m.spawn(p);
    p.pos.x = nest.x + 8; p.pos.z = nest.z; p.pos.y = m.terrain.heightAt(p.pos.x, p.pos.z); p.spawnedAt = -99;
    return p;
  };
  const friend = soldier(0);
  const seen = [];
  const watcher = m.addClient((msg) => seen.push(msg));
  m.message(watcher, { t: 'join', deploy: true, name: 'W', team: 1, role: 'soldier' });
  run(m, 4);
  assert.equal(friend.hp, friend.maxHp);
  const foe = soldier(1);
  run(m, 6);
  assert.ok(foe.hp < foe.maxHp, `the enemy is bitten (${foe.hp})`);
  assert.ok(seen.some((x) => x.t === 'alienadd' && x.m === 0), 'the enemy is shown the brood once it sees it, with its side');
});

test('requisition: Supply Drop needs the card and drops Tier 3 gear after its delay', () => {
  const { m } = setup();
  const t = m.teams[0];
  t.flux = 1000;
  const x = t.stronghold.x + 20, z = t.stronghold.z;
  assert.equal(m.usePower(0, 'supply', x, z), REQUISITION.locked);
  m.perks.grant(0, REQUISITION.card);
  const before = m.inventory.crates.size;
  assert.equal(m.usePower(0, 'supply', x, z), true);
  assert.equal(t.flux, 1000 - POWERS.supply.cost);
  assert.equal(m.inventory.crates.size, before, 'not yet landed');
  run(m, POWERS.supply.delay + 0.5);
  const crate = [...m.inventory.crates.values()].find((c) => c.for === 0);
  assert.ok(crate);
  assert.equal(crate.items.length, REQUISITION.items);
  assert.ok(crate.items.every((i) => i.tier === 3), 'guaranteed Tier 3');
  assert.match(String(m.usePower(0, 'supply', x, z)), /recharging/);
});

test('the AI commander calls a Supply Drop for its soldiers', () => {
  const m = new Match({ seed: 7, soldiers: 4 });
  m.perks.grant(0, REQUISITION.card);
  for (let i = 0; i < 20 * 240 && !m.requisition.stats.drops[0]; i++) {
    if (i % 200 === 0) m.teams[0].flux = Math.max(m.teams[0].flux, 1500);
    m.tick(0.05);
  }
  assert.ok(m.requisition.stats.drops[0] > 0);
});
