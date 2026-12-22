// The Duel Yard (DESIGN §17.19, M.1): rounds, the ring, a person's seat, and five levels that are really different.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { yardOptions } from '../shared/game/systems/duel.js';
import { DUEL_LEVELS, YARD } from '../shared/game/duel-data.js';
import { runYard } from '../tools/duel-yard.mjs';

function person(level = 1) {
  const m = new Match(yardOptions({ seed: 9, level })), got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', name: 'Tester', race: 'graven', team: 0, role: 'soldier' });
  const run = (until, limit = 60) => { for (let i = 0; i < limit * 20 && !until(); i++) m.tick(0.05); assert.ok(until(), 'timed out'); };
  return { m, c, got, run, me: c.player, foe: () => [...m.players.values()].find((p) => p !== c.player) };
}

test('a person fights one bot: both start on their marks with even health, and nobody swings in the countdown', () => {
  const { m, got, run, me, foe } = person();
  run(() => m.duel.state === 'ready');
  assert.equal(m.players.size, 2);
  assert.equal(me.hp, foe().hp);
  assert.deepEqual(me.arsenal.items, ['blade', 'pistol']);
  for (const p of [me, foe()]) assert.ok(Math.abs(Math.hypot(p.pos.x - m.duel.ring.x, p.pos.z - m.duel.ring.z) - YARD.start) < 1);
  assert.equal(m.guard.swing(me), 'frozen');
  run(() => m.duel.state === 'fight');
  assert.equal(m.guard.swing(me), null);
  const w = got.find((x) => x.t === 'welcome');
  assert.equal(w.sys.duel.levels.length, 5);
  assert.equal(w.sys.guard.on, 1);
});

test('rounds follow each other without a deploy screen, and score, streak and level changes are kept', () => {
  const { m, c, got, run, me, foe } = person();
  for (let n = 1; n <= 2; n++) {
    run(() => m.duel.state === 'fight');
    m.kill(foe(), me, 'blade');
    run(() => m.duel.rounds === n);
  }
  assert.deepEqual(m.duel.wins, [2, 0]);
  assert.equal(m.duel.streak, 2);
  run(() => m.duel.state === 'fight');
  m.kill(me, foe(), 'blade');
  run(() => m.duel.state === 'fight' && m.duel.rounds === 3, 8);
  assert.equal(me.alive && me.hp === me.maxHp, true);
  assert.deepEqual([m.duel.wins, m.duel.streak], [[2, 1], 0]);
  m.message(c, { t: 'duellevel', n: 4 });
  assert.deepEqual([m.duel.level(1), m.duel.wins, m.duel.state], [4, [0, 0], 'ready']);
  assert.equal(foe().bot.L, DUEL_LEVELS[3]);
  m.message(c, { t: 'duellevel', n: 'x' });
  assert.equal(m.duel.level(1), YARD.defaultLevel);
  assert.ok(got.some((x) => x.t === 'duel' && x.k === 'over' && x.winner === 1));
});

test('nobody leaves the ring', () => {
  const m = new Match(yardOptions({ seed: 3, levels: [4, 4] }));
  let far = 0;
  for (let i = 0; i < 20 * 120; i++) { m.tick(0.05); if (m.duel.state !== 'wait') for (const p of m.players.values()) if (p.alive) far = Math.max(far, Math.hypot(p.pos.x - m.duel.ring.x, p.pos.z - m.duel.ring.z)); }
  assert.ok(m.duel.rounds >= 3);
  assert.ok(far <= YARD.radius + 0.5, `${far}`);
});

test('duels have the length of the plan and each level beats the one below; the guard is used', () => {
  for (const levels of [[2, 1], [3, 2], [4, 3], [5, 3]]) {
    const r = runYard({ levels, rounds: 40, seed: 2 });
    assert.equal(r.rounds, 40, `${levels}: duels end`);
    assert.ok(r.wins[0] > r.wins[1], `${levels}: ${r.wins}`);
    assert.ok(r.median > 9 && r.median < 22, `${levels}: ${r.median} s`);
    assert.ok(r.stats.fresh > 10, `${levels}: guards ${r.stats.fresh}`);
  }
});

test('the same seed gives the same duels', () => {
  const run = () => runYard({ levels: [3, 3], rounds: 5, seed: 4 });
  assert.deepEqual(run(), run());
});
