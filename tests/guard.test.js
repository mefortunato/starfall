// Guard and committed swings (DESIGN §17.19 A, M.1): systems/guard.js on the Duel Yard's own match, with two still soldiers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { yardOptions } from '../shared/game/systems/duel.js';
import { WEAPON_SWITCH } from '../shared/game/combat-data.js';
import { GUARD } from '../shared/game/guard-data.js';
import { UNIT_TIERS } from '../shared/game/units-data.js';

const U = UNIT_TIERS[0], L = U.swings.light, H = U.swings.heavy;

/** Two bots that do nothing, `gap` apart and facing each other, the round running. */
function pair(gap = 2.5) {
  const m = new Match(yardOptions({ seed: 5, level: 1 }));
  while (m.duel.state !== 'fight') m.tick(0.05);
  const [a, b] = [...m.players.values()].sort((p, q) => p.team - q.team);
  for (const p of [a, b]) p.bot.update = function idle() { this.wish.x = this.wish.z = 0; };
  for (const p of [a, b]) { m.guard.clear(p); m.stamina.of(p).v = 100; }       // whatever they began in the first tick
  for (const k of Object.keys(m.guard.stats)) m.guard.stats[k] = 0;
  const { x, z } = m.duel.ring;
  const put = (p, px, yaw) => { p.pos = { x: px, y: m.terrain.heightAt(px, z), z }; p.yaw = yaw; };
  put(a, x, -Math.PI / 2); put(b, x + gap, Math.PI / 2);      // a looks along +x, b along -x
  const run = (s) => { for (let i = 0; i < Math.round(s / 0.05); i++) m.tick(0.05); };
  return { m, a, b, run, g: m.guard, lost: (p) => Math.round(p.maxHp - p.hp) };
}

test('a swing lands after its windup, for the full damage, without a roll', () => {
  const { a, b, run, g, lost } = pair();
  assert.equal(g.swing(a), null);
  run(L.windup - 0.1);
  assert.equal(lost(b), 0);
  run(0.15);
  assert.equal(lost(b), L.dmg);
  assert.equal(g.swing(a), 'busy');
  run(L.interval);
  assert.equal(g.swing(a), null);
});

test('a swing lands where people are at the end of the windup: stepping back or aside avoids it', () => {
  const away = pair();
  away.g.swing(away.a); away.b.pos.x += 2; away.run(L.windup + 0.05);
  assert.equal(away.lost(away.b), 0);
  assert.equal(away.g.stats.missed, 1);
  const aside = pair();
  aside.g.swing(aside.a); aside.b.pos.x -= 2.5; aside.b.pos.z += 2.5; aside.run(L.windup + 0.05);
  assert.equal(aside.lost(aside.b), 0);
});

test('a guard raised in time softens the blow, staggers the attacker and leaves time for a certain counter', () => {
  const { a, b, run, g, lost } = pair();
  g.swing(a); run(0.3);
  assert.equal(g.raise(b), null);
  run(0.25);
  assert.equal(lost(b), Math.round(L.dmg * U.guard.share));
  assert.equal(g.staggered(a), true);
  assert.equal(g.swing(a), 'staggered');
  assert.equal(g.raise(a), 'staggered');
  assert.equal(g.swing(b), null, 'the guard lowers itself for the counter');
  run(L.windup + 0.05);
  assert.equal(lost(a), L.dmg);
  assert.ok(U.guard.stagger - L.windup >= 0.3, 'a person needs 0.3 s to see the clash and press');
});

test('a guard held too long softens without a stagger, and none covers the back', () => {
  const old = pair();
  old.g.raise(old.b); old.run(U.guard.fresh); old.g.swing(old.a); old.run(L.windup + 0.05);
  assert.equal(old.lost(old.b), Math.round(L.dmg * U.guard.share));
  assert.equal(old.g.staggered(old.a), false);
  const back = pair();
  back.b.yaw += Math.PI; back.g.swing(back.a); back.run(0.3); back.g.raise(back.b); back.run(0.25);
  assert.equal(back.lost(back.b), L.dmg);
});

test('the guard break beats a guard and loses to a quick swing', () => {
  const { m, a, b, run, g, lost } = pair();
  g.raise(b); run(0.2);
  assert.equal(m.actions.use(a, 'melee.stagger', `p${b.id}`), null);
  run(H.windup + 0.05);
  assert.equal(lost(b), H.dmg);
  assert.equal(g.staggered(b), true);
  assert.equal(g.of(b).guardAt, null);
  const race = pair();
  race.g.swing(race.a, 'heavy'); race.run(0.1); race.g.swing(race.b); race.run(H.windup + 0.05);
  assert.equal(race.lost(race.a), L.dmg);
  assert.equal(race.lost(race.b), 0, 'the slow blow never lands');
  assert.equal(race.g.stats.stopped, 1);
});

test('two swings that land together both count, whoever is listed first', () => {
  const { m, a, b, run, g } = pair();
  a.hp = b.hp = 5;
  g.swing(a); g.swing(b); run(L.windup + 0.1);
  assert.equal(a.alive || b.alive, false);
  assert.deepEqual(m.duel.log.map((r) => r.winner), [null]);
});

test('a guard costs stamina, stops the feet, and falls when the stamina is gone', () => {
  const { m, b, run, g } = pair();
  const base = m.statsOf(b).speed, pace = () => Math.round(m.statsOf(b).speed / base * 1000) / 1000;
  g.raise(b); run(0.5);
  assert.equal(pace(), GUARD.speed.guard);
  assert.ok(m.stamina.of(b).v < 100 - GUARD.stamina.raise);
  run(100 / GUARD.stamina.drain);
  assert.equal(g.of(b).guardAt, null);
  assert.notEqual(g.raise(b), null);
  assert.equal(pace(), 1);
});

test('a guard halves shots from the front only, and drawing it puts the blade in hand', () => {
  const { m, a, b, run, g } = pair(6);
  b.arsenal.cur = 'pistol';
  assert.equal(g.raise(b), 'drawing');
  assert.equal(b.arsenal.cur, U.weapon);
  run(WEAPON_SWITCH.time);
  assert.equal(g.raise(b), null);
  run(0.1);
  const front = m.damagePlayer(b, 20, a, 'pistol');
  b.yaw += Math.PI;
  assert.ok(Math.abs(m.damagePlayer(b, 20, a, 'pistol') * GUARD.ranged - front) < 1e-9);
});

test('a Lunge arrives, then swings with a windup like any other', () => {
  const { m, a, b, run, g, lost } = pair(9);
  assert.equal(m.actions.use(a, 'melee.dash', `p${b.id}`), null);
  assert.ok(b.pos.x - a.pos.x < L.reach);
  assert.equal(lost(b), 0);
  run(0.3); g.raise(b); run(0.25);
  assert.equal(g.staggered(a), true, 'so it can be guarded');
});

test('`guard: false` turns it off: no match.guard, melee rolls to hit', () => {
  assert.equal(new Match({ seed: 5, soldiers: 1, settings: { guard: false } }).guard, undefined);
  assert.ok(new Match({ seed: 5, soldiers: 1 }).guard);
});
