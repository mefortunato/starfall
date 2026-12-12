import test from 'node:test';
import assert from 'node:assert/strict';
import { bankable, splitItems, inReach, channelFill, channelLeft } from '../client/src/vault-view-logic.js';
import { BUILD_MENU, STRUCTURES } from '../shared/game/data.js';
import { BUILD_EXTRA_KEYS, VAULT_UI } from '../client/src/vault-view-data.js';

test('bankable lists pack then equipped items and skips empty slots and modules', () => {
  const inv = { pack: [null, { uid: 'a' }, { uid: 'b' }], eq: { armor: [{ uid: 'c' }], implant: [null, { uid: 'd' }] }, mods: { x: { uid: 'm' } } };
  assert.deepEqual(bankable(inv).map((e) => [e.item.uid, e.where]), [['a', 'pack'], ['b', 'pack'], ['c', 'eq'], ['d', 'eq']]);
  assert.deepEqual(bankable(null), []);
});

test('splitItems puts the viewer\'s own items first', () => {
  const r = splitItems([{ id: 1, by: 2 }, { id: 2, by: 7 }, { id: 3, by: 7 }], 7);
  assert.deepEqual(r.mine.map((e) => e.id), [2, 3]);
  assert.deepEqual(r.all.map((e) => e.id), [2, 3, 1]);
});

test('inReach measures from the footprint edge', () => {
  const v = { x: 0, z: 0 };
  assert.ok(inReach({ x: 8.4, z: 0 }, v, 3.4, 5));
  assert.ok(!inReach({ x: 8.5, z: 0 }, v, 3.4, 5));
  assert.ok(!inReach(null, v, 3.4, 5));
});

test('channel progress clamps', () => {
  assert.equal(channelFill(10, 4, 12), 0.5);
  assert.equal(channelFill(10, 4, 20), 1);
  assert.equal(channelFill(10, 4, 5), 0);
  assert.equal(channelLeft(10, 4, 11.2), 3);
  assert.equal(channelLeft(10, 4, 30), 0);
});

test('the vault is in the build menu with a key of its own past the tenth entry', () => {
  const i = BUILD_MENU.indexOf('vault');
  assert.ok(i >= 10, 'digits only reach 10 entries');
  assert.ok(BUILD_EXTRA_KEYS.vault.code && BUILD_EXTRA_KEYS.vault.label);
  assert.equal(BUILD_MENU.indexOf('depot'), 9);
  assert.ok(STRUCTURES.vault.blurb);
  assert.match(VAULT_UI.note(4), /4 s/);
});
