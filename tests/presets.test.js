// P5.5: the bring-lock race (server/outcome.js checkBring vs the workshop), the `locked` flag on GET /api/stash, and loadout presets
// (server/presets.js, the lobby's save at join, GET /api/stash `presets`, the pre-deploy buttons' logic). Bots do not use the stash.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openStorage } from '../server/storage/index.js';
import { createAuth } from '../server/auth.js';
import { createApi } from '../server/api.js';
import { loadConfig } from '../server/config.js';
import { addItems, listItems } from '../server/stash.js';
import { addCatalysts } from '../server/stash.js';
import { createOutcomes } from '../server/outcome.js';
import { createWorkshop, WorkshopError } from '../server/workshop.js';
import { createLobby } from '../server/lobby.js';
import { savePreset, listPresets } from '../server/presets.js';
import { PRESETS } from '../server/account-data.js';
import { makeItem } from '../shared/game/items.js';
import { presetButtons } from '../client/src/presets-view.js';
import { bringModel } from '../client/src/predeploy.js';
import { PREDEPLOY } from '../client/src/lobby-data.js';
import { loadMigrations } from '../server/storage/migrate.js';

const item = (base = 'armor.weave.chest', tier = 1) => makeItem(base, tier);
const FAST = { N: 1024, r: 8, p: 1, keyLen: 64, saltLen: 16 };
const PW = 'correct horse battery';

async function world(accounts = ['acc1', 'acc2']) {
  const db = await openStorage({ url: ':memory:' });
  for (const id of accounts) await db.run('INSERT INTO accounts (id, username, username_lower, pass_hash, created_at) VALUES (?, ?, ?, ?, 0)', [id, id, id, 'x']);
  return db;
}

test('the cap is data and the migration exists', () => {
  assert.equal(PRESETS.max, 3);
  assert.ok(loadMigrations().some((m) => m.name === 'loadout-presets'));
});

// ---- the race

test('race: a workshop action that lands right after the lock sees `locked` (409)', async () => {
  const db = await world();
  const [a, b] = await addItems(db, 'acc1', [item('armor.weave.chest', 3), item('armor.weave.chest', 3)]);
  await addCatalysts(db, 'acc1', 'assault', 5);
  const o = createOutcomes({ db });
  const ws = createWorkshop({ db, locked: o.locked });
  const bring = o.checkBring('acc1', [a.uid], { budget: 24, matchId: 'm1' }); // not awaited: the lock is taken before its first await
  const act = ws.act('acc1', 'salvage', { item: a.uid });
  await assert.rejects(act, (e) => e instanceof WorkshopError && e.code === 'locked' && e.status === 409);
  assert.equal((await bring).ok, true);
  assert.equal((await listItems(db, 'acc1')).length, 2, 'nothing was consumed');
  void b;
  await db.close();
});

test('race: a workshop action already inside its transaction wins; the bring then fails cleanly and leaves no lock', async () => {
  const db = await world();
  const [a] = await addItems(db, 'acc1', [item('armor.weave.chest', 3)]);
  const o = createOutcomes({ db });
  let bring = null;
  // `seed` runs inside the workshop transaction, after its lock check passed and before it deletes the item
  const ws = createWorkshop({ db, locked: o.locked, seed: () => { bring = o.checkBring('acc1', [a.uid], { budget: 24, matchId: 'm1' }); return 7; } });
  const out = await ws.act('acc1', 'salvage', { item: a.uid });
  assert.deepEqual(out.consumed, [a.uid]);
  const r = await bring;
  assert.equal(r.ok, false, 'the item was salvaged: it cannot be brought');
  assert.equal(o.locked(a.uid), false, 'a failed bring takes no lock');
  assert.equal((await listItems(db, 'acc1')).length, 0);
  await db.close();
});

test('race: workshop first, then bring: the bring fails; bring first, then workshop: 409; either way the item is used at most once', async () => {
  const db = await world();
  const [a, b] = await addItems(db, 'acc1', [item('armor.weave.chest', 3), item('armor.weave.chest', 3)]);
  const o = createOutcomes({ db });
  const ws = createWorkshop({ db, locked: o.locked });
  await ws.act('acc1', 'salvage', { item: a.uid });
  assert.equal((await o.checkBring('acc1', [a.uid, b.uid], { budget: 24, matchId: 'm1' })).ok, false);
  assert.equal(o.locked(b.uid), false, 'the lock on the item that was fine is released too');
  assert.equal((await o.checkBring('acc1', [b.uid], { budget: 24, matchId: 'm1' })).ok, true);
  await assert.rejects(ws.act('acc1', 'salvage', { item: b.uid }), (e) => e.code === 'locked');
  await db.close();
});

test('checkBring releases its locks when the stash read throws', async () => {
  const db = await world();
  const [a] = await addItems(db, 'acc1', [item()]);
  const o = createOutcomes({ db });
  const real = db.query;
  db.query = async () => { throw new Error('disk'); };
  await assert.rejects(o.checkBring('acc1', [a.uid], { budget: 8, matchId: 'm1' }), /disk/);
  db.query = real;
  assert.equal(o.locked(a.uid), false);
  await db.close();
});

// ---- presets storage

test('presets: newest first, identical sets move up instead of repeating, only the last 3 are kept, per account', async () => {
  const db = await world();
  let t = 1000;
  const now = () => t++;
  await savePreset(db, 'acc1', ['a'], { now });
  await savePreset(db, 'acc1', ['b', 'c'], { now });
  await savePreset(db, 'acc1', ['d'], { now });
  await savePreset(db, 'acc2', ['z'], { now });
  assert.deepEqual((await listPresets(db, 'acc1')).map((p) => p.uids), [['d'], ['b', 'c'], ['a']]);
  await savePreset(db, 'acc1', ['c', 'b'], { now }); // the same set in another order
  assert.deepEqual((await listPresets(db, 'acc1')).map((p) => p.uids), [['c', 'b'], ['d'], ['a']]);
  await savePreset(db, 'acc1', ['e'], { now });
  const l = await listPresets(db, 'acc1');
  assert.equal(l.length, PRESETS.max);
  assert.deepEqual(l.map((p) => p.uids), [['e'], ['c', 'b'], ['d']]);
  assert.ok(l[0].at > l[1].at);
  assert.equal((await listPresets(db, 'acc2')).length, 1);
  await savePreset(db, 'acc1', [], { now }); await savePreset(db, 'acc1', [5], { now });
  assert.equal((await listPresets(db, 'acc1')).length, 3, 'junk is ignored');
  await db.close();
});

// ---- the lobby saves a preset when gear is brought, and GET /api/stash shows locks and presets

const cfgOf = () => loadConfig({}, { soldiers: 2, restartDelay: 0 });
const conn = (account, addr) => { const c = { addr, account, join: null, entry: null, client: null, msgs: [] }; c.send = (m) => c.msgs.push(m); return c; };
const join = (name, over = {}) => ({ t: 'join', name, race: 'terran', role: 'soldier', deploy: true, ...over });

test('lobby: joining with gear saves the preset; joining with none, or as a guest, saves nothing', async () => {
  const db = await world();
  const outcomes = createOutcomes({ db, sleep: async () => {} });
  const lobby = createLobby({ cfg: cfgOf(), outcomes });
  const [a, b] = await addItems(db, 'acc1', [item('armor.weave.chest', 2), item('implant.reflex', 1)]);
  const owner = conn({ id: 'acc1', username: 'one' }, '10.0.0.1');
  lobby.handle(owner, { t: 'lobby', op: 'create', name: 't', settings: { budget: 'veteran', size: 2 } });
  const guest = conn(null, '10.0.0.2');
  lobby.handle(guest, { t: 'lobby', op: 'join', id: owner.entry.id });
  const gmsg = join('guest', { team: 1 });
  lobby.route(guest, gmsg, (await lobby.prepareBring(guest, gmsg)).items);
  const msg = join('one', { team: 0, bring: [a.uid, b.uid] });
  const r = await lobby.prepareBring(owner, msg);
  assert.equal(r.ok, true);
  assert.deepEqual(await listPresets(db, 'acc1'), [], 'saved at the join, not at the check');
  assert.equal(lobby.route(owner, msg, r.items), true);
  await lobby.idle();
  const p = await listPresets(db, 'acc1');
  assert.equal(p.length, 1);
  assert.deepEqual([...p[0].uids].sort(), [a.uid, b.uid].sort());
  // a join with nothing to bring
  const o2 = conn({ id: 'acc2', username: 'two' }, '10.0.0.3');
  lobby.handle(o2, { t: 'lobby', op: 'join', id: owner.entry.id });
  const m2 = join('two', { team: 1 });
  lobby.route(o2, m2, (await lobby.prepareBring(o2, m2)).items);
  await lobby.idle();
  assert.deepEqual(await listPresets(db, 'acc2'), []);
  await db.close();
});

async function startApi(locked) {
  const config = loadConfig({}, {});
  const db = await openStorage({ url: ':memory:' });
  const auth = createAuth(db, { scryptParams: FAST });
  const api = createApi({ db, auth, config, locked });
  const server = http.createServer(async (req, res) => { if (!(await api(req, res))) { res.statusCode = 404; res.end('x'); } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (path, token) => {
    const res = await fetch(base + path, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: res.status, json: await res.json() };
  };
  const reg = async (name) => { const r = await auth.register({ username: name, password: PW }); return { id: r.account.id, token: r.token }; };
  return { get, db, reg, close: async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await db.close(); } };
}

test('GET /api/stash: items brought into a running match carry locked: true; presets are the account\'s own, newest first', async () => {
  const locks = new Set();
  const s = await startApi((id) => locks.has(id));
  const u = await s.reg('Nova'), o = await s.reg('Other');
  assert.equal((await s.get('/api/stash')).status, 401);
  const [a, b] = await addItems(s.db, u.id, [item('armor.weave.chest', 2), item('implant.reflex', 1)]);
  let r = await s.get('/api/stash', u.token);
  assert.equal(r.status, 200);
  assert.ok(r.json.items.every((i) => i.locked === undefined));
  assert.deepEqual(r.json.presets, []);
  locks.add(a.uid);
  await savePreset(s.db, u.id, [a.uid, b.uid]);
  await savePreset(s.db, u.id, [b.uid]);
  await savePreset(s.db, o.id, [a.uid]);
  r = await s.get('/api/stash', u.token);
  assert.equal(r.json.items.find((i) => i.uid === a.uid).locked, true);
  assert.equal(r.json.items.find((i) => i.uid === b.uid).locked, undefined);
  assert.deepEqual(r.json.presets.map((p) => p.uids), [[b.uid], [a.uid, b.uid]]);
  assert.equal(typeof r.json.presets[0].at, 'number');
  await s.close();
});

// ---- the pre-deploy buttons' logic

test('presetButtons: skips items gone or locked, respects the budget, hides empty presets, labels newest first', () => {
  const mk = (uid, base, tier) => ({ uid, base, tier, traits: [] });
  const stash = {
    items: [mk('itm_a', 'armor.weave.chest', 2), mk('itm_b', 'implant.reflex', 1), { ...mk('itm_c', 'armor.weave.chest', 1), locked: true }, mk('itm_ff', 'implant.optic', 5)],
    presets: [{ uids: ['itm_a', 'itm_gone', 'itm_c', 'itm_b'], at: 3 }, { uids: ['itm_ff'], at: 2 }, { uids: ['itm_c'], at: 1 }],
  };
  const btn = presetButtons(stash, 8);
  assert.equal(btn.length, 1, 'over-budget only and locked only presets have nothing to select');
  assert.equal(btn[0].label, PREDEPLOY.presetLabels[0]);
  assert.deepEqual(btn[0].uids, ['itm_a', 'itm_b']);
  assert.equal(btn[0].skipped, 2);
  assert.equal(bringModel(stash, 8, btn[0].uids).error, '');
  assert.equal(presetButtons(stash, 0).length, 0, 'a Fresh match brings nothing');
  assert.equal(presetButtons({ items: stash.items }, 8).length, 0, 'no presets (guest, no database)');
  assert.equal(presetButtons(null, 8).length, 0);
  assert.equal(presetButtons(stash, Infinity)[0].uids.includes('itm_ff') === false, true, 'a preset that was not saved with it is not invented');
  const rows = bringModel(stash, 8, []).rows;
  assert.equal(rows.find((r) => r.uid === 'itm_c').locked, true, 'a locked stash item cannot be toggled on');
});
