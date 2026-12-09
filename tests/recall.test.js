// The Recall Beacon (N.9, DESIGN §17.9): buying (tech, credits, one charge, lost on death), the channel and its arrival,
// refusal in combat, the Lumen Herald exception, what cancels it, the action message and the bots' use.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES } from '../shared/game/data.js';
import { makeArsenal } from '../shared/game/arsenal.js';
import { RECALL, RECALL_ID } from '../shared/game/recall-data.js';
import { combatException, channelFor, damageBreaks } from '../shared/game/recall.js';
import { BOT_RECALL } from '../shared/game/bots-roles-data.js';
import { thinkRecall } from '../shared/game/bot-roles.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };
const last = (got, t, k) => got.filter((g) => g.t === t && (!k || g.k === k)).at(-1);

function place(m, p, d) {
  const s = m.teams[p.team].stronghold;
  p.pos.x = s.x + STRUCTURES.stronghold.radius + d;
  p.pos.z = s.z;
  p.pos.y = m.terrain.heightAt(p.pos.x, p.pos.z);
}
const homeDist = (m, p) => { const s = m.teams[p.team].stronghold; return Math.hypot(p.pos.x - s.x, p.pos.z - s.z) - STRUCTURES.stronghold.radius; };

/** One human soldier on team 0 (no bots), spawned, with the Nano Lab and credits. */
function setup({ nanolab = true, credits = 1000, race, prof } = {}) {
  // N.6c: this test assumes structures build themselves and a bare start (construction 'auto'); sites have their own tests in construction.test.js
  const m = new Match({ settings: { construction: 'auto' }, seed: 5, soldiers: 0 });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'Tester', team: 0, role: 'soldier', loadout: { primary: 'carbine', mender: false, grenades: false } });
  const p = c.player;
  if (nanolab) m.teams[0].tech.add('nanolab');
  run(m, MATCH.firstSpawnTime + 0.5);
  assert.ok(p.alive);
  if (race) p.race = race;
  if (prof) p.prof = prof;
  p.credits = credits;
  return { m, p, c, got, away: (d = 120) => place(m, p, d) };
}

/** A beacon in the pack: bought at the stronghold, then walked 120 m away. */
function armed(opts) {
  const t = setup(opts);
  t.away(3);
  t.m.message(t.c, { t: 'recall', op: 'want', on: true });
  assert.equal(t.m.recall.n(t.p), 1, 'bought');
  t.away();
  return t;
}
const use = (t) => t.m.actions.use(t.p, RECALL_ID);
const hit = (m, p, dmg) => m.damagePlayer(p, dmg, null, 'pistol');

test('the data: expensive, Nano Lab tier, one exception pair', () => {
  assert.ok(RECALL.cost >= 160 && RECALL.cost <= 200);
  assert.deepEqual(RECALL.req, ['nanolab']);
  assert.equal(RECALL.channel, 6);
  assert.deepEqual(RECALL.combatPairs, ['lumen.herald']);
  assert.ok(combatException({ race: 'lumen', prof: 'herald' }));
  assert.ok(!combatException({ race: 'terran', prof: 'herald' }));
  assert.ok(!combatException({ race: 'lumen', prof: 'sentinel' }));
  assert.equal(channelFor({ race: 'terran', prof: 'x' }), RECALL.channel);
  assert.equal(channelFor({ race: 'lumen', prof: 'herald' }), 9);
  assert.ok(!damageBreaks({ race: 'lumen', prof: 'herald' }, 5));
  assert.ok(damageBreaks({ race: 'lumen', prof: 'herald' }, 50));
  assert.ok(damageBreaks({ race: 'terran', prof: 'x' }, 1));
});

test('buying: needs the Nano Lab and the credits, one charge, refund at the stronghold', () => {
  const a = setup({ nanolab: false });
  a.away(3);
  a.m.message(a.c, { t: 'recall', op: 'want', on: true });
  assert.equal(a.m.recall.n(a.p), 0);
  assert.match(last(a.got, 'err').m, /Nanotech Lab/);
  assert.equal(a.p.credits, 1000);

  const b = setup({ credits: RECALL.cost - 1 });
  b.away(3);
  b.m.message(b.c, { t: 'recall', op: 'want', on: true });
  assert.equal(b.m.recall.n(b.p), 0);
  assert.match(last(b.got, 'err').m, /Not enough credits/);

  const t = setup();
  t.away(3);
  t.m.message(t.c, { t: 'recall', op: 'want', on: true });
  assert.equal(t.m.recall.n(t.p), 1);
  assert.equal(t.p.credits, 1000 - RECALL.cost);
  assert.deepEqual(last(t.got, 'recall', 'state'), { t: 'recall', k: 'state', want: true, n: 1 });
  assert.equal(t.m.recall.buy(t.p), 'You already carry a Recall Beacon');
  t.m.message(t.c, { t: 'recall', op: 'want', on: false });
  assert.equal(t.m.recall.n(t.p), 0);
  assert.equal(t.p.credits, 1000 - RECALL.cost + Math.round(RECALL.cost * RECALL.refundRate));

  const far = setup();
  far.away(80);
  far.m.message(far.c, { t: 'recall', op: 'want', on: true });
  assert.equal(far.m.recall.n(far.p), 0, 'not away from the stronghold');
  assert.match(last(far.got, 'err').m, /stronghold/);
});

test('a want set while alive is bought again at the next spawn; death loses the charge', () => {
  const t = armed();
  t.m.kill(t.p, null, null);
  assert.equal(t.m.recall.n(t.p), 0, 'one charge per life');
  t.p.credits = 500;
  t.p.respawnAt = t.m.time + 0.1;
  run(t.m, 1);
  t.m.message(t.c, { t: 'deploy' });
  run(t.m, 3);
  assert.ok(t.p.alive);
  assert.equal(t.m.recall.n(t.p), 1, 'wanted, so bought again');
  assert.ok(t.p.credits < 500 - RECALL.cost + 60);
});

test('the channel completes and returns the soldier to the right stronghold, consuming the charge', () => {
  const t = armed();
  const s = t.m.teams[0].stronghold;
  assert.equal(use(t), null);
  assert.ok(t.m.recall.channeling(t.p));
  const cast = last(t.got, 'cast');
  assert.equal(cast.id, RECALL_ID);
  assert.ok(Math.abs(cast.until - (t.m.time + RECALL.channel)) < 0.2);
  run(t.m, RECALL.channel - 0.5);
  assert.ok(homeDist(t.m, t.p) > 100, 'still away');
  run(t.m, 1);
  assert.ok(!t.m.recall.channeling(t.p));
  const d = homeDist(t.m, t.p);
  assert.ok(d > 0 && d < 20, `arrived beside the stronghold (${d})`);
  const e = t.m.teams[1].stronghold;
  assert.ok(Math.hypot(t.p.pos.x - s.x, t.p.pos.z - s.z) < Math.hypot(t.p.pos.x - e.x, t.p.pos.z - e.z), 'our own, not the enemy stronghold');
  assert.equal(t.m.recall.n(t.p), 0, 'consumed once');
  assert.ok(last(t.got, 'correct'));
  assert.equal(last(t.got, 'cast').until, null);
  assert.equal(t.m.recall.stats.completed, 1);
  assert.ok(last(t.got, 'recall', 'end'));
  assert.ok(use(t) !== null, 'nothing left to use');
  // Used up: the state says not wanted and not carried, so the loadout entry shows empty and one click buys a new one.
  assert.deepEqual(last(t.got, 'recall', 'state'), { t: 'recall', k: 'state', want: false, n: 0 });
  t.m.message(t.c, { t: 'recall', op: 'want', on: true });
  assert.equal(t.m.recall.n(t.p), 1, 'back at the stronghold, one click buys a new one');
  assert.deepEqual(last(t.got, 'recall', 'state'), { t: 'recall', k: 'state', want: true, n: 1 });
});

test('refused in combat with a clear message, allowed again once the window passes', () => {
  const t = armed();
  hit(t.m, t.p, 5);
  const err = use(t);
  assert.match(err, /in combat: wait \d+ s/);
  assert.equal(t.m.recall.n(t.p), 1, 'a refusal keeps the charge');
  assert.ok(!t.m.recall.channeling(t.p));
  run(t.m, RECALL.combatWindow + 0.5);
  assert.equal(use(t), null);
  assert.equal(t.m.recall.stats.refused, 1);
});

test('refused while engaged on a fighting target, and after dealing damage', () => {
  const t = armed();
  const e = t.m.addPlayer({ name: 'Foe', race: 'terran', team: 1, bot: null, role: 'soldier' });
  e.alive = true; e.hp = e.maxHp = 100; e.arsenal = makeArsenal({ primary: null });
  e.pos = { x: t.p.pos.x + 10, y: t.p.pos.y, z: t.p.pos.z }; e.vel = { x: 0, y: 0, z: 0 };
  t.m.combat.engage(t.p, `p${e.id}`);
  assert.match(use(t), /in combat/);
  t.m.combat.disengage(t.p);
  assert.equal(t.m.recall.canUse(t.p), null);
  t.m.damagePlayer(e, 3, t.p, 'pistol'); // we hurt somebody
  assert.match(t.m.recall.canUse(t.p), /in combat/);
});

test('refused while stunned, near home, with no charge, and when dead', () => {
  const t = armed();
  t.p.stunUntil = t.m.time + 3;
  assert.match(use(t), /stunned/);
  t.p.stunUntil = 0;
  t.away(5);
  assert.match(use(t), /already close/);
  const n = setup();
  assert.match(n.m.recall.canUse(n.p), /not carrying/);
  const d = armed();
  d.m.kill(d.p, null, null);
  assert.match(d.m.recall.canUse(d.p), /living soldiers/);
});

test('the Lumen Herald may recall in combat: nine seconds, small hits do not cancel it', () => {
  const t = armed({ race: 'lumen', prof: 'herald' });
  hit(t.m, t.p, 20);
  assert.equal(use(t), null, 'in combat and allowed');
  assert.equal(t.m.recall.stats.combatUses, 1);
  const cast = last(t.got, 'cast');
  assert.ok(Math.abs(cast.until - (t.m.time + 9)) < 0.2);
  run(t.m, 1);
  hit(t.m, t.p, 3);
  assert.ok(t.m.recall.channeling(t.p), 'a small hit is ignored');
  run(t.m, 1);
  hit(t.m, t.p, 40);
  assert.ok(!t.m.recall.channeling(t.p), 'a big hit cancels');
  assert.equal(t.m.recall.n(t.p), 1);
  assert.equal(use(t), null, 'and it can start again at once');
  run(t.m, 9.2);
  assert.ok(homeDist(t.m, t.p) < 20, 'arrived when left alone');
});

test('any other pairing is refused in combat (same race, other profession; same profession, other race)', () => {
  for (const [race, prof] of [['lumen', 'sentinel'], ['terran', 'herald']]) {
    const t = armed({ race, prof });
    hit(t.m, t.p, 5);
    assert.match(use(t), /in combat/, `${race}.${prof}`);
  }
});

test('damage cancels the channel and keeps the charge; a cancelled channel can start again', () => {
  const t = armed();
  use(t);
  run(t.m, 2);
  hit(t.m, t.p, 1);
  assert.ok(!t.m.recall.channeling(t.p));
  assert.equal(t.m.recall.n(t.p), 1);
  const c = last(t.got, 'cast');
  assert.equal(c.until, null);
  assert.equal(c.why, 'damage');
  assert.ok(last(t.got, 'recall', 'cancel'));
  assert.match(last(t.got, 'note').m, /interrupted/);
  assert.match(use(t), /in combat/, 'the hit put us in combat');
  run(t.m, RECALL.combatWindow + 0.5);
  assert.equal(use(t), null);
});

test('moving does not cancel by default; with cancelOnMove it does', () => {
  const t = armed();
  use(t);
  run(t.m, 1);
  t.p.pos.x += 8;
  run(t.m, 0.2);
  assert.ok(t.m.recall.channeling(t.p));
  t.m.recall.cancel(t.p);
  RECALL.cancelOnMove = true;
  try {
    use(t);
    run(t.m, 0.2);
    t.p.pos.x += 8;
    run(t.m, 0.2);
    assert.ok(!t.m.recall.channeling(t.p));
    assert.equal(last(t.got, 'cast').why, 'move');
  } finally { RECALL.cancelOnMove = false; }
});

test('a stun, the action pressed again, another cast and death all end the channel without arrival', () => {
  let t = armed();
  use(t); t.p.stunUntil = t.m.time + 2; run(t.m, 0.1);
  assert.ok(!t.m.recall.channeling(t.p)); assert.equal(last(t.got, 'cast').why, 'stun');

  t = armed();
  use(t);
  assert.equal(use(t), null, 'pressing again cancels');
  assert.ok(!t.m.recall.channeling(t.p)); assert.equal(last(t.got, 'cast').why, 'cancel');
  assert.equal(t.m.recall.n(t.p), 1);

  t = armed();
  use(t);
  t.m.actions.register({ id: 'test.cast', cast: 2, gcd: false }, () => {});
  t.m.actions.provide(() => ['test.cast']);
  assert.equal(t.m.actions.use(t.p, 'test.cast'), null);
  run(t.m, 0.1);
  assert.ok(!t.m.recall.channeling(t.p));
  assert.equal(t.m.recall.n(t.p), 1);

  t = armed();
  use(t); t.m.kill(t.p, null, null);
  assert.ok(!t.m.recall.channeling(t.p)); assert.equal(t.m.recall.n(t.p), 0);
});

test('the action is listed while carrying and goes away after use; errors reach the client as err', () => {
  const t = armed();
  run(t.m, 0.2);
  assert.ok(last(t.got, 'actions').list.some((a) => a.id === RECALL_ID));
  hit(t.m, t.p, 5);
  t.m.message(t.c, { t: 'action', id: RECALL_ID });
  assert.match(last(t.got, 'err').m, /in combat/);
  run(t.m, RECALL.combatWindow + 0.5);
  t.m.message(t.c, { t: 'action', id: RECALL_ID });
  run(t.m, RECALL.channel + 0.3);
  assert.ok(homeDist(t.m, t.p) < 20);
  assert.ok(!last(t.got, 'actions').list.some((a) => a.id === RECALL_ID));
});

test('the stronghold gone: a running channel fails without consuming, and use is refused', () => {
  const t = armed();
  use(t);
  t.m.teams[0].stronghold.hp = 0;
  run(t.m, 0.1);
  run(t.m, RECALL.channel);
  assert.ok(!t.m.recall.channeling(t.p));
  assert.equal(t.m.recall.n(t.p), 1);
  assert.match(use(t), /stronghold is gone/);
});

test('bots: buy at spawn with spare budget (not without); use it when far, hurt and out of combat; not in combat', () => {
  // N.6c: this test assumes structures build themselves and a bare start (construction 'auto'); sites have their own tests in construction.test.js
  const m = new Match({ settings: { construction: 'auto' }, seed: 9, soldiers: 1, skill: 0.5 });
  m.teams[0].tech.add('nanolab');
  const bot = [...m.players.values()].find((q) => q.bot && q.team === 0);
  run(m, 8);
  assert.ok(bot.alive);
  m.kill(bot, null, null);
  bot.credits = RECALL.cost + BOT_RECALL.buy.reserve + 400;
  bot.respawnAt = m.time;
  run(m, 3);
  assert.ok(bot.alive);
  assert.equal(m.recall.n(bot), 1, 'a bot with spare credits buys it');

  place(m, bot, 200);
  bot.hp = bot.maxHp * 0.3;
  bot.lastHurt = -1e9;
  bot.bot.tid = null;
  bot.bot.threats = 0;
  bot.bot.recallAt = -1e9;
  bot.bot.enemiesNear = () => [];
  // In combat: it holds back.
  bot.lastHurt = m.time;
  thinkRecall(bot.bot);
  assert.ok(!m.recall.channeling(bot), 'not in combat');
  bot.lastHurt = -1e9;
  bot.bot.recallAt = -1e9;
  thinkRecall(bot.bot);
  assert.ok(m.recall.channeling(bot), 'used it');
  assert.equal(m.recall.stats.bot.started, 1);
  bot.bot.enemiesNear = () => [];
  bot.hp = bot.maxHp;
  for (let i = 0; i < (RECALL.channel + 0.3) * 20; i++) { bot.lastHurt = -1e9; m.tick(0.05); if (!m.recall.channeling(bot)) break; }
  assert.ok(homeDist(m, bot) < 25, 'the bot is home');

  // A poor bot does not buy.
  m.kill(bot, null, null);
  bot.credits = RECALL.cost;
  bot.respawnAt = m.time;
  run(m, 3);
  assert.equal(m.recall.n(bot), 0, 'no luxury without spare budget');
});
