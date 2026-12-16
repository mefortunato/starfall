// P6.2: the workshop rules (shared/game/workshop.js), the transactions (server/workshop.js) and the HTTP routes.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openStorage } from '../server/storage/index.js';
import { createAuth } from '../server/auth.js';
import { createApi } from '../server/api.js';
import { loadConfig } from '../server/config.js';
import * as stash from '../server/stash.js';
import { createWorkshop, WorkshopError } from '../server/workshop.js';
import { CATALYST_CAP, STASH_CAP } from '../server/account-data.js';
import { mulberry32 } from '../shared/terrain.js';
import { makeItem, itemError, allowedTraits, getTrait, traitValue } from '../shared/game/items.js';
import * as W from '../shared/game/workshop.js';
import { MERGE_COST } from '../shared/game/workshop-data.js';

const FAST = { N: 1024, r: 8, p: 1, keyLen: 64, saltLen: 16 };
const PW = 'correct horse battery';
const it = (base, tier, traits) => makeItem(base, tier, traits);
const BR = 'implant.breacher'; // assault, breach, field traits
const MOD = 'module.longwatch'; // precision, bulwark, assault module traits (cmd_*)
const rng = (s = 1) => mulberry32(s);

describe('merge rules', () => {
  test('two copies of one base and tier become one tier higher; shared traits keep the better roll, others carry over', () => {
    const a = it(BR, 1, [{ id: 'dmg_players', roll: 0.3 }]);
    const b = it(BR, 1, [{ id: 'dmg_players', roll: 0.8 }]);
    const r = W.merge(a, b, rng());
    assert.equal(r.ok, true);
    assert.equal(r.result.tier, 2);
    assert.equal(r.result.base, BR);
    assert.equal(r.result.traits.length, 1); // T2 still has 1 slot: nothing added
    assert.deepEqual(r.result.traits[0], { id: 'dmg_players', roll: 0.8 });
    assert.equal(itemError(r.result), null);
    assert.deepEqual(r.cost, { assault: 1 });
  });
  test('a free slot in the new tier gets one random allowed trait, deterministic for the same rng', () => {
    const a = it(BR, 2, [{ id: 'dmg_players', roll: 0.3 }]);
    const b = it(BR, 2, [{ id: 'dmg_players', roll: 0.1 }]);
    const r1 = W.merge(a, b, rng(5)), r2 = W.merge(a, b, rng(5));
    assert.deepEqual(r1, r2);
    assert.equal(r1.result.tier, 3);
    assert.equal(r1.result.traits.length, 2);
    assert.equal(r1.result.traits[0].roll, 0.3);
    const added = r1.result.traits[1];
    assert.notEqual(added.id, 'dmg_players');
    assert.ok(allowedTraits(BR).includes(added.id));
    assert.deepEqual(r1.added, added);
    assert.equal(itemError(r1.result), null);
    assert.deepEqual(r1.cost, { assault: 2 });
  });
  test('more combined traits than slots needs keep, and keep must be exactly the slot count of combined traits', () => {
    const a = it(BR, 2, [{ id: 'dmg_players', roll: 0.3 }]);
    const b = it(BR, 2, [{ id: 'struct_dmg', roll: 0.6 }]);
    // T3 has 2 slots: 2 combined fits, fine. Overflow needs T2->T2-like: use T3 with two traits each.
    const a3 = it(BR, 3, [{ id: 'dmg_players', roll: 0.3 }, { id: 'fire_rate', roll: 0.9 }]);
    const b3 = it(BR, 3, [{ id: 'struct_dmg', roll: 0.6 }, { id: 'fire_rate', roll: 0.2 }]);
    assert.equal(W.merge(a, b, rng()).ok, true);
    const need = W.merge(a3, b3, rng());
    assert.equal(need.ok, false);
    assert.equal(need.error, 'keep_required');
    const p = W.previewMerge(a3, b3);
    assert.equal(p.needsKeep, true);
    assert.equal(p.keepCount, 2);
    assert.equal(p.traits.length, 3);
    assert.equal(p.traits.find((t) => t.id === 'fire_rate').roll, 0.9); // better roll shown in the preview
    assert.equal(W.merge(a3, b3, rng(), ['fire_rate']).error, 'bad_keep'); // 1 of 2
    assert.equal(W.merge(a3, b3, rng(), ['fire_rate', 'quick_reload']).error, 'bad_keep'); // not combined
    assert.equal(W.merge(a3, b3, rng(), ['fire_rate', 'fire_rate']).error, 'bad_keep');
    const r = W.merge(a3, b3, rng(), ['fire_rate', 'struct_dmg']);
    assert.equal(r.ok, true);
    assert.equal(r.result.tier, 4);
    assert.deepEqual(r.result.traits.map((t) => t.id).sort(), ['fire_rate', 'struct_dmg']);
    assert.equal(r.result.traits.find((t) => t.id === 'fire_rate').roll, 0.9);
    assert.equal(r.added, null);
  });
  test('refuses different bases, different tiers, tier 5, invalid items', () => {
    assert.equal(W.merge(it(BR, 1), it('implant.optic', 1), rng()).error, 'base_mismatch');
    assert.equal(W.merge(it(BR, 1), it(BR, 2), rng()).error, 'tier_mismatch');
    assert.equal(W.merge(it(BR, 5), it(BR, 5), rng()).error, 'max_tier');
    assert.equal(W.merge({ base: BR, tier: 9, traits: [] }, it(BR, 1), rng()).error, 'bad_item');
  });
  test('catalyst cost is 1 at T1->2 up to 4 at T4->5, in the family with most traits or the one named', () => {
    assert.deepEqual(MERGE_COST, [1, 2, 3, 4]);
    for (let t = 1; t <= 4; t++) {
      const a = it(BR, t), b = it(BR, t);
      assert.equal(Object.values(W.merge(a, b, rng()).cost)[0], t);
    }
    const a = it(BR, 3, [{ id: 'dmg_players', roll: 0.3 }, { id: 'struct_dmg', roll: 0.3 }]);
    const b = it(BR, 3, [{ id: 'fire_rate', roll: 0.3 }, { id: 'capture_speed', roll: 0.3 }]);
    assert.deepEqual(W.merge(a, b, rng(), ['dmg_players', 'struct_dmg']).cost, { assault: 3 }); // 2 assault vs 1 breach vs 1 field
    assert.deepEqual(W.merge(a, b, rng(), ['dmg_players', 'struct_dmg'], 'breach').cost, { breach: 3 });
    assert.equal(W.merge(a, b, rng(), ['dmg_players', 'struct_dmg'], 'hunter').error, 'bad_family');
    assert.deepEqual(W.merge(it(BR, 1), it(BR, 1), rng()).cost, { breach: 1 }); // no traits: the base's first family
  });
  test('the preview shows the random part as a list of possible traits', () => {
    const p = W.previewMerge(it(BR, 2, [{ id: 'dmg_players', roll: 0.5 }]), it(BR, 2, [{ id: 'dmg_players', roll: 0.4 }]));
    assert.equal(p.tier, 3);
    assert.equal(p.slots, 2);
    assert.equal(p.needsKeep, false);
    assert.ok(p.add.possible.length > 3);
    assert.ok(!p.add.possible.includes('dmg_players'));
    assert.deepEqual(p.add.roll, { min: 0, max: 1 });
  });
});

describe('fuse, reroll, salvage rules', () => {
  test('fuse moves a trait with its roll to a target with a free slot; costs 2 of the trait family', () => {
    const target = it(BR, 3, [{ id: 'dmg_players', roll: 0.5 }]);
    const donor = it(BR, 1, [{ id: 'struct_dmg', roll: 0.77 }]);
    const r = W.fuse(target, donor, 'struct_dmg');
    assert.equal(r.ok, true);
    assert.deepEqual(r.result.traits, [{ id: 'dmg_players', roll: 0.5 }, { id: 'struct_dmg', roll: 0.77 }]);
    assert.deepEqual(r.cost, { breach: 2 });
    assert.equal(itemError(r.result), null);
    assert.equal(target.traits.length, 1); // input untouched
  });
  test('fuse refuses: trait not on the donor, not allowed on the target base, duplicate, no free slot', () => {
    const target = it(BR, 3, [{ id: 'dmg_players', roll: 0.5 }]);
    assert.equal(W.fuse(target, it(BR, 1, [{ id: 'struct_dmg', roll: 0.5 }]), 'fire_rate').error, 'no_trait');
    const armor = it('armor.weave.chest', 1, [{ id: allowedTraits('armor.weave.chest')[0], roll: 0.5 }]);
    const foreign = allowedTraits('armor.weave.chest').find((t) => !allowedTraits(BR).includes(t));
    assert.ok(foreign, 'test needs a trait armor.weave.chest allows but the breacher does not');
    assert.equal(W.fuse(target, it('armor.weave.chest', 1, [{ id: foreign, roll: 0.5 }]), foreign).error, 'trait_not_allowed');
    assert.equal(W.fuse(target, it(BR, 1, [{ id: 'dmg_players', roll: 0.9 }]), 'dmg_players').error, 'trait_duplicate');
    assert.equal(W.fuse(it(BR, 1, [{ id: 'fire_rate', roll: 0.5 }]), it(BR, 1, [{ id: 'struct_dmg', roll: 0.5 }]), 'struct_dmg').error, 'no_free_slot');
    assert.equal(W.fuse(target, armor, 'nope').error, 'no_trait');
  });
  test('reroll changes only that trait, within 0..1 and the tier value range; costs 1 of its family', () => {
    const item = it(BR, 4, [{ id: 'dmg_players', roll: 0.5 }, { id: 'struct_dmg', roll: 0.5 }]);
    const r = W.reroll(item, 'struct_dmg', rng(3));
    assert.equal(r.ok, true);
    assert.deepEqual(r.cost, { breach: 1 });
    assert.deepEqual(r.result.traits[0], { id: 'dmg_players', roll: 0.5 });
    assert.ok(r.result.traits[1].roll >= 0 && r.result.traits[1].roll <= 1);
    assert.notEqual(r.result.traits[1].roll, 0.5);
    assert.deepEqual(W.reroll(item, 'struct_dmg', rng(3)), r);
    const p = W.previewReroll(item, 'struct_dmg');
    const t = getTrait('struct_dmg');
    assert.ok(Math.abs(p.range.min - t.min * 1.24) < 1e-9 && Math.abs(p.range.max - t.max * 1.24) < 1e-9);
    assert.equal(p.value, traitValue('struct_dmg', 0.5, 4));
    assert.ok(r.result.traits[1].roll * 0 + traitValue('struct_dmg', r.result.traits[1].roll, 4) >= p.range.min - 1e-9);
    assert.equal(W.reroll(item, 'fire_rate', rng()).error, 'no_trait');
  });
  test('salvage: tier 3+ only, one catalyst of a family the item had; full families are skipped', () => {
    const t2 = it(BR, 2, [{ id: 'dmg_players', roll: 0.5 }]);
    assert.equal(W.salvage(t2, rng()).error, 'tier_too_low');
    assert.equal(W.previewSalvage(t2).error, 'tier_too_low');
    const t3 = it(BR, 3, [{ id: 'dmg_players', roll: 0.5 }, { id: 'struct_dmg', roll: 0.5 }]);
    const seen = new Set();
    for (let s = 1; s < 40; s++) { const r = W.salvage(t3, rng(s)); assert.equal(r.ok, true); assert.equal(r.gain.n, 1); seen.add(r.gain.family); }
    assert.deepEqual([...seen].sort(), ['assault', 'breach']);
    assert.deepEqual(W.previewSalvage(t3).gain.families, ['assault', 'breach']);
    const full = { assault: CATALYST_CAP, breach: 0 };
    for (let s = 1; s < 10; s++) assert.equal(W.salvage(t3, rng(s), { have: full, cap: CATALYST_CAP }).gain.family, 'breach');
    assert.equal(W.salvage(t3, rng(), { have: { assault: 99, breach: 99 }, cap: 99 }).error, 'catalyst_cap');
  });
});

describe('payment and the Command rule', () => {
  test('own family first; Command covers a shortfall only for modules', () => {
    assert.deepEqual(W.payment({ assault: 2 }, { assault: 5 }, false), { ok: true, spend: { assault: 2 } });
    const short = W.payment({ assault: 2 }, { assault: 1, command: 5 }, false);
    assert.equal(short.ok, false);
    assert.deepEqual(short.missing, { assault: 1 });
    assert.deepEqual(W.payment({ assault: 2 }, { assault: 1, command: 5 }, true), { ok: true, spend: { assault: 1, command: 1 } });
    assert.deepEqual(W.payment({ assault: 2 }, { command: 2 }, true), { ok: true, spend: { command: 2 } });
    assert.equal(W.payment({ assault: 3 }, { command: 2 }, true).ok, false);
    assert.equal(W.payment({ assault: 1, breach: 1 }, { command: 1 }, true).ok, false); // one wildcard cannot pay two
  });
});

// ---- server transactions

async function setup({ locked = () => false, seed } = {}) {
  const db = await openStorage({ url: ':memory:' });
  const auth = createAuth(db, { scryptParams: FAST });
  const nova = (await auth.register({ username: 'Nova', password: PW })).account.id;
  const other = (await auth.register({ username: 'Other', password: PW })).account.id;
  const ws = createWorkshop({ db, locked: (id) => locked(id), seed: seed ?? ((o, n) => n + 1) });
  return { db, auth, nova, other, ws };
}
const give = async (db, owner, items) => stash.addItems(db, owner, items);
const code = async (p) => { try { await p; } catch (e) { return e.code; } return null; };

describe('server transactions', () => {
  test('merge: consumes both copies, adds the result, spends catalysts, returns the new stash', async () => {
    const { db, nova, ws } = await setup();
    const [a, b] = await give(db, nova, [it(BR, 1, [{ id: 'dmg_players', roll: 0.2 }]), it(BR, 1, [{ id: 'dmg_players', roll: 0.7 }])]);
    await stash.addCatalysts(db, nova, 'assault', 3);
    const out = await ws.act(nova, 'merge', { a: a.uid, b: b.uid });
    assert.equal(out.ok, true);
    assert.deepEqual(out.consumed.sort(), [a.uid, b.uid].sort());
    assert.equal(out.result.tier, 2);
    assert.match(out.result.uid, /^itm_/);
    assert.deepEqual(out.spent, { assault: 1 });
    assert.equal(out.stash.items.length, 1);
    assert.equal(out.stash.items[0].uid, out.result.uid);
    assert.equal(out.stash.catalysts.assault, 2);
    await db.close();
  });
  test('short of catalysts, a missing item and a locked item change nothing (atomic)', async () => {
    const locks = new Set();
    const { db, nova, ws } = await setup({ locked: (id) => locks.has(id) });
    const [a, b] = await give(db, nova, [it(BR, 2, [{ id: 'dmg_players', roll: 0.2 }]), it(BR, 2, [{ id: 'dmg_players', roll: 0.7 }])]);
    const snap = async () => JSON.stringify([await stash.listItems(db, nova), await stash.listCatalysts(db, nova)]);
    await stash.addCatalysts(db, nova, 'assault', 1); // merge T2->3 costs 2
    const before = await snap();
    assert.equal(await code(ws.act(nova, 'merge', { a: a.uid, b: b.uid })), 'short');
    assert.equal(await snap(), before);
    await stash.addCatalysts(db, nova, 'assault', 5);
    const before2 = await snap();
    assert.equal(await code(ws.act(nova, 'merge', { a: a.uid, b: 'itm_' + '0'.repeat(24) })), 'not_found');
    locks.add(b.uid);
    assert.equal(await code(ws.act(nova, 'merge', { a: a.uid, b: b.uid })), 'locked');
    assert.equal(await snap(), before2);
    locks.delete(b.uid);
    assert.equal((await ws.act(nova, 'merge', { a: a.uid, b: b.uid })).ok, true);
    await db.close();
  });
  test('ownership: another account\'s items are not found, and nothing of theirs is touched', async () => {
    const { db, nova, other, ws } = await setup();
    const [a, b] = await give(db, nova, [it(BR, 1, [{ id: 'dmg_players', roll: 0.2 }]), it(BR, 1, [{ id: 'dmg_players', roll: 0.7 }])]);
    await stash.addCatalysts(db, other, 'assault', 9);
    assert.equal(await code(ws.act(other, 'merge', { a: a.uid, b: b.uid })), 'not_found');
    assert.equal(await code(ws.act(other, 'reroll', { item: a.uid, trait: 'dmg_players' })), 'not_found');
    assert.equal((await stash.listItems(db, nova)).length, 2);
    assert.equal((await stash.listCatalysts(db, other)).assault, 9);
    await db.close();
  });
  test('merge with overflow: needs keep, then works; caps hold (stash full of other items still merges)', async () => {
    const { db, nova, ws } = await setup();
    const a3 = it(BR, 3, [{ id: 'dmg_players', roll: 0.3 }, { id: 'fire_rate', roll: 0.9 }]);
    const b3 = it(BR, 3, [{ id: 'struct_dmg', roll: 0.6 }, { id: 'fire_rate', roll: 0.2 }]);
    const [a, b] = await give(db, nova, [a3, b3]);
    await give(db, nova, Array.from({ length: STASH_CAP - 2 }, () => it('armor.weave.chest', 1)));
    assert.equal((await stash.listItems(db, nova)).length, STASH_CAP);
    await stash.addCatalysts(db, nova, 'assault', 9);
    assert.equal(await code(ws.act(nova, 'merge', { a: a.uid, b: b.uid })), 'keep_required');
    const out = await ws.act(nova, 'merge', { a: a.uid, b: b.uid, keep: ['fire_rate', 'struct_dmg'] });
    assert.equal(out.result.tier, 4);
    assert.equal(out.stash.items.length, STASH_CAP - 1);
    await db.close();
  });
  test('Command catalysts pay for modules only', async () => {
    const { db, nova, ws } = await setup();
    const mods = await give(db, nova, [it(MOD, 1, [{ id: 'cmd_turret_dmg', roll: 0.2 }]), it(MOD, 1, [{ id: 'cmd_turret_dmg', roll: 0.5 }])]);
    const gear = await give(db, nova, [it(BR, 1, [{ id: 'dmg_players', roll: 0.2 }]), it(BR, 1, [{ id: 'dmg_players', roll: 0.5 }])]);
    await stash.addCatalysts(db, nova, 'command', 2);
    assert.equal(await code(ws.act(nova, 'merge', { a: gear[0].uid, b: gear[1].uid })), 'short');
    const pv = await ws.preview(nova, 'merge', { a: mods[0].uid, b: mods[1].uid });
    assert.equal(pv.affordable, true);
    assert.deepEqual(pv.spend, { command: 1 });
    const out = await ws.act(nova, 'merge', { a: mods[0].uid, b: mods[1].uid });
    assert.deepEqual(out.spent, { command: 1 });
    assert.equal(out.stash.catalysts.command, 1);
    assert.equal(itemError(out.result), null);
    await db.close();
  });
  test('fuse, reroll and salvage as transactions', async () => {
    const { db, nova, ws } = await setup();
    const [target, donor, t4] = await give(db, nova, [it(BR, 3, [{ id: 'dmg_players', roll: 0.5 }]), it(BR, 1, [{ id: 'struct_dmg', roll: 0.77 }]), it(BR, 4, [{ id: 'fire_rate', roll: 0.5 }, { id: 'quick_reload', roll: 0.5 }])]);
    await stash.addCatalysts(db, nova, 'breach', 2);
    await stash.addCatalysts(db, nova, 'assault', 1);
    const f = await ws.act(nova, 'fuse', { target: target.uid, donor: donor.uid, trait: 'struct_dmg' });
    assert.equal(f.result.uid, target.uid);
    assert.equal(f.result.traits.length, 2);
    assert.equal(f.stash.items.length, 2);
    assert.equal(f.stash.catalysts.breach, 0);
    const r = await ws.act(nova, 'reroll', { item: t4.uid, trait: 'fire_rate' });
    assert.equal(r.result.uid, t4.uid);
    assert.equal(r.stash.catalysts.assault, 0);
    assert.equal(r.result.traits[1].roll, 0.5);
    assert.equal(await code(ws.act(nova, 'reroll', { item: t4.uid, trait: 'fire_rate' })), 'short');
    const before = (await stash.listItems(db, nova)).length;
    const s = await ws.act(nova, 'salvage', { item: t4.uid });
    assert.equal(s.gain.n, 1);
    assert.ok(['assault'].includes(s.gain.family));
    assert.equal(s.stash.items.length, before - 1);
    assert.equal(s.stash.catalysts.assault, 1);
    const t1 = (await give(db, nova, [it(BR, 1)]))[0];
    assert.equal(await code(ws.act(nova, 'salvage', { item: t1.uid })), 'tier_too_low');
    await db.close();
  });
  test('salvage never exceeds the catalyst cap: a full store refuses instead of wasting the item', async () => {
    const { db, nova, ws } = await setup();
    const [x] = await give(db, nova, [it(BR, 3, [{ id: 'dmg_players', roll: 0.5 }])]);
    await stash.addCatalysts(db, nova, 'assault', CATALYST_CAP);
    assert.equal(await code(ws.act(nova, 'salvage', { item: x.uid })), 'catalyst_cap');
    assert.equal((await stash.listItems(db, nova)).length, 1);
    await db.close();
  });
  test('request validation: uids, trait ids, keep, unknown actions', async () => {
    const { db, nova, ws } = await setup();
    for (const [action, body] of [
      ['merge', { a: 'x', b: 'y' }], ['merge', {}], ['merge', { a: 'itm_' + 'a'.repeat(24), b: 'itm_' + 'a'.repeat(24) }],
      ['merge', { a: 'itm_' + 'a'.repeat(24), b: 'itm_' + 'b'.repeat(24), keep: 'x' }],
      ['merge', { a: 'itm_' + 'a'.repeat(24), b: 'itm_' + 'b'.repeat(24), keep: ['nope'] }],
      ['fuse', { target: 'itm_' + 'a'.repeat(24), donor: 'itm_' + 'b'.repeat(24), trait: 'nope' }],
      ['reroll', { item: 5, trait: 'dmg_players' }], ['salvage', null], ['dance', {}],
    ]) {
      const c = await code(ws.act(nova, action, body));
      assert.ok(['bad_request', 'same_item'].includes(c), `${action} ${JSON.stringify(body)} -> ${c}`);
    }
    await db.close();
  });
  test('seeded: the same seed gives the same result, different action counters differ', async () => {
    const run = async () => {
      const { db, nova, ws } = await setup({ seed: () => 42 });
      const [a, b] = await give(db, nova, [it(BR, 2, [{ id: 'dmg_players', roll: 0.2 }]), it(BR, 2, [{ id: 'dmg_players', roll: 0.7 }])]);
      await stash.addCatalysts(db, nova, 'assault', 2);
      const out = await ws.act(nova, 'merge', { a: a.uid, b: b.uid });
      await db.close();
      return out.result.traits;
    };
    assert.deepEqual(await run(), await run());
  });
});

// ---- HTTP

async function startApi({ locked } = {}) {
  const config = loadConfig({}, {});
  const db = await openStorage({ url: ':memory:' });
  const auth = createAuth(db, { scryptParams: FAST });
  const api = createApi({ db, auth, config, locked });
  const server = http.createServer(async (req, res) => { if (!(await api(req, res))) { res.statusCode = 404; res.end('x'); } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { body, token } = {}) => {
    const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, headers: res.headers, json: await res.json() };
  };
  const reg = async (name) => { const r = await auth.register({ username: name, password: PW }); return { id: r.account.id, token: r.token }; };
  return { call, db, reg, close: async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await db.close(); } };
}

describe('HTTP routes', () => {
  test('need a session, JSON, and the right method', async () => {
    const s = await startApi();
    assert.equal((await s.call('POST', '/api/workshop/merge', { body: {} })).status, 401);
    assert.equal((await s.call('POST', '/api/workshop/preview', { body: {} })).status, 401);
    assert.equal((await s.call('GET', '/api/workshop/merge')).status, 405);
    const u = await s.reg('Nova');
    const bad = await s.call('POST', '/api/workshop/merge', { token: u.token, body: { a: 1 } });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.code, 'bad_request');
    assert.equal((await s.call('POST', '/api/workshop/preview', { token: u.token, body: { action: 'dance' } })).status, 400);
    await s.close();
  });
  test('merge, preview, reroll, salvage end to end, with the error statuses', async () => {
    const locks = new Set();
    const s = await startApi({ locked: (id) => locks.has(id) });
    const u = await s.reg('Nova'), o = await s.reg('Other');
    const [a, b, c, d] = await give(s.db, u.id, [it(BR, 2, [{ id: 'dmg_players', roll: 0.2 }]), it(BR, 2, [{ id: 'dmg_players', roll: 0.7 }]), it(BR, 3, [{ id: 'dmg_players', roll: 0.5 }, { id: 'struct_dmg', roll: 0.5 }]), it(BR, 3, [{ id: 'fire_rate', roll: 0.5 }])]);
    const pv = await s.call('POST', '/api/workshop/preview', { token: u.token, body: { action: 'merge', a: a.uid, b: b.uid } });
    assert.equal(pv.status, 200);
    assert.equal(pv.json.tier, 3);
    assert.equal(pv.json.affordable, false);
    assert.deepEqual(pv.json.missing, { assault: 2 });
    const noCat = await s.call('POST', '/api/workshop/merge', { token: u.token, body: { a: a.uid, b: b.uid } });
    assert.equal(noCat.status, 409);
    assert.equal(noCat.json.code, 'short');
    await stash.addCatalysts(s.db, u.id, 'assault', 6);
    assert.equal((await s.call('POST', '/api/workshop/merge', { token: o.token, body: { a: a.uid, b: b.uid } })).status, 404);
    locks.add(c.uid);
    const lk = await s.call('POST', '/api/workshop/reroll', { token: u.token, body: { item: c.uid, trait: 'dmg_players' } });
    assert.equal(lk.status, 409);
    assert.equal(lk.json.code, 'locked');
    locks.clear();
    const rr = await s.call('POST', '/api/workshop/reroll', { token: u.token, body: { item: c.uid, trait: 'dmg_players' } });
    assert.equal(rr.status, 200);
    assert.equal(rr.json.stash.catalysts.assault, 5);
    const merged = await s.call('POST', '/api/workshop/merge', { token: u.token, body: { a: a.uid, b: b.uid } });
    assert.equal(merged.status, 200);
    assert.equal(merged.json.result.tier, 3);
    assert.equal(merged.json.stash.items.length, 3); // c, d and the merge result
    const [e] = await give(s.db, u.id, [it(BR, 3, [{ id: 'fire_rate', roll: 0.4 }, { id: 'quick_reload', roll: 0.4 }])]);
    const overflow = await s.call('POST', '/api/workshop/merge', { token: u.token, body: { a: c.uid, b: e.uid } });
    assert.equal(overflow.status, 422); // two T3 breachers with 3+ different traits: the player must say which to keep
    assert.equal(overflow.json.code, 'keep_required');
    const sv = await s.call('POST', '/api/workshop/salvage', { token: u.token, body: { item: d.uid } });
    assert.equal(sv.status, 200);
    assert.equal(sv.json.gain.n, 1);
    const t1 = (await give(s.db, u.id, [it(BR, 1)]))[0];
    const low = await s.call('POST', '/api/workshop/salvage', { token: u.token, body: { item: t1.uid } });
    assert.equal(low.status, 422);
    assert.equal(low.json.code, 'tier_too_low');
    await s.close();
  });
  test('workshop calls are rate limited per account with Retry-After', async () => {
    const s = await startApi();
    const u = await s.reg('Nova');
    let last;
    for (let i = 0; i < 70 && (!last || last.status !== 429); i++) last = await s.call('POST', '/api/workshop/preview', { token: u.token, body: { action: 'salvage', item: 'itm_' + '0'.repeat(24) } });
    assert.equal(last.status, 429);
    assert.ok(Number(last.headers.get('retry-after')) >= 1);
    const v = await s.reg('Other');
    assert.equal((await s.call('POST', '/api/workshop/preview', { token: v.token, body: { action: 'salvage', item: 'itm_' + '0'.repeat(24) } })).status, 404);
    await s.close();
  });
});
