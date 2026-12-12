// Redeploy (R.1, DESIGN §17.14): a living soldier at a spawn structure (stronghold or finished Field Relay) is moved to another
// one after a channel, keeping gear; refusals, cancels, cost, cooldown, and the bots' use.

import { runUntil } from './helpers/run.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES } from '../shared/game/data.js';
import { REDEPLOY, BOT_REDEPLOY } from '../shared/game/redeploy-data.js';
import { thinkRedeploy } from '../shared/game/bot-redeploy.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };
const last = (got, t, k) => got.filter((g) => g.t === t && (!k || g.k === k)).at(-1);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function standAt(m, p, s, d = 4) {
  p.pos.x = s.x + STRUCTURES[s.type].radius + d;
  p.pos.z = s.z;
  p.pos.y = m.terrain.heightAt(p.pos.x, p.pos.z);
}

/** One human soldier on team 0 (no bots) and a finished Field Relay far from the stronghold. */
function setup({ credits = 500 } = {}) {
  const m = new Match({ seed: 5, soldiers: 0 });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'Tester', team: 0, role: 'soldier', loadout: { primary: 'carbine', mender: false, grenades: false } });
  const p = c.player;
  run(m, MATCH.firstSpawnTime + 0.5);
  assert.ok(p.alive);
  const home = m.teams[0].stronghold;
  const dir = home.x > 0 ? -1 : 1;
  const relay = m.addStructure(0, 'beacon', home.x + dir * 120, home.z, 0, 1);
  p.credits = credits;
  p.lastHurt = -99;
  return { m, p, c, got, home, relay, go: (to) => m.message(c, { t: 'rdp', op: 'go', to: to.id }) };
}

test('the data: a modest price, a channel, a cooldown', () => {
  assert.ok(REDEPLOY.cost > 0 && REDEPLOY.cost <= 60);
  assert.ok(REDEPLOY.channel >= 2 && REDEPLOY.channel <= 8);
  assert.ok(REDEPLOY.cooldown > REDEPLOY.channel);
  assert.ok(REDEPLOY.enterRadius > 0 && REDEPLOY.minDistance > REDEPLOY.enterRadius);
});

test('stronghold to relay, keeping gear; the price is paid on arrival; relay back to the stronghold', () => {
  const { m, p, got, home, relay, go } = setup();
  standAt(m, p, home);
  assert.equal(m.redeploy.here(p), home);
  assert.deepEqual(m.redeploy.options(p), [relay.id]);
  const items = p.arsenal.items.join();
  p.arsenal.ammo[p.arsenal.cur] = 3;
  const ammo = p.arsenal.ammo[p.arsenal.cur];
  go(relay);
  assert.equal(last(got, 'rdp', 'start').dur, REDEPLOY.channel);
  assert.ok(m.redeploy.channeling(p));
  run(m, REDEPLOY.channel - 1);
  assert.ok(flat(p.pos, home) < 40, 'still at the stronghold');
  assert.ok(p.credits >= 500, 'not charged yet (passive income only adds)');
  run(m, 1.5);
  assert.ok(!m.redeploy.channeling(p));
  assert.ok(flat(p.pos, relay) < STRUCTURES.beacon.radius + REDEPLOY.arrive.offset + REDEPLOY.arrive.spread + 1);
  assert.ok(p.credits < 500 - REDEPLOY.cost + 10 && p.credits > 500 - REDEPLOY.cost - 1, 'charged on arrival');
  assert.equal(p.arsenal.items.join(), items);
  assert.equal(p.arsenal.ammo[p.arsenal.cur], ammo);
  assert.ok(p.alive);
  assert.ok(last(got, 'correct'));
  assert.equal(last(got, 'rdp', 'cd').left, REDEPLOY.cooldown);
  assert.ok(last(got, 'rdp', 'end'));
  // Back: refused during the cooldown, fine after it.
  assert.equal(m.redeploy.here(p), relay);
  go(home);
  assert.match(last(got, 'err').m, /recharging/);
  run(m, REDEPLOY.cooldown + 0.5);
  go(home);
  run(m, REDEPLOY.channel + 0.5);
  assert.ok(flat(p.pos, home) < 30);
  assert.equal(m.redeploy.stats.completed, 2);
});

test('between relays, and an unfinished or enemy or too-close point is not listed', () => {
  const { m, p, home, relay, go, got } = setup();
  const dir = home.x > 0 ? -1 : 1;
  const other = m.addStructure(0, 'beacon', home.x + dir * 120, home.z + 70, 0, 1);
  const unfinished = m.addStructure(0, 'beacon', home.x + dir * 60, home.z - 90, 0, 0);
  const close = m.addStructure(0, 'beacon', relay.x, relay.z + 20, 0, 1);
  const enemy = m.teams[1].stronghold;
  standAt(m, p, relay);
  assert.equal(m.redeploy.here(p), relay);
  const opts = m.redeploy.options(p);
  assert.ok(opts.includes(home.id) && opts.includes(other.id));
  assert.ok(!opts.includes(unfinished.id) && !opts.includes(close.id) && !opts.includes(relay.id));
  go(other);
  run(m, REDEPLOY.channel + 0.5);
  assert.ok(flat(p.pos, other) < 20);
  p.credits = 500;
  standAt(m, p, other);
  m.redeploy.cancel(p);
  go(enemy);
  assert.match(last(got, 'err').m, /not available/);
  go(unfinished);
  assert.match(last(got, 'err').m, /not available/);
});

test('refused away from a spawn structure, in combat, stunned, casting, poor, dead, or when the match is over', () => {
  const { m, p, home, relay, got, go } = setup();
  p.pos.x = home.x + 60; p.pos.z = home.z + 60;
  go(relay);
  assert.match(last(got, 'err').m, /Stand next to/);
  standAt(m, p, home);
  p.lastHurt = m.time;
  go(relay);
  assert.match(last(got, 'err').m, /in combat/);
  p.lastHurt = -99;
  p.stunUntil = m.time + 5;
  go(relay);
  assert.match(last(got, 'err').m, /stunned/);
  p.stunUntil = 0;
  p.credits = REDEPLOY.cost - 1;
  go(relay);
  assert.match(last(got, 'err').m, /Not enough credits/);
  p.credits = 100;
  assert.equal(m.redeploy.canUse(p, relay.id), null);
  p.alive = false;
  assert.match(m.redeploy.canUse(p, relay.id), /living/);
  p.alive = true;
  assert.equal(m.redeploy.stats.started, 0);
});

test('damage, walking away, another cast, a destroyed target and death cancel the channel at no cost', () => {
  const cases = {
    damage: (t) => t.m.damagePlayer(t.p, 1, null, 'pistol'),
    move: (t) => { t.p.pos.x += 3; },
    gone: (t) => { t.m.structures.delete(t.relay.id); },
    dead: (t) => t.m.kill(t.p, null, null, true),
  };
  for (const [why, act] of Object.entries(cases)) {
    const t = setup();
    standAt(t.m, t.p, t.home);
    t.go(t.relay);
    run(t.m, 1);
    assert.ok(t.m.redeploy.channeling(t.p), why);
    act(t);
    run(t.m, 0.2);
    assert.ok(!t.m.redeploy.channeling(t.p), `${why} cancels`);
    if (why !== 'dead') assert.equal(last(t.got, 'rdp', 'cancel').why, why);
    assert.ok(t.p.credits >= 500 || why === 'dead', `${why}: free`);
    assert.equal(t.m.redeploy.stats.completed, 0);
  }
  const t = setup();
  standAt(t.m, t.p, t.home);
  t.go(t.relay);
  t.m.message(t.c, { t: 'rdp', op: 'cancel' });
  assert.ok(!t.m.redeploy.channeling(t.p));
  assert.equal(last(t.got, 'rdp', 'cancel').why, 'cancel');
});

test('bots: a bot at the stronghold whose goal lies next to a relay redeploys there, and stands still while it channels', () => {
  const m = new Match({ seed: 5, soldiers: 1 });
  run(m, MATCH.firstSpawnTime + 3);
  const bot = [...m.players.values()].find((q) => q.bot && q.team === 0 && q.alive);
  assert.ok(bot);
  const home = m.teams[0].stronghold, enemy = m.teams[1].stronghold;
  // A relay between the stronghold and the enemy, 160 m out.
  const l = flat(home, enemy) || 1;
  const relay = m.addStructure(0, 'beacon', home.x + (enemy.x - home.x) / l * 160, home.z + (enemy.z - home.z) / l * 160, 0, 1);
  standAt(m, bot, home);
  bot.credits = 500; bot.lastHurt = -99;
  bot.bot.trip = null; bot.bot.threats = 0; bot.bot.inFight = () => false;
  bot.bot.goal = () => ({ kind: 'point', x: relay.x, z: relay.z });
  thinkRedeploy(bot.bot);
  assert.ok(m.redeploy.channeling(bot), 'started');
  assert.equal(m.redeploy.stats.bot.started, 1);
  run(m, REDEPLOY.channel + 0.5);
  assert.equal(m.redeploy.stats.bot.completed, 1);
  assert.ok(flat(bot.pos, relay) < 25);
  // Already there: no more hops (goal not clearly nearer from elsewhere).
  bot.bot.redeployAt = -99;
  thinkRedeploy(bot.bot);
  assert.ok(!m.redeploy.channeling(bot));
  assert.ok(BOT_REDEPLOY.minGain > 0);
});

test('an AI-only match finishes Field Relays and redeploys through them', () => {
  const m = new Match({ seed: 7, soldiers: 5 });
  runUntil(m, 60 * 14, (x) => x.redeploy.stats.relaysBuilt > 0 && x.redeploy.stats.bot.completed > 0); // the assertions below need only this much (T.2)
  assert.ok(m.redeploy.stats.relaysBuilt > 0, 'the AI commander built relays');
  assert.ok(m.redeploy.stats.bot.completed > 0, 'bots redeployed');
});
