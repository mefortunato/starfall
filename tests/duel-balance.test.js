// Combat pacing and 1v2 balance (B.3, docs/DESIGN.md §16.7): a fast version of tools/duel.mjs. A 1v1 between equals
// with the starting pistol lasts 20 to 30 s, two naive soldiers beat one, a scripted good player can beat two naive
// ones on fixed seeds, and the outnumbered DEF rule that makes that possible.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { COMBAT } from '../shared/game/combat-data.js';
import { runDuel, scenario, TTK_CASES } from '../tools/duel.mjs';

test('a 1v1 between equals with the starting pistol lasts about 20 to 30 s and either side can win', () => {
  const runs = [1, 2, 3, 4].map((s) => runDuel(s, TTK_CASES['pistol (start)'].map((x) => [x])));
  for (const r of runs) {
    assert.notEqual(r.winner, null, 'someone wins');
    assert.ok(r.fight >= 18 && r.fight <= 32, `fight ${r.fight.toFixed(1)} s`);
  }
  const mean = runs.reduce((a, r) => a + r.fight, 0) / runs.length;
  assert.ok(mean >= 20 && mean <= 30, `mean ${mean.toFixed(1)} s`);
  assert.equal(new Set(runs.map((r) => r.winner)).size, 2, 'both sides win some');
});

test('two naive soldiers beat one naive soldier with the same kit', () => {
  for (const s of [1, 2]) assert.equal(scenario('2v1', { weapon: 'carbine', prof: 'ravager' }, s).winner, 1);
});

test('a scripted good player (cover, line of sight, focus fire, timed actions) can beat two naive soldiers', () => {
  // Fixed seeds where it wins with the same kit as its foes; tools/duel.mjs measures the share over many seeds.
  for (const s of [1, 2]) { // re-picked after N.1d (bot role AI) changed the naive bots: seeds 1, 2 win in every variant measured
    const r = scenario('1v2', { weapon: 'carbine', prof: 'ravager' }, s);
    assert.equal(r.winner, 0, `seed ${s}`);
  }
});

test('outnumbered: each enemy soldier attacking beyond the first adds COMBAT.outnumbered.def to the victim\'s DEF', () => {
  const m = new Match({ seed: 5, soldiers: 3, systems: [], settings: { lanes: false, outposts: false } });
  for (let i = 0; i < 100; i++) m.tick(0.05);
  for (const t of m.teams) t.ai.update = () => {};
  const [v] = [...m.players.values()].filter((q) => q.team === 0);
  const foes = [...m.players.values()].filter((q) => q.team === 1);
  for (const q of [v, ...foes]) { q.alive = true; q.spawnedAt = -99; q.respawnAt = 1e9; q.bot = null; q.vel = { x: 0, y: 0, z: 0 }; }
  const y = m.terrain.heightAt(0, 0);
  v.pos = { x: 0, y, z: 0 };
  foes.forEach((q, i) => { q.pos = { x: 6, y: m.terrain.heightAt(6, i * 2), z: i * 2 }; });
  const vid = `p${v.id}`;
  const chance = () => m.combat.hitChance(foes[0], vid);
  const engage = (q) => { m.combat.setTarget(q, vid); m.combat.setAttack(q, true); };
  engage(foes[0]);
  const one = chance();
  assert.equal(m.combat.attackersOf(v), 1);
  engage(foes[1]);
  const two = chance();
  assert.ok(Math.abs(one - two - COMBAT.outnumbered.def * COMBAT.k) < 1e-9, `${one} -> ${two}`);
  engage(foes[2]);
  const three = chance();
  assert.ok(Math.abs(one - three - Math.min(2, COMBAT.outnumbered.max) * COMBAT.outnumbered.def * COMBAT.k) < 1e-9);
  m.combat.setAttack(foes[1], false); m.combat.setAttack(foes[2], false);
  assert.equal(chance(), one, 'back to one attacker: no bonus');
});
