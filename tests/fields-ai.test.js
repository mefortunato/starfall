// The AI commander and Control Fields (P3.6, DESIGN §8): field scores (type, majority, all, bounty, distance, threat), the next window
// predicted from public data, the staged wave that arrives as a window opens, strikes and surges at the field, the field guard, the pad
// spending rules (live cap, per-hold budget, pause after a loss, not under attack), the boosted bot share, and the fog (only what the
// team saw counts).

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { FIELD_PLAN as P, OUTPOSTS as O, WINDOWS as W } from '../shared/game/fields-data.js';
import { FIELD_AI as A } from '../shared/game/bots-roles-data.js';
import { planFields } from '../shared/game/bot-fields.js';
import {
  fieldScore, predictNext, stagePoint, fieldThink, fieldOrders, fieldIntel, padBuildBlocked, fieldStats, fieldWaveDue,
} from '../shared/game/commander-fields.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };
const ctx = (o = {}) => ({ held: [0, 0], total: 3, dom: [0, 0], base: { x: 0, z: 0 }, foes: 0, turrets: 0, inZone: 0, ...o });
const fv = (o = {}) => ({ n: 0, type: 'flux', x: 0, z: 0, radius: 20, owner: -1, since: 0, last: -1e9, win: null, counts: [0, 0], ...o });

/** An AI-only match with 5 fields on seed 7, the given soldiers per team, at the end of the first spawn. */
function aiMatch({ soldiers = 4, seed = 7 } = {}) {
  const m = new Match({ seed, soldiers, skill: 0.5, systems: SYSTEMS, settings: { fields: 5 } });
  m.vision.discoverAll(); // these tests are about the field plans, not about exploring
  run(m, MATCH.firstSpawnTime + 2.1); // every bot is in: the first spawns spread over 2 s (match.js addBot)
  return m;
}
const put = (m, p, x, z) => { p.pos.x = x; p.pos.z = z; p.pos.y = m.terrain.heightAt(x, z); };

test('the data: numbers live in fields-data.js, every field type has a value, pad rules are set', () => {
  for (const t of ['flux', 'forward', 'salvage', 'hive', 'uplink']) assert.ok(P.value[t] > 0, t);
  assert.ok(P.commit > 0 && P.boost > 0 && P.commitShare <= 1 && P.stage > 0 && P.pace > 0);
  assert.ok(O.ai.maxLive >= O.ai.perField && O.ai.perHold >= O.ai.perField && O.ai.rebuildDelay > 0);
  assert.ok(P.guard.size >= 1 && P.guard.sizeMax >= P.guard.size);
});

test('fieldScore: type value, majority and all-fields bonuses, the bounty, distance and remembered enemies', () => {
  const plain = fieldScore(fv({ type: 'hive' }), 0, ctx({ held: [1, 0] })).score;
  assert.ok(fieldScore(fv({ type: 'flux' }), 0, ctx({ held: [1, 0] })).score > plain, 'flux is worth more than hive');
  // Holding 1 of 3: a second one is the majority.
  const maj = fieldScore(fv(), 0, ctx({ held: [1, 0] })).score, none = fieldScore(fv(), 0, ctx({ held: [0, 0] })).score;
  assert.ok(Math.abs(maj - (P.value.flux + P.majority)) < 1e-9);
  assert.ok(Math.abs(none - (P.value.flux + P.none)) < 1e-9, 'a first field');
  // Holding 2 of 3: the last one strips the enemy's Bulwark (all) and no new majority.
  assert.ok(Math.abs(fieldScore(fv({ owner: 1 }), 0, ctx({ held: [2, 1] })).score - (P.value.flux + P.all)) < 1e-9);
  // The enemy holds 2 of 3: taking one breaks its majority; ahead in dominance: a bounty.
  const brk = fieldScore(fv({ owner: 1 }), 0, ctx({ held: [1, 2], dom: [0, 50] })).score;
  assert.ok(Math.abs(brk - (P.value.flux + P.majority + P.breakMajority + P.bounty)) < 1e-9);
  // Farther and guarded is worth less.
  assert.ok(fieldScore(fv({ x: 300 }), 0, ctx({ held: [1, 0] })).score < maj);
  assert.ok(fieldScore(fv(), 0, ctx({ held: [1, 0], foes: 3, turrets: 2 })).score < maj);
  assert.equal(fieldScore(fv(), 0, ctx()).stance, 'attack');
});

test('fieldScore: a held field is defended; a quiet one scores low, one under threat or the majority keeper high', () => {
  const calm = fieldScore(fv({ owner: 0 }), 0, ctx({ held: [1, 1] }));
  assert.equal(calm.stance, 'defend');
  assert.ok(Math.abs(calm.score - P.value.flux * P.defendCalm) < 1e-9);
  const threat = fieldScore(fv({ owner: 0 }), 0, ctx({ held: [1, 1], foes: 2, inZone: 1 }));
  assert.ok(threat.score > calm.score && threat.score >= P.commit, `${threat.score}`);
  const keeper = fieldScore(fv({ owner: 0 }), 0, ctx({ held: [2, 1], foes: 1 }));
  assert.ok(keeper.score > fieldScore(fv({ owner: 0 }), 0, ctx({ held: [1, 1], foes: 1 })).score, 'losing it would cost the majority');
});

test('predictNext: every free field for the opening window; then the oldest last window, held longest; ties stay open', () => {
  const vs = [fv({ n: 0, last: 180, since: 200 }), fv({ n: 1, last: 180, since: 0 }), fv({ n: 2, last: 360, since: 0 }), fv({ n: 3, last: 180, since: 0, win: { state: 'open' } })];
  assert.deepEqual(predictNext(vs, { kind: 'opening' }).map((v) => v.n), [0, 1, 2]);
  assert.deepEqual(predictNext(vs, { kind: 'field' }).map((v) => v.n), [1]);
  vs[0].since = 0;
  assert.deepEqual(predictNext(vs, { kind: 'field' }).map((v) => v.n), [0, 1], 'a tie the seed breaks');
  assert.deepEqual(predictNext(vs, null), []);
});

test('the prediction matches the field the schedule opens (AI-only match)', () => {
  const m = aiMatch({ soldiers: 2 });
  while (m.time < W.openingAt + W.every - W.announce - 1) m.tick(0.05);
  const nx = m.fields.nextWindow();
  const guess = predictNext(m.fields.list(), nx).map((v) => v.n);
  while (!m.fields.nextWindow().announced || m.fields.windows().length === 0) m.tick(0.05);
  const opened = m.fields.windows().map((v) => v.n);
  assert.equal(opened.length, 1);
  assert.ok(guess.includes(opened[0]), `predicted ${guess}, opened ${opened}`);
});

test('stagePoint: short of the field toward the own base', () => {
  const s = stagePoint({ x: 100, z: 0 }, { x: 0, z: 0 });
  assert.ok(Math.abs(s.x - (100 - P.stage)) < 1e-9 && Math.abs(s.z) < 1e-9);
  const near = stagePoint({ x: 10, z: 0 }, { x: 0, z: 0 });
  assert.deepEqual(near, { x: 0, z: 0 }, 'never past the base');
});

test('a committed op: the wave stages before the window opens, attacks into the zone once it is open, and no party starts meanwhile', () => {
  const m = aiMatch();
  const ai = m.teams[0].ai;
  // Team 0 holds one of 5 fields, so a second one is not yet a majority; make the next window's field worth committing to.
  m.fields.capture(3, 0);
  m.fields.capture(4, 0);
  const t0 = W.openingAt - 20;
  while (m.time < t0) m.tick(0.05);
  fieldThink(ai);
  const op = ai.fieldOp;
  assert.ok(op, 'an op for the opening window');
  assert.equal(op.stance, 'attack');
  assert.ok(op.commit, `score ${op.score}`);
  assert.ok(fieldWaveDue(ai), 'the wave is due 20 s before the opening');
  const v = m.fields.get(op.n);
  assert.ok(fieldOrders(ai));
  const ord = m.teams[0].order, st = stagePoint(v, ai.base);
  assert.equal(ord.kind, 'move');
  assert.ok(Math.hypot(ord.x - st.x, ord.z - st.z) < 1);
  assert.equal(ai.party, null);
  while (m.time < W.openingAt + 1) m.tick(0.05);
  fieldThink(ai);
  assert.ok(fieldOrders(ai));
  assert.equal(m.teams[0].order.kind, 'attack');
  assert.ok(Math.hypot(m.teams[0].order.x - v.x, m.teams[0].order.z - v.z) < 1);
  assert.ok(fieldStats(ai).commits >= 1);
});

test('a low op does not take the wave, and the Hive Surge ends field planning', () => {
  const m = aiMatch();
  const ai = m.teams[0].ai;
  while (m.time < W.openingAt - 20) m.tick(0.05);
  const save = P.commit;
  P.commit = 99;
  try {
    fieldThink(ai);
    assert.ok(ai.fieldOp && !ai.fieldOp.commit);
    assert.equal(fieldOrders(ai), false);
  } finally { P.commit = save; }
  // Committed, it holds on while the score dips by less than commitHold (one enemy seen does not call the wave off).
  const save2 = P.commit;
  try {
    P.commit = ai.fieldOp.score - 0.01;
    fieldThink(ai);
    assert.ok(ai.fieldOp.commit);
    P.commit = ai.fieldOp.score + P.commitHold / 2;
    fieldThink(ai);
    assert.ok(ai.fieldOp.commit, 'holds');
    P.commit = ai.fieldOp.score + P.commitHold + 0.01;
    fieldThink(ai);
    assert.ok(!ai.fieldOp.commit, 'lets go');
  } finally { P.commit = save2; }
  m.lateGame = true;
  fieldThink(ai);
  assert.equal(ai.fieldOp, null);
});

test('a predicted field the seed may break a tie for is planned but not committed to until it is announced', () => {
  const m = aiMatch({ soldiers: 2 });
  const ai = m.teams[0].ai;
  while (m.time < W.openingAt + W.openingSeconds + 5) m.tick(0.05);
  m.lateGame = false;
  const nx = m.fields.nextWindow();
  const guess = predictNext(m.fields.list(), nx);
  m.time = nx.at - P.prepare + 1;
  const save = P.commit;
  P.commit = -99;
  try {
    fieldThink(ai);
    assert.ok(ai.fieldOp?.predicted);
    assert.equal(ai.fieldOp.commit, guess.length === 1, `candidates ${guess.length}`);
  } finally { P.commit = save; }
});

test('strikes a clump of seen enemy soldiers in an open window\'s zone; surges its own hurt holders', () => {
  const m = aiMatch();
  const ai = m.teams[0].ai;
  m.fields.capture(3, 0);
  m.fields.capture(4, 0);
  while (m.time < W.openingAt + 1) m.tick(0.05);
  fieldThink(ai);
  const op = ai.fieldOp, v = m.fields.get(op.n);
  m.teams[0].flux = 5000;
  m.teams[0].cooldowns = {};
  const mine = [...m.players.values()].filter((p) => p.team === 0 && p.alive && p.role === 'soldier');
  const foes = [...m.players.values()].filter((p) => p.team === 1 && p.alive && p.role === 'soldier');
  mine.forEach((p, i) => { put(m, p, v.x + 6 + i, v.z + 4); p.hp = p.maxHp * 0.3; });
  foes.slice(0, 2).forEach((p, i) => put(m, p, v.x - 4 - i, v.z - 3));
  m.tick(0.05);
  const before = m.strikes.length;
  assert.ok(fieldOrders(ai));
  assert.equal(m.strikes.length, before + 1, 'a strike on the clump');
  assert.ok(Math.hypot(m.strikes.at(-1).x - foes[0].pos.x, m.strikes.at(-1).z - foes[0].pos.z) < 3);
  assert.ok(mine.every((p) => p.hp > p.maxHp * 0.3), 'surged');
  assert.equal(fieldStats(ai).strikes, 1);
  assert.equal(fieldStats(ai).surges, 1);
});

test('fog: an enemy soldier near a field counts only once the team has seen it', () => {
  const m = aiMatch();
  const ai = m.teams[0].ai;
  const v = m.fields.get(0); // the centre field, far from both bases
  const foe = [...m.players.values()].find((p) => p.team === 1 && p.alive && p.role === 'soldier');
  for (const p of m.players.values()) if (p.team === 0 && p.role === 'soldier') put(m, p, ai.base.x, ai.base.z);
  put(m, foe, v.x + 5, v.z);
  m.tick(0.05);
  const intel = fieldIntel(ai);
  assert.equal(intel.of(v).foes, 0, 'unseen');
  const scout = [...m.players.values()].find((p) => p.team === 0 && p.alive && p.role === 'soldier');
  put(m, scout, v.x + 15, v.z);
  m.tick(0.05);
  for (let i = 0; i < 20; i++) m.tick(0.05); // the memory refreshes every 0.5 s
  put(m, foe, v.x + 5, v.z);
  assert.equal(fieldIntel(ai).of(v).foes, 1, 'seen');
});

test('pad spending: a live cap, a per-hold budget, a pause after a loss and no build under attack', () => {
  const m = new Match({ seed: 7, soldiers: 0, settings: { fields: 5 } });
  run(m, 1);
  const ai = m.teams[0].ai;
  m.teams[0].flux = 1e6;
  m.teams[0].tech = new Set(['armory', 'nanolab', 'siege', 'hold2', 'hold3']);
  m.fields.capture(0, 0);
  ai.step = O.ai.minStep;
  const f = () => m.fields.get(0);
  const have = () => m.fieldOutposts.onPads(0).filter((o) => o.field.n === 0).map((o) => o.s);
  assert.equal(padBuildBlocked(ai, f(), have()), null);
  // Build up to the per-field limit through the AI.
  for (let i = 0; i < 3; i++) { ai.outpostAt = {}; ai.buildOutpost(); }
  assert.equal(have().length, O.ai.perField);
  // A loss: the pause.
  const lost = have()[0];
  m.destroyStructure(lost, null);
  assert.equal(padBuildBlocked(ai, f(), have()), 'rebuild');
  m.time += O.ai.rebuildDelay + 1;
  // Under attack: a pad structure hit just now.
  have()[0].lastHit = m.time;
  assert.equal(padBuildBlocked(ai, f(), have()), 'threat');
  have()[0].lastHit = -1e9;
  assert.equal(padBuildBlocked(ai, f(), have()), null);
  // The per-hold budget: builds count, rebuilds included.
  ai.padLog[0].builds = O.ai.perHold;
  assert.equal(padBuildBlocked(ai, f(), have()), 'perHold');
  // A new hold starts afresh.
  m.fields.capture(0, 1);
  m.fields.capture(0, 0);
  assert.equal(padBuildBlocked(ai, f(), []), null);
  // The live cap across fields.
  const save = O.ai.maxLive;
  O.ai.maxLive = 0;
  try { assert.equal(padBuildBlocked(ai, f(), []), 'maxLive'); } finally { O.ai.maxLive = save; }
  assert.ok(fieldStats(ai).padSkips.rebuild >= 1 && fieldStats(ai).padSkips.threat >= 1 && fieldStats(ai).padSkips.perHold >= 1);
});

test('the AI does not rebuild a pad structure lost under attack at once (one field, a long attack)', () => {
  const m = new Match({ seed: 7, soldiers: 0, settings: { fields: 5 } });
  run(m, 1);
  const ai = m.teams[0].ai;
  m.teams[0].flux = 1e6;
  m.teams[0].tech = new Set(['armory', 'nanolab', 'siege', 'hold2', 'hold3']);
  m.fields.capture(0, 0);
  ai.step = O.ai.minStep + 1;
  let built = 0;
  for (let k = 0; k < 40; k++) { // 40 rounds of: the AI looks, then everything on the pads is destroyed
    ai.outpostAt = {};
    const before = ai.stats.outposts ?? 0;
    ai.buildOutpost();
    built += (ai.stats.outposts ?? 0) - before;
    for (const o of m.fieldOutposts.onPads(0)) m.destroyStructure(o.s, null);
    m.time += 5;
  }
  assert.ok(built <= O.ai.perHold, `built ${built}`);
});

test('field guard: a held field whose pad structures are hit gets a few free bots; they hold its zone and go home when it is calm', () => {
  const m = aiMatch({ soldiers: 4 });
  const ai = m.teams[0].ai;
  m.teams[0].flux = 1e5;
  m.fields.capture(0, 0);
  const pad = m.fields.get(0).pads[0];
  assert.equal(typeof m.build(0, 'sentry', pad.x, pad.z, 0), 'object');
  const s = m.fieldOutposts.onPads(0)[0].s;
  for (const p of m.players.values()) if (p.team === 0 && p.bot) { p.bot.trip = null; p.bot.hunt = null; p.bot.camp = null; p.bot.guard = null; p.bot.role = 'attack'; }
  s.lastHit = m.time;
  ai.party = null;
  fieldThink(ai);
  const g = ai.fieldGuard;
  assert.ok(g, 'a guard');
  assert.equal(g.n, 0);
  assert.ok(g.members.size >= P.guard.size && g.members.size <= P.guard.sizeMax);
  for (const id of g.members) {
    assert.ok(ai.busy(id), 'guards are busy for the other errands');
    const goal = m.fields.botGoal(m.players.get(id).bot);
    assert.ok(goal && goal.field === 0 && goal.fieldGuard);
    assert.ok(Math.hypot(goal.x - m.fields.get(0).x, goal.z - m.fields.get(0).z) <= m.fields.get(0).radius);
  }
  s.lastHit = -1e9;
  m.time += P.guard.calm + 1;
  fieldThink(ai);
  assert.equal(ai.fieldGuard, null, 'calm: the guard ends');
});

test('bots: the AI commander\'s chosen window asks for a bigger share; a committed open window for most of the team', () => {
  const bot = (id, x) => ({ p: { id, team: 0, alive: true, role: 'soldier', pos: { x, z: 0 }, hp: 100, maxHp: 100 }, role: 'attack' });
  const members = Array.from({ length: 10 }, (_, i) => bot(i + 1, 50 + i * 5));
  const open = { win: { state: 'open', openAt: 0, closeAt: 90 } };
  const views = [{ n: 0, x: 0, z: 0, radius: 20, owner: -1, ...open }];
  const plain = planFields(members, views, 10).size;
  assert.equal(plain, Math.round(A.share.attack * 10));
  assert.equal(planFields(members, views, 10, null, { n: 0, share: P.boost }).size, Math.round((A.share.attack + P.boost) * 10));
  assert.equal(planFields(members, views, 10, null, { n: 0, share: P.commitShare }).size, Math.min(10, Math.round((A.share.attack + P.commitShare) * 10)));
  assert.equal(planFields(members, views, 10, null, { n: 5, share: 0.5 }).size, plain, 'another field\'s boost changes nothing');
});
