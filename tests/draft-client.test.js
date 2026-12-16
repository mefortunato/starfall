// P5.3 client: the pure parts of the draft screen and the brought-gear choice on the pre-deploy screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { poolModel, orderModel, resultModel } from '../client/src/draft-view-logic.js';
import { bringModel, remembered } from '../client/src/predeploy.js';
import { itemLabel } from '../client/src/item-label.js';
import { DRAFT } from '../shared/game/draft-data.js';

const stash = {
  cap: 60,
  items: [
    { uid: 'itm_01', base: 'implant.optic', tier: 2, traits: [] },
    { uid: 'itm_02', base: 'implant.reflex', tier: 1, traits: [] },
    { uid: 'itm_03', base: 'implant.reflex', tier: 5, traits: [] },
  ],
};

test('itemLabel names an item with its tier, rating and colour', () => {
  const l = itemLabel(stash.items[0]);
  assert.match(l.tierName, /\w/);
  assert.equal(l.tier, 2);
  assert.ok(l.rating >= 1);
  assert.match(l.color, /^#/);
});

test('bringModel: budget used, locked rows, the reason a choice is refused, Fresh', () => {
  const none = bringModel(stash, 8, []);
  assert.equal(none.rows.length, 3);
  assert.equal(none.fresh, false);
  assert.equal(none.rows.find((r) => r.uid === 'itm_03').locked, true, 'a Relic is over a Skirmish budget on its own');
  assert.equal(none.rows.find((r) => r.uid === 'itm_01').locked, false);
  const some = bringModel(stash, 8, ['itm_01', 'itm_02']);
  assert.equal(some.count, 2);
  assert.ok(some.used.gear > 0 && some.used.gear <= 8);
  assert.equal(some.error, '');
  assert.equal(some.rows.filter((r) => r.on).length, 2);
  assert.equal(bringModel(stash, 0, ['itm_01']).fresh, true);
  assert.notEqual(bringModel(stash, 8, ['itm_03']).error, '');
  assert.equal(bringModel(stash, Infinity, ['itm_03', 'itm_01']).error, '');
  assert.equal(bringModel(stash, 8, []).max, DRAFT.bring.maxItems);
  assert.equal(bringModel({ items: [{ uid: 'x', base: 'nope', tier: 1, traits: [] }] }, 8, []).rows.length, 0, 'unknown bases are skipped');
});

test('remembered keeps the last choice only while it is in the stash and fits', () => {
  const mem = new Map();
  const store = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.deepEqual(remembered(stash, 8, store), []);
  store.setItem('starfall.bring', JSON.stringify(['itm_01', 'gone']));
  assert.deepEqual(remembered(stash, 8, store), ['itm_01']);
  store.setItem('starfall.bring', JSON.stringify(['itm_03']));
  assert.deepEqual(remembered(stash, 8, store), [], 'over the budget now');
  store.setItem('starfall.bring', '{junk');
  assert.deepEqual(remembered(stash, 8, store), []);
});

test('draft rows: pool buttons only on your turn, order states, result lists', () => {
  const pool = [{ id: 1, src: 'found', item: stash.items[0] }, { id: 2, src: 'brought', item: stash.items[1] }];
  assert.equal(poolModel(pool, true).every((r) => r.pickable), true);
  assert.equal(poolModel(pool, false).some((r) => r.pickable), false);
  const order = [{ id: 7, name: 'Ann', score: 9, bot: false }, { id: 8, name: 'Bo', score: 4, bot: false }, { id: 3, name: 'Mira', score: 0, bot: true }];
  const rows = orderModel(order, 8, [{ id: 7, item: stash.items[0], auto: true }], 7);
  assert.deepEqual(rows.map((r) => r.state), ['done', 'now', 'wait']);
  assert.equal(rows[0].me, true);
  assert.equal(rows[0].auto, true);
  assert.ok(rows[0].pick.name);
  const r = resultModel({ saved: true, dropped: 1, won: true, kept: [{ suid: 'a', fate: 'kept', item: stash.items[0] }], lost: [{ suid: 'b', fate: 'forfeit', item: stash.items[1] }], banked: [stash.items[2]], picked: [stash.items[0]] });
  assert.equal(r.saved, true);
  assert.equal(r.kept.length, 1);
  assert.equal(r.lost[0].fate, 'forfeit');
  assert.equal(r.banked.length, 1);
  assert.equal(resultModel(null), null);
});
