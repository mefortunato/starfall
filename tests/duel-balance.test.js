// Combat pacing and 1v2 balance (B.3, docs/DESIGN.md §16.7): a fast version of tools/duel.mjs. A 1v1 between equals
// with the blade that makes a soldier Vanguard lasts 10 to 30 s, two naive soldiers beat one, and a scripted good player
// can beat two naive ones on fixed seeds.

import test from 'node:test';
import assert from 'node:assert/strict';
import { runDuel, scenario, TTK_CASES } from '../tools/duel.mjs';

test('a 1v1 between equals with the Arc Blade lasts about 10 to 30 s and either side can win', () => {
  const runs = [1, 2, 3, 4, 5, 6, 7, 8].map((s) => runDuel(s, TTK_CASES['arc blade'].map((x) => [x])));
  for (const r of runs) assert.notEqual(r.winner, null, 'someone wins');
  const mean = runs.reduce((a, r) => a + r.fight, 0) / runs.length;
  assert.ok(mean >= 10 && mean <= 30, `mean ${mean.toFixed(1)} s`);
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

