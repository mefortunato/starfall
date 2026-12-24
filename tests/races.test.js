// Race bodies (shared/races.js, X.7): what keeps one race from winning every even fight. The win rates themselves are measured with
// tools/pair-balance.mjs (minutes); these are the rules behind them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { RACES, RACE_IDS } from '../shared/races.js';
import { UNIT_TIERS } from '../shared/game/units-data.js';

test('no race has more than 15% more or less health than a Terran', () => {
  for (const id of RACE_IDS) assert.ok(Math.abs(RACES[id].hp / RACES.terran.hp - 1) <= 0.15, `${id} ${RACES[id].hp}`);
});

test('regeneration waits longer than the slowest swing takes, so nobody heals between the blows of a duel', () => {
  const slowest = Math.max(...UNIT_TIERS.flatMap((u) => Object.values(u.swings).map((s) => s.interval)));
  for (const id of RACE_IDS) if (RACES[id].regen) assert.ok(RACES[id].regenDelay > slowest, `${id} ${RACES[id].regenDelay} s, slowest swing ${slowest} s`);
});

test('a Lumen regenerates only after the delay', () => {
  const m = new Match({ seed: 6, soldiers: 1 });
  const p = [...m.players.values()].find((q) => q.role === 'soldier');
  p.race = 'lumen';
  while (m.time < MATCH.firstSpawnTime + 3) m.tick(0.05);
  const gain = (ago) => { p.pos = { x: 0, y: m.terrain.heightAt(0, 0) + 0.1, z: 0 }; p.hp = 10; p.lastHurt = m.time - ago; m.tick(0.05); return p.hp - 10; };   // away from the stronghold, which heals too
  assert.equal(gain(RACES.lumen.regenDelay - 0.5), 0);
  assert.ok(gain(RACES.lumen.regenDelay + 0.5) > 0);
});
