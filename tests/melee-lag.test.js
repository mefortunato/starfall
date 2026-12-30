// Lag compensation of melee swings and guards (systems/guard.js): what a person with a slow connection saw and did is what counts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { yardOptions } from '../shared/game/systems/duel.js';
import { GUARD } from '../shared/game/guard-data.js';
import { UNIT_TIERS } from '../shared/game/units-data.js';

const U = UNIT_TIERS[0], L = U.swings.light;

/** Two idle soldiers facing each other `gap` apart; `say(p, msg)` sends one of p's messages to the guard system. */
function pair(gap = 2.5) {
  const m = new Match(yardOptions({ seed: 5, level: 1 }));
  while (m.duel.state !== 'fight') m.tick(0.05);
  const [a, b] = [...m.players.values()].sort((p, q) => p.team - q.team);
  for (const p of [a, b]) p.bot.update = function idle() { this.wish.x = this.wish.z = 0; };
  for (const p of [a, b]) { m.guard.clear(p); m.stamina.of(p).v = 100; }
  const { x, z } = m.duel.ring;
  const put = (p, px, yaw) => { p.pos = { x: px, y: m.terrain.heightAt(px, z), z }; p.yaw = yaw; };
  put(a, x, -Math.PI / 2); put(b, x + gap, Math.PI / 2);
  const run = (s) => { for (let i = 0; i < Math.round(s / 0.05); i++) m.tick(0.05); };
  const sys = m.systems.find((s) => s.id === 'guard');
  const say = (p, msg) => sys.messages[msg.t](p, msg);
  run(0.5);                       // some position history
  return { m, a, b, run, say, g: m.guard, lost: (p) => Math.round(p.maxHp - p.hp) };
}
const lag = (rtt, view = 0) => ({ t: 'lag', rtt, view });
const guarded = Math.round(L.dmg * U.guard.share);

test('a guard pressed in time on the defender screen counts, although it arrives after the blow came down', () => {
  const t = pair();
  t.say(t.b, lag(0.2));
  t.g.swing(t.a); t.run(L.windup + 0.05);
  assert.equal(t.lost(t.b), 0, 'held back: their answer may be on the way');
  t.say(t.b, { t: 'guard', on: 1 });          // pressed 0.2 s ago, before the blow
  t.run(0.05);
  assert.equal(t.lost(t.b), guarded);
  assert.equal(t.g.staggered(t.a), true);
});

test('the wait ends after the round trip: with no guard the full blow lands', () => {
  const t = pair();
  t.say(t.b, lag(0.2));
  t.g.swing(t.a); t.run(L.windup + 0.25);
  assert.equal(t.lost(t.b), L.dmg);
});

test('a guard let go again still covers a blow that came down while it was up', () => {
  const t = pair();
  t.say(t.a, lag(0.2)); t.say(t.b, lag(0.1));   // the swinger's lag delays the judging past the release
  t.g.swing(t.a); t.run(L.windup - 0.2);
  t.say(t.b, { t: 'guard', on: 1 }); t.run(0.35);
  t.say(t.b, { t: 'guard', on: 0 });
  assert.equal(t.lost(t.b), 0);
  t.run(0.15);
  assert.equal(t.lost(t.b), guarded);
});

test('a lagging swinger hits what their screen showed when the blade came down', () => {
  const t = pair(), late = pair();
  t.say(t.a, lag(0, 0.2));
  for (const k of [t, late]) { k.g.swing(k.a); k.run(L.windup - 0.1); k.b.pos.x += 3; k.run(0.2); }
  assert.equal(late.lost(late.b), 0, 'without lag they had stepped out');
  assert.equal(t.lost(t.b), L.dmg, 'on a screen 0.2 s behind they were still there');
});

test('a lagging swinger is judged from where they were once their own steps have arrived', () => {
  const t = pair(5);                            // out of reach when the windup ends ...
  t.say(t.a, lag(0.2));
  t.g.swing(t.a); t.run(L.windup + 0.05);
  t.a.pos.x += 2.5;                             // ... and the steps they had already taken come in
  t.run(0.2);
  assert.equal(t.lost(t.b), L.dmg);
});

test('a report is capped, and a tiny round trip counts as none', () => {
  const big = pair();
  big.say(big.b, lag(5, 5));
  big.g.swing(big.a); big.run(L.windup + GUARD.lag.rtt + 0.05);
  assert.equal(big.lost(big.b), L.dmg);
  const tiny = pair();
  tiny.say(tiny.b, lag(0.01)); tiny.say(tiny.a, lag(NaN, -1));
  tiny.g.swing(tiny.a); tiny.run(L.windup + 0.05);
  assert.equal(tiny.lost(tiny.b), L.dmg);
});

test('a guard lowered between the blow and its late judging still counts (a bot lets go on time, whatever the swinger lag)', () => {
  const t = pair();
  t.say(t.a, lag(0.25));
  t.g.swing(t.a); t.run(L.windup - 0.1);
  t.g.raise(t.b); t.run(0.2);
  t.g.lower(t.b); t.run(0.2);
  assert.equal(t.lost(t.b), guarded);
});
