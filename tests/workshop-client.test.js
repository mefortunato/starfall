// P6.3: the workshop screen's logic (no DOM): selection rules, request bodies, preview and result text, the catalyst and grid
// models and the controller against a fake API (stale previews dropped, rate limit retry, locked probe, confirm updates the stash).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  newSelection, pickItem, clearSlot, setTrait, toggleKeep, requestBody, pruneSelection, traitChoices, catalystModel, gridModel, cardModel,
  previewModel, resultLine, amountsText, errorMessage, createWorkshopController,
} from '../client/src/workshop-view-logic.js';
import { MODES, MODE_INFO, CATALYST_FAMILIES, STASH_SLOTS, CATALYST_CAP } from '../client/src/workshop-data.js';
import { CATALYST_FAMILIES as SERVER_FAMILIES, STASH_CAP, CATALYST_CAP as SERVER_CAP } from '../server/account-data.js';
import { createWorkshop } from '../server/workshop.js';
const ACTIONS = createWorkshop({ db: null }).ACTIONS;
import { createAccount } from '../client/src/account.js';

const it = (uid, base, tier, traits = []) => ({ uid, base, tier, traits });
const stash = (items, catalysts = {}) => ({ cap: 60, catalystCap: 99, items, catalysts: { assault: 0, precision: 3, ...catalysts } });
const A = it('itm_a', 'armor.weave.chest', 2, [{ id: 'headshot', roll: 0.42 }]);
const B = it('itm_b', 'armor.weave.chest', 2, [{ id: 'tight_spread', roll: 0.5 }]);

test('client data matches the server', () => {
  assert.deepEqual([...MODES].sort(), [...ACTIONS].sort());
  assert.deepEqual([...CATALYST_FAMILIES].sort(), [...SERVER_FAMILIES].sort());
  assert.equal(STASH_SLOTS, STASH_CAP);
  assert.equal(CATALYST_CAP, SERVER_CAP);
  for (const m of MODES) assert.ok(MODE_INFO[m].slots.length >= 1);
});

test('picking fills slots in order, toggles off, and replaces the last when full', () => {
  let s = newSelection('merge');
  s = pickItem(s, 'x'); s = pickItem(s, 'y');
  assert.deepEqual(s.picks, { a: 'x', b: 'y' });
  s = pickItem(s, 'z');
  assert.deepEqual(s.picks, { a: 'x', b: 'z' });
  s = pickItem(s, 'x');
  assert.deepEqual(s.picks, { b: 'z' });
  s = pickItem(s, 'w');
  assert.deepEqual(s.picks, { a: 'w', b: 'z' });
  assert.deepEqual(clearSlot(s, 'a').picks, { b: 'z' });
});

test('request bodies need every part and only send what the server accepts', () => {
  let s = pickItem(pickItem(newSelection('merge'), 'a'), 'b');
  assert.deepEqual(requestBody(s), { a: 'a', b: 'b' });
  s = toggleKeep(s, 't1');
  assert.deepEqual(requestBody(s, 2), { a: 'a', b: 'b' }, 'a partial keep list is not sent');
  s = toggleKeep(s, 't2');
  assert.deepEqual(requestBody(s, 2), { a: 'a', b: 'b', keep: ['t1', 't2'] });
  assert.deepEqual(requestBody({ ...s, family: 'precision' }, 2).family, 'precision');
  let f = pickItem(pickItem(newSelection('fuse'), 't'), 'd');
  assert.equal(requestBody(f), null, 'fuse needs a trait');
  assert.deepEqual(requestBody(setTrait(f, 'headshot')), { target: 't', donor: 'd', trait: 'headshot' });
  let r = pickItem(newSelection('reroll'), 'i');
  assert.equal(requestBody(r), null);
  assert.deepEqual(requestBody(setTrait(r, 'headshot')), { item: 'i', trait: 'headshot' });
  assert.deepEqual(requestBody(pickItem(newSelection('salvage'), 'i')), { item: 'i' });
  assert.equal(requestBody(newSelection('salvage')), null);
});

test('trait choices come from the donor (fuse) or the item (reroll); prune drops what left the stash', () => {
  const st = stash([A, B]);
  let f = pickItem(pickItem(newSelection('fuse'), 'itm_a'), 'itm_b');
  assert.deepEqual(traitChoices(f, st).map((t) => t.id), ['tight_spread']);
  f = setTrait(f, 'tight_spread');
  assert.equal(pruneSelection(f, st).trait, 'tight_spread');
  const gone = pruneSelection(f, stash([A]));
  assert.deepEqual(gone.picks, { target: 'itm_a' });
  assert.equal(gone.trait, null);
  assert.deepEqual(traitChoices(pickItem(newSelection('reroll'), 'itm_a'), st).map((t) => t.name), ['Marksman']);
});

test('catalyst and grid models', () => {
  const cm = catalystModel(stash([], { command: 2, bulwark: 99 }));
  assert.equal(cm.length, 9);
  assert.equal(cm.find((c) => c.family === 'precision').n, 3);
  assert.equal(cm.find((c) => c.family === 'bulwark').full, true);
  assert.equal(cm.at(-1).family, 'command');
  const g = gridModel(stash([A, B]), pickItem(newSelection('merge'), 'itm_b'), new Set(['itm_a']));
  assert.equal(g.cells.length, 60);
  assert.equal(g.count, 2);
  assert.equal(g.cells[0].locked, true);
  assert.equal(g.cells[1].slot, 'a');
  assert.equal(g.cells[2].empty, true);
  const c = cardModel(A);
  assert.equal(c.traits[0].text, 'Marksman 0.42');
  assert.equal(c.traits[0].familyName, 'Precision');
  assert.equal(c.tierName, 'Refined');
});

test('preview text covers cost, ranges, random parts and missing catalysts', () => {
  const st = stash([A, B]);
  const m = previewModel('reroll', { ok: true, action: 'reroll', cost: { precision: 1 }, consumes: [], spend: { precision: 1 }, missing: null, affordable: true, roll: 0.42, value: 0.15, range: { min: 0.1, max: 0.3 } }, st);
  assert.equal(m.cost, 'Cost: Precision 1');
  assert.ok(m.lines.some((l) => /0\.42/.test(l)) && m.lines.some((l) => /0\.1 to 0\.3/.test(l)));
  assert.equal(m.problem, '');
  const bad = previewModel('fuse', { ok: true, action: 'fuse', cost: { precision: 2 }, consumes: ['itm_b'], spend: null, missing: { precision: 2 }, affordable: false, traits: [{ id: 'headshot', roll: 0.42 }, { id: 'tight_spread', roll: 0.5 }], moved: { id: 'tight_spread', roll: 0.5 } }, st);
  assert.match(bad.problem, /Not affordable: missing Precision 2/);
  assert.ok(bad.lines.some((l) => /Uses up: Aurex Weave/.test(l)));
  const merge = previewModel('merge', { ok: true, action: 'merge', tier: 3, slots: 2, family: 'precision', cost: { precision: 2 }, traits: [{ id: 'headshot', roll: 0.42 }], needsKeep: false, keepCount: null, families: ['precision'], add: { possible: ['a', 'b', 'c'], roll: { min: 0, max: 1 } }, consumes: ['itm_a', 'itm_b'], spend: { precision: 2 }, missing: null, affordable: true }, st);
  assert.ok(merge.lines.some((l) => /tier 3 Superior, 2 trait slots/.test(l)));
  assert.ok(merge.lines.some((l) => /Plus one random trait: 3 possible, roll 0\.00 to 1\.00/.test(l)));
  const wild = previewModel('reroll', { cost: { precision: 1 }, spend: { command: 1 }, affordable: true, roll: 0, value: 1, range: { min: 0, max: 1 } }, st);
  assert.match(wild.spend, /Pays with: Command 1/);
  const salv = previewModel('salvage', { cost: {}, consumes: ['itm_a'], spend: {}, affordable: true, gain: { families: ['precision', 'bulwark'], n: 1 } }, st);
  assert.ok(salv.lines[0].includes('one of Precision, Bulwark (random)'));
  assert.equal(salv.cost, 'Cost: free');
  assert.equal(amountsText({ a: 0 }), '');
});

test('result lines', () => {
  assert.equal(resultLine('reroll', { before: 0.42, after: 0.61, result: A }, { trait: 'headshot' }), 'Reroll: Marksman (Precision) 0.42 → 0.61');
  assert.match(resultLine('salvage', { gain: { family: 'precision', n: 4 }, stash: stash([]) }), /Salvage: \+1 Precision catalyst \(now 3\)/);
  assert.match(resultLine('merge', { result: it('n', 'armor.weave.chest', 3, []), added: { id: 'headshot', roll: 0.5 } }), /tier 3 Superior and a new trait: Marksman 0.50/);
  assert.match(resultLine('fuse', { result: it('t', 'armor.weave.chest', 2, [{ id: 'headshot', roll: 0.4 }, { id: 'tight_spread', roll: 0.5 }]) }), /Steady Hands 0.50 moved onto Aurex Weave/);
});

test('error texts', () => {
  assert.equal(errorMessage({ status: 409, json: { error: 'Not enough catalysts.' } }), 'Not enough catalysts.');
  assert.match(errorMessage({ status: 0, json: null }), /Could not reach/);
  assert.match(errorMessage({ status: 429, json: null, retryAfter: 7 }), /7 s/);
});

/** A fake api: `post` answers from a script keyed by path+action; calls are recorded. */
function fakeApi(handler, initial) {
  const calls = [];
  return { calls, stash: async () => ({ ok: true, stash: initial }), post: async (path, body) => { calls.push({ path, body }); return handler(path, body, calls.length); } };
}
const manual = () => { const q = []; return { schedule: (f, ms) => { q.push({ f, ms }); return q.length; }, cancel: () => {}, q }; };

test('controller: pick, preview, confirm updates the stash and the result line', async () => {
  const before = stash([A], { precision: 3 });
  const after = stash([{ ...A, traits: [{ id: 'headshot', roll: 0.61 }] }], { precision: 2 });
  const api = fakeApi((path, body) => {
    if (path === '/api/workshop/preview') return { ok: true, status: 200, json: { ok: true, action: 'reroll', cost: { precision: 1 }, consumes: [], spend: { precision: 1 }, missing: null, affordable: true, roll: 0.42, value: 0.15, range: { min: 0.1, max: 0.3 } } };
    return { ok: true, status: 200, json: { ok: true, action: 'reroll', cost: { precision: 1 }, spent: { precision: 1 }, consumed: [], result: after.items[0], before: 0.42, after: 0.61, stash: after } };
  }, before);
  const t = manual();
  const c = createWorkshopController({ api, schedule: t.schedule, cancel: t.cancel });
  await c.load();
  c.selectMode('reroll');
  c.pick('itm_a');
  assert.equal(c.state.preview.status, 'idle', 'no preview until the trait is chosen');
  c.chooseTrait('headshot');
  assert.equal(c.state.preview.status, 'loading');
  assert.equal(c.canConfirm(), false);
  await c.previewNow();
  assert.equal(c.state.preview.status, 'ok');
  assert.equal(api.calls[0].body.action, 'reroll');
  assert.equal(c.canConfirm(), true);
  const r = await c.confirm();
  assert.equal(r.ok, true);
  assert.equal(api.calls[1].path, '/api/workshop/reroll');
  assert.deepEqual(api.calls[1].body, { item: 'itm_a', trait: 'headshot' });
  assert.equal(c.state.stash.catalysts.precision, 2);
  assert.match(c.state.result, /Reroll: Marksman \(Precision\) 0\.42 → 0\.61/);
  assert.equal(c.state.sel.picks.item, 'itm_a', 'the item stays picked for another reroll');
});

test('controller: an unaffordable preview cannot be confirmed; a stale preview is dropped', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const api = fakeApi(async (path, body, n) => {
    if (n === 1) await gate;
    return { ok: true, status: 200, json: { ok: true, action: 'salvage', cost: {}, consumes: [body.item], spend: {}, missing: null, affordable: body.item === 'itm_b', gain: { families: ['precision'], n: 1 } } };
  }, stash([A, B]));
  const t = manual();
  const c = createWorkshopController({ api, schedule: t.schedule, cancel: t.cancel });
  await c.load();
  c.selectMode('salvage');
  c.pick('itm_a');
  const first = c.previewNow();
  c.pick('itm_a'); c.pick('itm_b');
  const second = c.previewNow();
  await second;
  release();
  await first;
  assert.equal(c.state.preview.data.consumes[0], 'itm_b', 'the answer for the old pick was ignored');
  assert.equal(c.canConfirm(), true);
  c.pick('itm_b'); c.pick('itm_a');
  await c.previewNow();
  assert.equal(c.canConfirm(), false);
});

test('controller: merge keep choice is sent only when complete', async () => {
  const api = fakeApi((path, body) => {
    const keep = body.keep;
    return { ok: true, status: 200, json: { ok: true, action: 'merge', tier: 3, slots: 2, family: 'precision', cost: { precision: 2 }, traits: keep ? keep.map((id) => ({ id, roll: 0.5 })) : [{ id: 'headshot', roll: 0.4 }, { id: 'tight_spread', roll: 0.5 }, { id: 'x', roll: 0.1 }], needsKeep: !keep, keepCount: 2, /* as the server does: keepCount stays, traits shrink to the kept ones */ families: ['precision'], add: null, consumes: ['itm_a', 'itm_b'], spend: { precision: 2 }, missing: null, affordable: true } };
  }, stash([A, B], { precision: 5 }));
  const t = manual();
  const c = createWorkshopController({ api, schedule: t.schedule, cancel: t.cancel });
  await c.load();
  c.pick('itm_a'); c.pick('itm_b');
  await c.previewNow();
  assert.equal(c.state.preview.data.needsKeep, true);
  assert.equal(c.canConfirm(), false);
  c.chooseKeep('headshot');
  await c.previewNow();
  assert.equal('keep' in api.calls.at(-1).body, false);
  c.chooseKeep('tight_spread');
  await c.previewNow();
  assert.deepEqual(api.calls.at(-1).body.keep, ['headshot', 'tight_spread']);
  assert.equal(c.canConfirm(), true);
  assert.equal(c.state.keepOptions.length, 3, 'the choices stay available once the keep list is complete');
  await c.previewNow();
  assert.deepEqual(api.calls.at(-1).body.keep, ['headshot', 'tight_spread'], 'the list keeps being sent');
});

test('controller: rate limits retry later; a locked item is marked locked', async () => {
  let limited = true;
  const api = fakeApi((path, body) => {
    if (body.action === 'salvage' && body.item === 'itm_b') return { ok: false, status: 409, json: { error: 'That item is in a running match.', code: 'locked' } };
    if (body.action === 'salvage') return { ok: true, status: 200, json: { ok: true, action: 'salvage', cost: {}, consumes: [], spend: {}, affordable: true, gain: { families: ['precision'], n: 1 } } };
    if (limited) { limited = false; return { ok: false, status: 429, json: { error: 'slow', code: 'rate_limited' }, retryAfter: 3 }; }
    return { ok: false, status: 409, json: { error: 'That item is in a running match.', code: 'locked' } };
  }, stash([A, B]));
  const t = manual();
  const c = createWorkshopController({ api, schedule: t.schedule, cancel: t.cancel });
  await c.load();
  c.pick('itm_a'); c.pick('itm_b');
  await c.previewNow();
  assert.equal(c.state.preview.status, 'error');
  assert.match(c.state.preview.error, /waiting 3 s/);
  assert.equal(t.q.at(-1).ms, 3000);
  await c.previewNow();
  assert.equal(c.state.preview.code, 'locked');
  assert.deepEqual([...c.state.locked], ['itm_b']);
  const g = gridModel(c.state.stash, c.state.sel, c.state.locked);
  assert.equal(g.cells[1].locked, true);
  c.pick('itm_b'); // locked items cannot be picked again
  assert.match(c.state.preview.error, /running match/);
});

test('account.post sends the token and survives a dead network', async () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const seen = [];
  const fetchFn = async (path, init) => {
    seen.push({ path, init });
    if (path === '/api/login') return { ok: true, status: 200, json: async () => ({ token: 'tok', account: { username: 'ann' }, expiresAt: Date.now() + 1e6 }) };
    if (path === '/api/boom') throw new Error('down');
    return { ok: false, status: 429, headers: { get: (h) => (h === 'Retry-After' ? '5' : null) }, json: async () => ({ error: 'slow' }) };
  };
  const a = createAccount({ fetchFn, storage });
  assert.equal((await a.post('/api/workshop/preview', {})).status, 401, 'no session, no call');
  await a.login('ann', 'a long enough pass');
  const r = await a.post('/api/workshop/preview', { action: 'salvage' });
  assert.equal(r.retryAfter, 5);
  assert.equal(seen.at(-1).init.headers.Authorization, 'Bearer tok');
  assert.equal(seen.at(-1).init.method, 'POST');
  assert.equal((await a.post('/api/boom', {})).status, 0);
});
