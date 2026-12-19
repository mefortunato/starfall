// Bots and the AI commander on team comms (N.10b): line templates and rate limits, obedience and decline with a seeded
// rng, acks, order mirroring, team isolation, bot calls, and the AI commander's clearcamp / clearnest assignment.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { LINES, LINE_KINDS, LINE_RATE, BOT_COMMS, ORDER_MIRROR } from '../shared/game/comms-lines-data.js';
import { OBEDIENCE } from '../shared/game/comms-data.js';
import { fillLine, pickLine, placeWords, answer, declineReason, cmdGoal } from '../shared/game/bot-comms.js';
import { startParty, partyOf } from '../shared/game/bot-camps.js';
import { mulberry32 } from '../shared/terrain.js';

const run = (m, s) => { for (let i = 0; i < Math.round(s * 20) && !m.over; i++) m.tick(0.05); };
const chats = (got, kind) => got.filter((g) => g.t === 'chat' && (!kind || g.kind === kind));
const fixed = (v) => () => v;

/** A match with `soldiers` bots per team, plus a person on team 0 (soldier or commander) and an observer client on team 1. */
function setup({ soldiers = 4, role = 'soldier', seed = 5 } = {}) {
  const m = new Match({ seed, soldiers, settings: { lanes: false, workers: false } });
  const mk = (team, r, name) => {
    const got = [];
    const c = m.addClient((msg) => got.push(msg));
    m.message(c, { t: 'join', deploy: true, name, team, role: r, loadout: { primary: 'carbine', mender: false, grenades: false } });
    return { c, got, p: c.player };
  };
  const H = mk(0, role, 'Human'), O = mk(1, 'soldier', 'Other');
  run(m, MATCH.firstSpawnTime + 1);
  for (let i = 0; i < 40 && [...m.players.values()].some((q) => q.bot && !q.alive); i++) run(m, 0.5); // bots deploy in turn
  const bots = (team) => [...m.players.values()].filter((q) => q.team === team && q.bot && q.alive);
  return { m, H, O, bots };
}

test('templates: every line has variants, placeholders fill, the pick is deterministic with a seeded rng', () => {
  const lists = Object.entries(LINES).flatMap(([k, v]) => (Array.isArray(v) ? [[k, v]] : Object.entries(v).map(([r, l]) => [`${k}.${r}`, l])));
  for (const [k, list] of lists) {
    assert.ok(list.length >= 2, `${k} has variants`);
    for (const t of list) for (const ph of t.match(/\{(\w+)\}/g) ?? []) assert.ok(['{where}', '{what}', '{name}'].includes(ph), `${k}: ${ph}`);
  }
  assert.equal(fillLine('Pushing the {what} {where}', { what: 'well', where: 'mid left' }), 'Pushing the well mid left');
  assert.equal(fillLine('Need help {where}', {}), 'Need help');
  const a = mulberry32(9), b = mulberry32(9);
  const seqA = Array.from({ length: 8 }, () => pickLine(a, 'camp', { where: 'mid' }));
  const seqB = Array.from({ length: 8 }, () => pickLine(b, 'camp', { where: 'mid' }));
  assert.deepEqual(seqA, seqB);
  assert.ok(new Set(seqA).size > 1, 'variants are used');
  assert.deepEqual(LINE_KINDS, ['callout', 'order', 'ack']);
});

test('place words are team-relative', () => {
  const m = new Match({ seed: 3, soldiers: 0 });
  const [a, b] = m.map.bases;
  assert.equal(placeWords(m, 0, a.x, a.z), 'near our base');
  assert.equal(placeWords(m, 1, a.x, a.z), 'at their base');
  assert.match(placeWords(m, 0, (a.x + b.x) / 2, (a.z + b.z) / 2), /^mid/);
});

test('rate limits: one call-out per bot per perBot s, a team cap; acks skip the per-bot limit', () => {
  const { m, H, O, bots } = setup();
  const [q1, q2, q3, q4] = bots(0);
  const say = m.botComms.say;
  m.botComms.clear(0);
  H.got.length = 0;
  assert.equal(say(0, q1, 'callout', 'one'), true);
  assert.equal(say(0, q1, 'callout', 'two'), false, 'same bot inside perBot');
  assert.equal(say(0, q1, 'ack', 'On it'), true, 'acks skip the per-bot limit');
  assert.equal(say(0, q2, 'callout', 'three'), true);
  assert.equal(say(0, q3, 'callout', 'four'), true);
  assert.equal(say(0, q4, 'callout', 'five'), false, 'team call-out cap');
  const sent = chats(H.got);
  assert.deepEqual(sent.map((c) => c.m), ['one', 'On it', 'three', 'four']);
  assert.equal(sent[0].kind, 'callout');
  assert.equal(sent[1].kind, 'ack');
  assert.equal(sent[0].id, q1.id);
  assert.ok(chats(O.got).every((c) => c.team === 1), 'the other team hears none of it');
  run(m, LINE_RATE.perBot + 0.5);
  assert.equal(say(0, q1, 'callout', 'later'), true);
});

test('obedience with a seeded rng: obey, decline and the reason (hurt, fight, camp)', () => {
  const { m, bots } = setup();
  const q = bots(0)[0], bot = q.bot;
  const rec = { k: 'rally', role: 'player', x: 0, z: 0 };
  assert.equal(answer(bot, rec, fixed(0)).obey, true);
  const no = answer(bot, rec, fixed(0.999));
  assert.equal(no.obey, false);
  assert.equal(no.reason, 'other');
  assert.ok(Math.abs(no.chance - OBEDIENCE.base) < 1e-9, 'base chance for a player command');
  assert.ok(answer(bot, { ...rec, role: 'commander' }, fixed(0.999)).chance > no.chance, 'higher priority, higher chance');
  q.hp = q.maxHp * 0.1;
  const hurt = answer(bot, rec, fixed(0.999));
  assert.equal(hurt.reason, 'hurt');
  assert.ok(hurt.chance < no.chance);
  q.hp = q.maxHp;
  bot.hurtBy = { id: 'p999', at: m.time };
  assert.equal(answer(bot, rec, fixed(0.999)).reason, 'fight');
  bot.hurtBy = null;
  assert.equal(declineReason({ hpFrac: 1, midFight: false, campLocked: true }, 0.3), 'camp');
});

test('a person commands a bot-only team: bots obey or decline with ack lines, the other team hears nothing', () => {
  const { m, H, O, bots } = setup({ soldiers: 5 });
  H.got.length = 0; O.got.length = 0;
  const r = m.comms.issue(H.p, { k: 'rally', x: 40, z: 40 });
  assert.equal(r.ok, true);
  const s = m.botComms.stats;
  assert.equal(s.heard, bots(0).length);
  assert.equal(s.obeyed + s.declined, s.heard);
  assert.ok(s.obeyed >= 1);
  const acks = chats(H.got, 'ack');
  assert.ok(acks.length >= 1 && acks.length <= LINE_RATE.acksPerCommand + LINE_RATE.declinesPerCommand);
  assert.ok(acks.every((c) => c.team === 0 && typeof c.m === 'string' && c.m.length));
  assert.ok(chats(O.got).every((c) => c.team === 1));
  const follower = bots(0).find((q) => q.bot.cmd?.k === 'rally');
  assert.ok(follower);
  const g = follower.bot.goal();
  assert.deepEqual([g.x, g.z, g.cmd], [40, 40, 'rally']);
  // a newer command replaces it (after the lock); the old one is dropped on the next look
  run(m, 6.5);
  m.comms.issue(H.p, { k: 'defend', x: -30, z: 10 });
  run(m, BOT_COMMS.think + 0.1);
  assert.ok(bots(0).every((q) => q.bot.cmd?.k !== 'rally'));
});

test('a direct command is always answered, and declines come with a reason line', () => {
  const { m, H, bots } = setup({ role: 'commander' });
  const q = bots(0)[0];
  q.hp = q.maxHp * 0.1; // hurt: low chance; force a decline with a fight as well
  q.bot.hurtBy = { id: 'p999', at: m.time };
  const before = m.botComms.stats.declined;
  H.got.length = 0;
  // roll until a decline (deterministic sequence)
  for (let i = 0; i < 6 && m.botComms.stats.declined === before; i++) { m.comms.issue(H.p, { k: 'hold', to: q.id }); run(m, 6.2); q.hp = q.maxHp * 0.1; q.bot.hurtBy = { id: 'p999', at: m.time }; }
  assert.ok(m.botComms.stats.declined > before, 'a hurt bot in a fight declines sometimes');
  assert.ok(chats(H.got, 'ack').some((c) => LINES.decline.hurt.includes(c.m)), 'says it is hurt');
});

test('order mirroring: a person commander\'s commands become the team order; the AI commander\'s do not loop', () => {
  const { m, H } = setup({ role: 'commander' });
  m.comms.issue(H.p, { k: 'attack', x: 120, z: -30 });
  assert.equal(m.teams[0].order.kind, ORDER_MIRROR.attack);
  assert.deepEqual([m.teams[0].order.x, m.teams[0].order.z], [120, -30]);
  run(m, 6.1);
  m.comms.issue(H.p, { k: 'rally', x: 10, z: 10 });
  assert.equal(m.teams[0].order.kind, 'move');
  run(m, 6.1);
  m.comms.issue(H.p, { k: 'retreat' });
  const home = m.teams[0].stronghold;
  assert.deepEqual([m.teams[0].order.kind, m.teams[0].order.x, m.teams[0].order.z], ['defend', home.x, home.z]);
  assert.ok(m.botComms.stats.mirrored >= 3);
  // team 1 has the AI commander: it mirrors its own order into a command (role 'ai'), never into team 0
  run(m, 10);
  const a = m.comms.activeOf(1);
  assert.ok(a && a.role === 'ai', 'the AI commander\'s order is a team command');
  assert.equal(m.teams[0].order.kind, 'defend', 'team 0 untouched');
});

test('a person outranks the AI commander in solo play; the AI does not override it', () => {
  const { m, H } = setup();
  run(m, 8);
  assert.equal(m.comms.activeOf(0)?.role, 'ai');
  assert.equal(m.comms.issue(H.p, { k: 'rally', x: 5, z: 5 }).action, 'replace');
  run(m, 20);
  assert.equal(m.comms.activeOf(0).by, H.p.id, 'still the person\'s command');
});

test('bot calls: a hurt bot calls need, a nearby medic comes', () => {
  const { m, bots } = setup({ soldiers: 4 });
  const [a, b] = bots(0);
  b.arsenal.items.push('mender');
  b.pos.x = a.pos.x + 5; b.pos.z = a.pos.z;
  for (const q of bots(0)) if (q !== a && q !== b) { q.pos.x += 300; }
  a.hp = a.maxHp * 0.2;
  a.bot.hurtBy = { id: 'p999', at: m.time };
  const s = m.botComms.stats, calls = s.botCalls;
  run(m, BOT_COMMS.think + 0.1);
  assert.ok(s.botCalls > calls, 'the call went out');
  assert.equal(m.comms.callOf(a.id)?.k, 'need');
  assert.equal(m.comms.activeOf(0)?.k === 'need', false, 'a call never takes the team slot');
  assert.ok(s.heard >= 1);
  if (b.bot.cmd) {
    assert.equal(b.bot.cmd.k, 'need');
    const g = cmdGoal(b.bot);
    assert.ok(Math.hypot(g.x - a.pos.x, g.z - a.pos.z) < 1e-6, 'goes to the caller');
  }
});

test('the AI commander gives its camp soldier clearcamp and its nest soldiers clearnest', () => {
  const { m, bots } = setup({ soldiers: 4, seed: 7 });
  const own = bots(1);
  const camp = m.camps.list().find((c) => c.state === 'alive');
  assert.ok(camp);
  startParty(m, 1, camp, [own[0].id], 'ai');
  const site = m.map.nests.find((n) => n.side === 1) ?? m.map.nests[0];
  const ai = m.teams[1].ai;
  ai.party = { nest: site.id, kind: 'home', x: site.x, z: site.z, members: new Set([own[1].id]), since: m.time };
  run(m, BOT_COMMS.think + 0.1);
  assert.equal(m.comms.directOf(own[0].id)?.k, 'clearcamp');
  assert.equal(m.comms.directOf(own[0].id)?.role, 'ai');
  assert.equal(m.comms.directOf(own[1].id)?.k, 'clearnest');
  const st = m.botComms.stats;
  assert.ok(st.aiAssign.camp >= 1 && st.aiAssign.nest >= 1);
  assert.equal(partyOf(m, 1)?.members.has(own[0].id), true, 'still in its party');
  assert.equal(m.comms.activeOf(1)?.k === 'clearcamp', false, 'direct: the team slot is not used');
});

test('a person\'s clearcamp sends the bot to the camp party', () => {
  const { m, H, bots } = setup({ role: 'commander', seed: 7 });
  const q = bots(0)[0];
  const camp = m.camps.list().find((c) => c.state === 'alive');
  for (let i = 0; i < 8 && partyOf(m, 0)?.members.has(q.id) !== true; i++) { m.comms.issue(H.p, { k: 'clearcamp', x: camp.x, z: camp.z, to: q.id }); run(m, 6.2); }
  assert.equal(partyOf(m, 0)?.camp, camp.id);
  assert.ok(partyOf(m, 0).members.has(q.id));
});
