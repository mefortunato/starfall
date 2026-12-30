// Soldiers and ore (DESIGN §17.7): depots set up by soldiers (their own credits, a site to build), bigger ore packs bought at the
// stronghold, and the order to gather (from a commander, or the AI commander), which bots obey.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { STRUCTURES } from '../shared/game/data.js';
import { PACKS, SOLDIER_DEPOT, DEPOT_ID, ECONOMY as E } from '../shared/game/economy-data.js';

const tick = (m, n = 1) => { for (let i = 0; i < n && !m.over; i++) m.tick(0.05); };
const secs = (m, s) => tick(m, Math.ceil(s * 20) + 1);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const put = (m, q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; if (q.vel) q.vel.x = q.vel.z = 0; secs(m, 1); }; // (a second lets the team see the place)

/** A soldier (a person) on team 0 and, if asked, a person commanding it. */
function setup({ commander = false } = {}) {
  const m = new Match({ seed: 5, soldiers: 0, settings: { opening: false } });
  const sent = [];
  const c = m.addClient((msg) => sent.push(msg));
  m.message(c, { t: 'join', name: 'Digger', team: 0 });
  const p = c.player;
  let boss = null;
  if (commander) {
    const b = m.addClient(() => {});
    m.message(b, { t: 'join', name: 'Boss', team: 0, role: 'commander' });
    boss = b.player;
  }
  m.message(c, { t: 'deploy' });
  secs(m, 4);
  assert.ok(p.alive);
  return { m, p, c, boss, sent, home: m.teams[0].stronghold };
}
const farSeam = (m, home) => m.gathering.seams.filter((s) => s.side === 0 && s.kind === 'flank').sort((a, b) => flat(b, home) - flat(a, home))[0];

test('a soldier sets up a depot with their own credits: a site at the seam that becomes a drop-off', () => {
  const { m, p, home } = setup();
  const seam = farSeam(m, home);
  put(m, p, seam.x + 4, seam.z);
  p.credits = 500;
  const flux = m.teams[0].flux;
  assert.ok(m.actions.available(p).includes(DEPOT_ID), 'offered beside an uncovered seam');
  assert.equal(m.soldierDepot.why(p), null);
  assert.equal(m.soldierDepot.place(p), null);
  const s = [...m.structures.values()].find((q) => q.type === 'depot');
  assert.ok(s.site && s.progress === 0, 'a construction site');
  assert.equal(p.credits, 500 - SOLDIER_DEPOT.cost);
  assert.ok(m.teams[0].flux >= flux, 'no team flux spent');
  assert.ok(flat(s, seam) >= Math.min(...SOLDIER_DEPOT.rings) - 0.1, 'clear of the gathering spot');
  assert.ok(flat(s, p.pos) > STRUCTURES.depot.radius, 'not on top of its buyer');
  assert.ok(!m.actions.available(p).includes(DEPOT_ID), 'the seam is covered now');
  s.progress = 1; s.hp = s.maxHp; s.site = false; m.completeStructure(s);
  assert.equal(m.gathering.dropOffAt(0, s.x, s.z), s);
});

test('a soldier depot needs a seam, credits, no drop-off near and one of their own at most', () => {
  const { m, p, home } = setup();
  put(m, p, home.x + 14, home.z);
  p.credits = 500;
  assert.notEqual(m.soldierDepot.why(p), null, 'no seam here');
  const seam = farSeam(m, home);
  put(m, p, seam.x + 4, seam.z);
  p.credits = SOLDIER_DEPOT.cost - 1;
  assert.notEqual(m.soldierDepot.place(p), null, 'too poor');
  p.credits = 500;
  assert.equal(m.soldierDepot.place(p), null);
  const other = m.gathering.seams.filter((s) => s.side === 0 && flat(s, seam) > 80 && flat(s, home) > SOLDIER_DEPOT.cover)[0];
  put(m, p, other.x + 4, other.z);
  assert.notEqual(m.soldierDepot.why(p), null, 'one each');
});

test('the commander removes a soldier depot: no flux for the team, part of the credits back to the buyer', () => {
  for (const finished of [false, true]) {
    const { m, p, boss, home } = setup({ commander: true });
    const seam = farSeam(m, home);
    put(m, p, seam.x + 4, seam.z);
    p.credits = 500;
    assert.equal(m.soldierDepot.place(p), null);
    const s = [...m.structures.values()].find((q) => q.type === 'depot');
    if (finished) { s.progress = 1; s.hp = s.maxHp; s.site = false; m.completeStructure(s); }
    const flux = m.teams[0].flux, credits = p.credits;
    m.onDemolish(boss, { id: s.id });
    assert.equal(m.structures.has(s.id), false);
    assert.equal(m.teams[0].flux, flux);
    assert.equal(p.credits, credits + Math.round(SOLDIER_DEPOT.cost * SOLDIER_DEPOT.refund));
  }
});

test('ore packs: bought at the stronghold services with credits, carry more, kept through death', () => {
  const { m, p, c, home } = setup();
  put(m, p, home.x + STRUCTURES.stronghold.radius + 4, home.z);
  p.credits = 1000;
  m.message(c, { t: 'pack' });
  assert.equal(m.gathering.packOf(p), 0, 'only with the services open');
  m.message(c, { t: 'svc', on: true });
  m.message(c, { t: 'pack' });
  assert.equal(m.gathering.capOf(p), PACKS[0].capacity);
  m.message(c, { t: 'pack' });
  assert.equal(m.gathering.capOf(p), PACKS[1].capacity);
  m.message(c, { t: 'pack' });
  assert.equal(p.credits, 1000 - PACKS[0].cost - PACKS[1].cost, 'no third level');
  m.gathering.setCarry(p, E.carry.capacity);
  assert.equal(m.gathering.full(p), false, 'the old full is no longer full');
  m.gathering.setCarry(p, 999);
  assert.equal(m.gathering.carryOf(p), PACKS[1].capacity);
  assert.equal(m.gathering.full(p), true);
  m.kill?.(p, null);
  assert.equal(m.gathering.capOf(p), PACKS[1].capacity);
});

/** A match of bots with a person commanding team 0. */
function squad() {
  const m = new Match({ seed: 5, soldiers: 3 });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', name: 'Boss', team: 0, role: 'commander' });
  secs(m, 4);
  const bot = [...m.players.values()].find((q) => q.team === 0 && q.bot && q.role === 'soldier');
  m.teams[0].flux = 9000; // rich: nobody gathers unasked
  return { m, c, boss: c.player, bot };
}

test('a commander orders one bot to gather: it goes to a seam even when the team is rich', () => {
  const { m, boss, bot } = squad();
  let r;
  for (let i = 0; i < 10 && !bot.bot.gatherOrder; i++) { r = m.comms.issue(boss, { k: 'gather', to: bot.id }); secs(m, 3); } // a bot may decline
  assert.ok(bot.bot.gatherOrder, `obeyed (${JSON.stringify(r)})`);
  assert.ok(Number.isFinite(m.comms.directOf(bot.id)?.x ?? 0), 'the order marks a seam');
  secs(m, 6);
  assert.ok(bot.bot.gather, 'on a gather job');
});

test('an order to gather at a place sends the bot to the seam there; a later command ends it', () => {
  const { m, boss, bot } = squad();
  const seam = m.gathering.seams.filter((s) => s.side === 0 && m.vision.discovered(0).includes(`seam:${s.id}`)).at(-1); // the second one known
  for (let i = 0; i < 10 && !bot.bot.gatherOrder; i++) { m.comms.issue(boss, { k: 'gather', x: seam.x, z: seam.z, to: bot.id }); secs(m, 3); }
  assert.ok(bot.bot.gatherOrder);
  secs(m, 8);
  assert.equal(bot.bot.gather?.seam.id, seam.id);
  for (let i = 0; i < 10 && bot.bot.gatherOrder; i++) { m.comms.issue(boss, { k: 'retreat', to: bot.id }); secs(m, 7); }
  assert.equal(bot.bot.gatherOrder, null);
});

test('AI-only match: the AI commander orders gathering, bots set up depots and buy packs', () => {
  // Whether a bot sets up a depot at all depends on how the match goes (about two seeds in three), so the seed is one where it does.
  const m = new Match({ seed: 1, soldiers: 5 });
  const done = () => m.soldierDepot.stats.bots > 0 && m.gathering.stats.bot.packs > 0 && m.teams.some((t) => t.ai.stats.gatherOrders > 0);
  while (m.time < 25 * 60 && !m.over && !done()) m.tick(0.05);
  assert.ok(m.teams.some((t) => t.ai.stats.gatherOrders > 0), 'gather orders given');
  assert.ok(m.gathering.stats.bot.packs > 0, 'a bot bought a pack');
  assert.ok(m.soldierDepot.stats.bots > 0, 'a bot set up a depot');
});
