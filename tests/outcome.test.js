// P5.3: persisting match results (server/outcome.js) against the local SQLite storage, and the lobby wiring: brought gear is
// validated against the stash and the budget, locked while a match runs, written once per match and account in one
// transaction (lost removed, banked and drafted items added, cap respected), and a failed write changes nothing.

import test from 'node:test';
import assert from 'node:assert/strict';
import { openStorage } from '../server/storage/index.js';
import { addItems, listItems, StashError } from '../server/stash.js';
import { createOutcomes, summarize } from '../server/outcome.js';
import { createLobby } from '../server/lobby.js';
import { loadConfig } from '../server/config.js';
import { STASH_CAP } from '../server/account-data.js';
import { DRAFT } from '../shared/game/draft-data.js';
import { makeItem } from '../shared/game/items.js';

const item = (base = 'armor.weave.chest', tier = 1) => makeItem(base, tier);

async function world() {
  const db = await openStorage({ url: ':memory:' });
  for (const id of ['acc1', 'acc2', 'acc3']) await db.run('INSERT INTO accounts (id, username, username_lower, pass_hash, created_at) VALUES (?, ?, ?, ?, 0)', [id, id, id, 'x']);
  return db;
}
const res = (over = {}) => ({ winner: 0, time: 100, abandoned: false, brought: [], banked: [], picks: [], players: [], ...over });
const suidsOf = async (db, a) => (await listItems(db, a)).map((i) => i.uid);

test('checkBring: ownership, repeats, budget, Fresh, guests, and one item in one running match', async () => {
  const db = await world();
  const [a, b, c] = await addItems(db, 'acc1', [item('armor.weave.chest', 2), item('implant.reflex', 1), item('implant.optic', 5)]);
  await addItems(db, 'acc2', [item()]);
  const o = createOutcomes({ db });
  assert.deepEqual(await o.checkBring('acc1', [], { budget: 8, matchId: 'm1' }), { ok: true, items: [] });
  assert.equal((await o.checkBring('acc1', [a.uid], { budget: 0, matchId: 'm1' })).ok, false, 'Fresh');
  assert.equal((await o.checkBring(null, [a.uid], { budget: 8, matchId: 'm1' })).ok, false, 'guest');
  assert.equal((await o.checkBring('acc1', [a.uid, a.uid], { budget: 8, matchId: 'm1' })).ok, false, 'repeat');
  assert.equal((await o.checkBring('acc2', [a.uid], { budget: 8, matchId: 'm1' })).ok, false, 'not your stash');
  assert.equal((await o.checkBring('acc1', ['nope'], { budget: 8, matchId: 'm1' })).ok, false);
  assert.equal((await o.checkBring('acc1', [c.uid], { budget: 8, matchId: 'm1' })).ok, false, 'over budget');
  assert.equal((await o.checkBring('acc1', [a.uid, 7], { budget: 8, matchId: 'm1' })).ok, false, 'junk');
  const ok = await o.checkBring('acc1', [a.uid, b.uid], { budget: 8, matchId: 'm1' });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.items.map((i) => i.suid), [a.uid, b.uid]);
  assert.equal((await o.checkBring('acc1', [a.uid], { budget: 8, matchId: 'm2' })).ok, false, 'already committed to another match');
  assert.equal(o.locked(a.uid), true);
  o.release([a.uid], 'm1');
  assert.equal((await o.checkBring('acc1', [a.uid], { budget: 8, matchId: 'm2' })).ok, true);
  assert.equal((await listItems(db, 'acc1')).length, 3, 'nothing was taken from the stash by joining');
  await db.close();
});

test('settle: lost items removed, banked and picked items added, a result row, all in one go; running it again changes nothing', async () => {
  const db = await world();
  const [a, b, c] = await addItems(db, 'acc1', [item('armor.weave.chest', 2), item('implant.reflex', 1), item('armor.weave.chest', 3)]);
  const o = createOutcomes({ db });
  const seats = new Map([[1, { account: 'acc1' }], [2, { account: null }], [3, { account: 'acc2' }]]);
  const result = res({
    winner: 0, players: [{ pid: 1, bot: false, score: 1 }],
    brought: [
      { suid: a.uid, pid: 1, fate: 'kept', item: item('armor.weave.chest', 2) },
      { suid: b.uid, pid: 1, fate: 'lost', item: item('implant.reflex', 1) },
      { suid: c.uid, pid: 1, fate: 'banked', item: item('armor.weave.chest', 3) },
    ],
    banked: [{ pid: 1, item: item('implant.reflex', 3) }, { pid: 99, item: item() }],
    picks: [{ pid: 1, pool: 1, item: item('armor.weave.chest', 4) }, { pid: 3, pool: 2, item: item('armor.weave.chest', 1) }],
  });
  const told = [];
  const r1 = await o.settle({ matchId: 'm1', result, seats, notify: (pids, msg) => told.push([pids, msg]) });
  assert.deepEqual(r1.accounts.map((x) => [x.account, x.ok]), [['acc1', true], ['acc2', true]]);
  const left = (await listItems(db, 'acc1')).map((i) => `${i.base}:${i.tier}`).sort();
  assert.deepEqual(left, ['armor.weave.chest:2', 'armor.weave.chest:3', 'armor.weave.chest:4', 'implant.reflex:3'].sort());
  assert.equal((await suidsOf(db, 'acc1')).includes(b.uid), false);
  assert.deepEqual((await listItems(db, 'acc2')).map((i) => `${i.base}:${i.tier}`), ['armor.weave.chest:1']);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM match_results WHERE match_id = ?', ['m1'])).n, 2);
  const mine = told.find(([p]) => p.includes(1))[1];
  assert.equal(mine.saved, true);
  assert.equal(mine.lost.length, 1);
  assert.equal(mine.kept.length, 2);
  const guest = told.find(([p]) => p.includes(2))[1];
  assert.equal(guest.saved, false, 'a guest saves nothing');
  const before = JSON.stringify(await listItems(db, 'acc1'));
  const r2 = await o.settle({ matchId: 'm1', result, seats });
  assert.equal(r2.accounts.every((x) => x.duplicate), true);
  assert.equal(JSON.stringify(await listItems(db, 'acc1')), before, 'idempotent: one result per match per account');
  assert.equal(o.stats.duplicates, 2);
  await db.close();
});

test('settle never exceeds the stash cap: lost items free room first, extra finds are dropped (and counted)', async () => {
  const db = await world();
  const full = await addItems(db, 'acc1', Array.from({ length: STASH_CAP }, () => item()));
  const o = createOutcomes({ db });
  const result = res({
    brought: [{ suid: full[0].uid, pid: 1, fate: 'lost', item: item() }],
    picks: [{ pid: 1, pool: 1, item: item('armor.weave.chest', 4) }],
    banked: [{ pid: 1, item: item('armor.weave.chest', 3) }],
  });
  const told = [];
  await o.settle({ matchId: 'm1', result, seats: new Map([[1, { account: 'acc1' }]]), notify: (p, m) => told.push(m) });
  assert.equal((await listItems(db, 'acc1')).length, STASH_CAP);
  assert.equal(told[0].dropped, 1, 'one of two did not fit');
  assert.ok((await listItems(db, 'acc1')).some((i) => i.tier === 3), 'the banked find has priority over the pick');
  await db.close();
});

test('a failed write changes nothing, is retried, and a later retry still writes it once', async () => {
  const db = await world();
  const [a] = await addItems(db, 'acc1', [item('armor.weave.chest', 2)]);
  const real = db.transaction;
  let fail = 2;
  db.transaction = (fn) => (fail-- > 0 ? Promise.reject(new Error('disk gone')) : real(fn));
  const logged = [];
  const o = createOutcomes({ db, log: { error: (k) => logged.push(k) }, sleep: async () => {} });
  const result = res({ brought: [{ suid: a.uid, pid: 1, fate: 'lost', item: item('armor.weave.chest', 2) }], picks: [{ pid: 1, pool: 1, item: item('armor.weave.chest', 4) }] });
  const seats = new Map([[1, { account: 'acc1' }]]);
  const r = await o.settle({ matchId: 'm1', result, seats });
  assert.equal(r.accounts[0].ok, true, 'the third attempt wrote it');
  assert.deepEqual((await listItems(db, 'acc1')).map((i) => i.tier), [4]);
  fail = 99;
  const r2 = await o.settle({ matchId: 'm2', result: res({ brought: [{ suid: (await listItems(db, 'acc1'))[0].uid, pid: 1, fate: 'lost', item: item() }] }), seats });
  assert.equal(r2.accounts[0].ok, false);
  assert.equal(o.stats.failed, 1);
  assert.equal((await listItems(db, 'acc1')).length, 1, 'a failed write left the stash alone');
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM match_results WHERE match_id = ?', ['m2'])).n, 0);
  db.transaction = real;
  await db.close();
});

test('a transaction that fails halfway rolls back the removals', async () => {
  const db = await world();
  const [a, b] = await addItems(db, 'acc1', [item('armor.weave.chest', 2), item('armor.weave.chest', 3)]);
  const o = createOutcomes({ db, sleep: async () => {} });
  const bad = res({
    brought: [{ suid: a.uid, pid: 1, fate: 'lost', item: item() }],
    picks: [{ pid: 1, pool: 1, item: { base: 'nope', tier: 1, traits: [] } }], // an invalid pick throws inside the transaction
  });
  const r = await o.settle({ matchId: 'm1', result: bad, seats: new Map([[1, { account: 'acc1' }]]) });
  assert.equal(r.accounts[0].ok, false);
  assert.deepEqual((await suidsOf(db, 'acc1')).sort(), [a.uid, b.uid].sort(), 'the removal was rolled back');
  await db.close();
});

test('summarize: kept, lost, banked, picked and won for a set of player ids', () => {
  const r = res({
    brought: [{ suid: 's1', pid: 1, fate: 'kept', item: {} }, { suid: 's2', pid: 1, fate: 'forfeit', item: {} }, { suid: 's3', pid: 2, fate: 'spent', item: {} }],
    banked: [{ pid: 1, item: { base: 'a' } }], picks: [{ pid: 2, item: { base: 'b' } }], players: [{ pid: 1 }],
  });
  const s = summarize(r, [1]);
  assert.deepEqual([s.kept.length, s.lost.length, s.banked.length, s.picked.length, s.won], [1, 1, 1, 0, true]);
  assert.equal(summarize(r, [2]).won, false);
});

// ---- the lobby: join with gear, play to the end, result written, leaving early

const cfgOf = () => loadConfig({}, { soldiers: 2, restartDelay: 0 });
const conn = (account, addr) => {
  const c = { addr, account, join: null, entry: null, client: null, msgs: [] };
  c.send = (m) => c.msgs.push(m);
  return c;
};
const join = (name, over = {}) => ({ t: 'join', name, race: 'terran', role: 'soldier', deploy: true, ...over });

async function lobbyWorld(budget = 'veteran') {
  const db = await world();
  const outcomes = createOutcomes({ db, sleep: async () => {} });
  const lobby = createLobby({ cfg: cfgOf(), outcomes });
  const owner = conn({ id: 'acc1', username: 'one' }, '10.0.0.1');
  lobby.handle(owner, { t: 'lobby', op: 'create', name: 't', settings: { budget, size: 2 } });
  const e = owner.entry;
  const other = conn({ id: 'acc2', username: 'two' }, '10.0.0.2');
  lobby.handle(other, { t: 'lobby', op: 'join', id: e.id });
  return { db, outcomes, lobby, owner, other, e };
}
const enter = async (lobby, c, ids, team) => {
  const msg = join(c.account.username, { team, bring: ids });
  const r = await lobby.prepareBring(c, msg);
  if (!r.ok) return r;
  return { ok: lobby.route(c, msg, r.items), items: r.items };
};
const play = (lobby, e, steps = 20 * 400) => { for (let i = 0; i < steps && !e.settle; i++) lobby.step(); return e.settle; };

test('lobby: a client cannot smuggle its own bring; the server validates against the stash and budget', async () => {
  const { db, lobby, owner, e } = await lobbyWorld('skirmish');
  const [a, big] = await addItems(db, 'acc1', [item('armor.weave.chest', 2), item('implant.optic', 5)]);
  const bad = await enter(lobby, owner, [big.uid], 0);
  assert.equal(bad.ok, false);
  assert.equal(owner.msgs.at(-1).code, 'bring');
  assert.match(owner.msgs.at(-1).m, /budget/);
  // a raw join with a made-up bring goes through route() without the server's list: it is dropped
  lobby.route(owner, { ...join('one', { team: 0 }), bring: [{ suid: 'itm_aa', base: 'armor.weave.chest', tier: 5, traits: [] }] });
  const p = owner.client.player;
  assert.equal(e.match.draft.brought(p).length, 0);
  assert.equal(e.seats.get(p.id).account, 'acc1');
  void a;
  await db.close();
});

test('lobby: gear brought, the match played out, the winner keeps and drafts, the loser loses; written once', async () => {
  const { db, outcomes, lobby, owner, other, e } = await lobbyWorld();
  const [w1, w2] = await addItems(db, 'acc1', [item('armor.weave.chest', 2), item('implant.reflex', 2)]);
  const [l1] = await addItems(db, 'acc2', [item('armor.weave.chest', 4)]);
  assert.equal((await enter(lobby, owner, [w1.uid, w2.uid], 0)).ok, true);
  assert.equal((await enter(lobby, other, [l1.uid], 1)).ok, true);
  assert.equal(outcomes.locked(w1.uid), true);
  const m = e.match;
  assert.equal(m.draft.brought(owner.client.player).length, 2);
  for (let i = 0; i < 80; i++) lobby.step();
  owner.client.player.damage = 1e6; // out-scores any bot whatever the bots did in the steps before (a fixed 100 lost to a bot that scored a kill: the old flake), so it drafts first
  m.finish(0); // team 0 wins
  const done = play(lobby, e);
  assert.ok(done, 'the draft finished and the result is being written');
  await done;
  assert.ok(e.endedAt !== null, 'the end-screen timer starts once it is saved');
  const mine = (await listItems(db, 'acc1')).map((i) => `${i.base}:${i.tier}`).sort();
  assert.ok(mine.includes('armor.weave.chest:2') && mine.includes('implant.reflex:2'), 'winner keeps brought gear');
  assert.ok(mine.includes('armor.weave.chest:4'), 'and drafted the loser\'s best item');
  assert.deepEqual(await listItems(db, 'acc2'), [], 'the loser lost the gear it brought');
  const res1 = owner.msgs.find((x) => x.t === 'draft' && x.k === 'result');
  assert.equal(res1.saved, true);
  assert.equal(res1.won, true);
  assert.equal(res1.picked.length, 1);
  assert.equal(other.msgs.find((x) => x.t === 'draft' && x.k === 'result').lost.length, 1);
  assert.equal(outcomes.locked(w1.uid), false, 'the items are free again');
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM match_results')).n, 2);
  assert.ok(owner.msgs.some((x) => x.t === 'draft' && x.k === 'start'), 'the draft was announced');
  await db.close();
});

test('lobby: leaving a running match early loses the brought gear when the match is closed or ends', async () => {
  const { db, lobby, owner, other, e } = await lobbyWorld();
  const [g] = await addItems(db, 'acc1', [item('armor.weave.chest', 2)]);
  const [h] = await addItems(db, 'acc2', [item('armor.weave.chest', 3)]);
  await enter(lobby, owner, [g.uid], 0);
  await enter(lobby, other, [h.uid], 1);
  lobby.leave(owner); // acc1 walks out mid-match
  assert.equal((await listItems(db, 'acc1')).length, 1, 'nothing is written until the match is over');
  other.client.player.damage = 1e6; // out-scores any bot whatever the bots did in the steps before (a fixed 100 lost to a bot that scored a kill: the old flake), so it drafts first
  e.match.finish(1);
  await play(lobby, e);
  assert.deepEqual(await listItems(db, 'acc1'), [], 'the leaver forfeited it');
  assert.deepEqual((await listItems(db, 'acc2')).map((i) => i.tier).sort(), [2, 3], 'the winner kept theirs and drafted the leaver\'s forfeited gear');
  await db.close();
});

test('lobby: a match everybody left is an abandoned loss; a server shutdown loses nothing', async () => {
  const w = await lobbyWorld();
  const [g] = await addItems(w.db, 'acc1', [item('armor.weave.chest', 2)]);
  await enter(w.lobby, w.owner, [g.uid], 0);
  w.lobby.closeAll('closed'); // shutdown
  assert.equal((await listItems(w.db, 'acc1')).length, 1);
  await w.lobby.idle();
  assert.equal((await listItems(w.db, 'acc1')).length, 1, 'a restart never costs gear');
  const v = await lobbyWorld();
  const [h] = await addItems(v.db, 'acc1', [item('armor.weave.chest', 2)]);
  await enter(v.lobby, v.owner, [h.uid], 0);
  v.lobby.leave(v.owner); v.lobby.leave(v.other);
  v.lobby.close(v.e, 'empty');
  await v.lobby.idle();
  assert.deepEqual(await listItems(v.db, 'acc1'), [], 'everybody left: unbanked brought gear is lost');
  assert.equal((await v.db.get('SELECT COUNT(*) AS n FROM match_results')).n, 1);
  await w.db.close(); await v.db.close();
});

test('lobby: the same stash item cannot be brought twice (a second connection of the account is refused)', async () => {
  const { db, lobby, owner, e } = await lobbyWorld();
  const [g] = await addItems(db, 'acc1', [item('armor.weave.chest', 2)]);
  await enter(lobby, owner, [g.uid], 0);
  const second = conn({ id: 'acc1', username: 'one' }, '10.0.0.9');
  const created = lobby.handle(second, { t: 'lobby', op: 'join', id: e.id });
  assert.equal(created.ok, true);
  const r = await enter(lobby, second, [g.uid], 1);
  assert.equal(r.ok, false);
  assert.match(second.msgs.at(-1).m, /another match/);
  await db.close();
});

test('lobby without storage: matches have no draft and a join asking for gear is refused politely', async () => {
  const lobby = createLobby({ cfg: cfgOf() });
  const c = conn({ id: 'x', username: 'x' }, '10.0.0.3');
  lobby.handle(c, { t: 'lobby', op: 'create', name: 'n', settings: { budget: 'veteran', size: 2 } });
  assert.equal(c.entry.match.draft.on, false);
  assert.equal((await lobby.prepareBring(c, join('x', { bring: ['itm_aa'] }))).ok, false);
  assert.equal(c.msgs.at(-1).code, 'bring');
  assert.equal((await lobby.prepareBring(c, join('x', { bring: [] }))).ok, true, 'an empty list is fine');
});

void DRAFT; void StashError;
