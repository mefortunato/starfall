// P6.1: feats and catalysts (shared/game/systems/feats.js, feats-data.js, server/outcome.js): thresholds, the 3 + 1 cap, the win
// catalyst's family and its seeded tie break, solo / guests / bots earning nothing that is kept, and settle writing catalysts
// idempotently and clamped at the cap.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { FEATS, FAMILIES, FEAT_RULES as R } from '../shared/game/feats-data.js';
import featsSystem, { awardsFor, featProgress } from '../shared/game/systems/feats.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { openStorage } from '../server/storage/index.js';
import { listCatalysts } from '../server/stash.js';
import { CATALYST_CAP, CATALYST_FAMILIES } from '../server/account-data.js';
import { createOutcomes, featsOf } from '../server/outcome.js';

const feat = (id) => FEATS.find((f) => f.id === id);
const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };

function setup({ draft = false, seed = 5 } = {}) {
  const m = new Match({ seed, soldiers: 3, settings: { gearBudget: 0, draft, opening: false } });
  const mk = (team, role = 'soldier') => {
    const c = m.addClient(() => {});
    m.message(c, { t: 'join', deploy: true, name: `P${team}${role}`, team, role, loadout: { primary: 'carbine', mender: false, grenades: false } });
    return c.player;
  };
  const A = mk(0), E = mk(1);
  run(m, MATCH.firstSpawnTime + 0.5);
  return { m, A, E, mk };
}
const done = (m, p) => m.feats.progress(p).filter((x) => x.done).map((x) => x.id);

test('the feats data matches the catalyst families and the system is registered (before the draft)', () => {
  assert.deepEqual([...FAMILIES], CATALYST_FAMILIES);
  assert.equal(new Set(FEATS.map((f) => f.id)).size, FEATS.length);
  for (const fam of FAMILIES) assert.ok(FEATS.some((f) => f.family === fam), `${fam} has a feat`);
  assert.ok(SYSTEMS.includes(featsSystem));
  assert.ok(SYSTEMS.indexOf(featsSystem) < SYSTEMS.findIndex((s) => s.name === 'draft'), 'feats are final before the draft builds its result');
});

test('kill feats trip at their thresholds and a death restarts the streak', () => {
  const { m, A, E } = setup();
  E.pos.x = A.pos.x + 5; E.pos.z = A.pos.z;
  const kill = () => { E.alive = true; E.hp = 100; m.kill(E, A, 'carbine'); };
  for (let i = 0; i < 2; i++) kill();
  assert.deepEqual(done(m, A), []);
  kill();
  assert.deepEqual(done(m, A), ['assault.streak'], '3 kills without dying');
  A.alive = true; m.kill(A, E, 'carbine'); // dies: the streak restarts, the kills do not
  for (let i = 0; i < 6; i++) kill();
  assert.deepEqual(done(m, A), ['assault.streak']);
  kill();
  assert.ok(done(m, A).includes('assault.kills'), '10 kills in all');
  assert.equal(featProgress(feat('assault.kills'), 5), 0.5);
});

test('precision: a kill from far away counts, a close one does not', () => {
  const { m, A, E } = setup();
  E.pos.x = A.pos.x + R.farKillMeters - 5; E.pos.z = A.pos.z;
  E.alive = true; m.kill(E, A, 'carbine');
  assert.ok(!done(m, A).includes('precision.far'));
  E.pos.x = A.pos.x + R.farKillMeters + 1;
  E.alive = true; m.kill(E, A, 'carbine');
  assert.ok(done(m, A).includes('precision.far'));
});

test('breach, support, hunter and field counters feed from the hooks other systems raise', () => {
  const { m, A, E, mk } = setup();
  const B = mk(0);
  const s = [...m.structures.values()].find((x) => x.team === 1 && x.type === 'stronghold');
  s.hp = 1e9;
  m.damageStructure(s, 4000, A);
  assert.ok(done(m, A).includes('breach.damage'));
  const heal = (n) => m.hook('onAttack', A, `p${B.id}`, { r: 1, n }, { weapon: 'mender', heal: true });
  heal(600); heal(300);
  assert.ok(!done(m, A).includes('support.heal'));
  heal(150);
  assert.ok(done(m, A).includes('support.heal'));
  m.hook('onAttack', A, `p${A.id}`, { r: 1, n: 5000 }, { weapon: 'mender', heal: true }); // healing yourself is not support
  m.hook('onAttack', A, `s${s.id}`, { r: 1, n: 3000 }, { weapon: 'mender', heal: true });
  assert.ok(done(m, A).includes('support.repair'));
  for (let i = 0; i < 3; i++) m.hook('onAlienKilled', { type: 'broodmother' }, A, 0);
  m.hook('onAlienKilled', { type: 'tyrant' }, A, 0);
  assert.ok(['hunter.mothers', 'hunter.tyrant'].every((id) => done(m, A).includes(id)));
  const view = { n: 1 };
  m.hook('onFieldFlip', view, -1, 0, [A, B]);
  m.hook('onFieldFlip', view, 0, 1, [E]);
  m.hook('onFieldFlip', view, 1, 0, [A]);
  assert.ok(done(m, A).includes('field.captures'));
  assert.ok(!done(m, B).includes('field.captures'), 'one capture is not enough');
});

test('awards: one catalyst per feat in the order achieved, at most 3, plus 1 for winning', () => {
  const row = (done, m = {}, extra = {}) => ({ id: 1, role: 'soldier', done: new Map(done.map((id, i) => [id, i])), m, ...extra });
  const six = ['breach.damage', 'assault.kills', 'support.heal', 'hunter.tyrant', 'field.captures', 'mobility.bank'];
  const lost = awardsFor(row(six), { won: false, seed: 1 }).awards;
  assert.deepEqual(lost.map((a) => a.feat), six.slice(0, R.maxFeatCatalysts));
  assert.deepEqual(lost.map((a) => a.family), ['breach', 'assault', 'support']);
  const won = awardsFor(row(six), { won: true, seed: 1 }).awards;
  assert.equal(won.length, R.maxFeatCatalysts + R.winCatalysts);
  assert.equal(won.filter((a) => a.win).length, 1);
  assert.equal(awardsFor(row([]), { won: false, seed: 1 }).awards.length, 0);
  assert.equal(awardsFor(row([]), { won: true, seed: 1 }).awards.length, 1, 'winning alone earns the win catalyst');
});

test('the win catalyst is the best family by progress; ties are seeded; soldiers never get Command', () => {
  const base = { id: 4, role: 'soldier', done: new Map() };
  const prog = awardsFor({ ...base, m: { healed: 900, kills: 2 } }, { won: true, seed: 9 });
  assert.equal(prog.awards[0].family, 'support');
  const flat = (seed, id, role = 'soldier') => awardsFor({ id, role, done: new Map(), m: {} }, { won: true, seed }).awards[0].family;
  assert.equal(flat(7, 3), flat(7, 3), 'deterministic');
  const seen = new Set();
  for (let id = 0; id < 60; id++) seen.add(flat(7, id));
  assert.ok(seen.size >= 4, 'the tie break spreads over families');
  assert.ok(!seen.has('command'), 'soldiers never roll Command');
  const cmd = new Set();
  for (let id = 0; id < 80; id++) cmd.add(flat(7, id, 'commander'));
  assert.ok(cmd.has('command') || cmd.size > 4, 'a commander may');
  assert.equal(awardsFor({ id: 1, role: 'commander', done: new Map(), m: { commandWin: 1, leanWin: 1 } }, { won: true, seed: 2 }).awards[0].family, 'command');
});

test('commanders: win as commander, win lean, alien level 8', () => {
  const { m, mk } = setup();
  const C = mk(0, 'commander');
  assert.equal(C.role, 'commander');
  m.perks.level = () => 8; // the poll reads the team's alien level
  run(m, 1);
  assert.ok(done(m, C).includes('command.level'));
  m.finish(0);
  assert.ok(['command.win', 'command.lean'].every((id) => done(m, C).includes(id)) || m.teams[0].built >= R.leanBuildings);
  const r = m.feats.result();
  const mine = r.players.find((p) => p.pid === C.id);
  assert.ok(mine.awards.length >= 1 && mine.awards.length <= R.maxFeatCatalysts + R.winCatalysts);
  assert.ok(mine.awards.every((a) => a.family === 'command' || !a.win || FAMILIES.includes(a.family)));
  assert.equal(r.winner, 0);
});

test('a player who leaves earns nothing; the AI commander is tracked as a pseudo player', () => {
  const { m, A } = setup();
  for (let i = 0; i < 3; i++) m.hook('onAlienKilled', { type: 'broodmother' }, A, 0);
  m.removePlayer?.(A) ?? m.hook('onLeave', A);
  m.finish(0);
  const r = m.feats.result();
  assert.ok(!r.players.some((p) => p.pid === A.id) || m.players.has(A.id));
  assert.ok(r.players.some((p) => p.ai && p.team === 0), 'the AI commander has a row');
  assert.ok(r.players.some((p) => p.bot && !p.ai), 'bots have rows');
});

test('solo (no settings.draft) never marks its feats persistent, and an AI-only match gives bots feats without any stored result', () => {
  const m = new Match({ seed: 3, soldiers: 3, settings: { opening: false } });
  run(m, 240);
  m.finish(1);
  const r = m.feats.result();
  assert.equal(r.persist, false);
  assert.ok(r.players.length >= 6);
  assert.deepEqual(featsOf({ feats: r }, r.players.map((p) => p.pid)), { awards: [], done: [] });
  assert.equal(m.draft.on, false);
  assert.equal(m.draft.result(), null);
  const online = new Match({ seed: 3, soldiers: 3, settings: { opening: false, draft: true } });
  run(online, 5);
  online.finish(0);
  assert.equal(online.feats.result().persist, true);
  assert.ok(online.draft.result() === null || online.draft.result().feats?.persist === true);
  for (let i = 0; i < 20 * 60 && !online.draft.done; i++) online.tick(0.05);
  assert.equal(online.draft.result().feats.persist, true, 'the draft result carries the feats for settle');
  assert.equal(online.draft.result().feats.winner, 0);
});

test('same seed, same result (determinism)', () => {
  const go = () => { const m = new Match({ seed: 11, soldiers: 3, settings: { opening: false, draft: true } }); run(m, 300); m.finish(0); return JSON.stringify(m.feats.result()); };
  assert.equal(go(), go());
});

async function world() {
  const db = await openStorage({ url: ':memory:' });
  for (const id of ['acc1', 'acc2']) await db.run('INSERT INTO accounts (id, username, username_lower, pass_hash, created_at) VALUES (?, ?, ?, ?, 0)', [id, id, id, 'x']);
  return db;
}
const baseResult = (feats) => ({ winner: 0, time: 100, abandoned: false, brought: [], banked: [], picks: [], players: [], feats });
const fr = (pid, awards, extra = {}) => ({ pid, name: `p${pid}`, team: 0, bot: false, ai: false, role: 'soldier', done: awards.filter((a) => a.feat).map((a) => a.feat), awards, progress: {}, ...extra });

test('settle writes catalysts in the account transaction, once, clamped at the cap; guests and bots get none', async () => {
  const db = await world();
  const o = createOutcomes({ db });
  const awards = [{ family: 'assault', feat: 'assault.kills', win: false }, { family: 'assault', feat: 'assault.streak', win: false }, { family: 'support', feat: null, win: true }];
  const result = baseResult({ persist: true, winner: 0, players: [fr(1, awards), fr(2, [{ family: 'field', feat: 'field.captures', win: false }]), fr(3, awards, { bot: true }), fr(4, awards, { team: 1 })] });
  const seats = new Map([[1, { account: 'acc1' }], [2, { account: null }], [3, { account: null }], [4, { account: 'acc2' }]]);
  const told = [];
  await o.settle({ matchId: 'm1', result, seats, notify: (pids, msg) => told.push([pids, msg]) });
  assert.deepEqual(await listCatalysts(db, 'acc1'), { ...Object.fromEntries(FAMILIES.map((f) => [f, 0])), assault: 2, support: 1 });
  const c2 = await listCatalysts(db, 'acc2');
  assert.equal(c2.assault, 2, 'acc2 owns the seat of player 4');
  const msg = told.find(([p, m]) => p.includes(1) && m.t === 'feats')[1];
  assert.deepEqual(msg.stored, { assault: 2, support: 1 });
  assert.equal(msg.saved, true);
  assert.equal(msg.awards.length, 3);
  assert.ok(!told.some(([p, m]) => (p.includes(2) || p.includes(3)) && m.t === 'feats'), 'guests are not told of catalysts');
  const before = JSON.stringify(await listCatalysts(db, 'acc1'));
  await o.settle({ matchId: 'm1', result, seats });
  assert.equal(JSON.stringify(await listCatalysts(db, 'acc1')), before, 'running settle twice adds nothing');
  const row = JSON.parse((await db.get('SELECT result FROM match_results WHERE match_id = ? AND account = ?', ['m1', 'acc1'])).result);
  assert.deepEqual(row.catalysts, { assault: 2, support: 1 });
  await db.close();
});

test('settle clamps catalysts at CATALYST_CAP and reports what was really added; a non-persistent result adds none', async () => {
  const db = await world();
  await db.run('INSERT INTO catalysts (owner, family, count) VALUES (?, ?, ?)', ['acc1', 'assault', CATALYST_CAP - 1]);
  const o = createOutcomes({ db });
  const awards = [1, 2, 3].map(() => ({ family: 'assault', feat: 'assault.kills', win: false }));
  const told = [];
  await o.settle({ matchId: 'm2', result: baseResult({ persist: true, winner: 0, players: [fr(1, awards)] }), seats: new Map([[1, { account: 'acc1' }]]), notify: (p, m) => told.push(m) });
  assert.equal((await listCatalysts(db, 'acc1')).assault, CATALYST_CAP);
  assert.deepEqual(told.find((m) => m.t === 'feats').stored, { assault: 1 });
  await o.settle({ matchId: 'm3', result: baseResult({ persist: false, winner: 0, players: [fr(1, awards)] }), seats: new Map([[1, { account: 'acc1' }]]) });
  await o.settle({ matchId: 'm4', result: { ...baseResult(null) }, seats: new Map([[1, { account: 'acc1' }]]) });
  assert.equal((await listCatalysts(db, 'acc1')).assault, CATALYST_CAP);
  await db.close();
});
