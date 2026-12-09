import test from 'node:test';
import assert from 'node:assert/strict';
import { TEAMWIN } from '../client/src/team-window-data.js';
import { rowOf, sortRows, nextLowest, rowTarget, normalizePrefs, loadPrefs, savePrefs } from '../client/src/team-window-logic.js';
import { COMMANDS } from '../client/src/keybinds.js';

const mate = (id, o = {}) => rowOf({ id: `p${id}`, name: `M${id}`, order: id, hp: 100, max: 100, ...o });

test('row states: ok, low, down, unseen', () => {
  const ok = mate(1);
  assert.equal(ok.state, 'ok'); assert.equal(ok.stage, 0); assert.equal(ok.text, '100 / 100');
  assert.equal(mate(2, { hp: 30 }).stage, 1);
  assert.equal(mate(3, { hp: 10 }).stage, 2);
  const down = mate(4, { alive: false });
  assert.equal(down.state, 'down'); assert.equal(down.text, TEAMWIN.text.down); assert.equal(down.frac, 0);
  assert.equal(mate(5, { hp: undefined }).state, 'unseen');
  assert.equal(mate(6, { seenAgoMs: TEAMWIN.staleMs + 1 }).state, 'unseen');
  assert.equal(mate(7, { me: true, hp: 80 }).state, 'ok'); // my own hp is always known
});

test('sort: me first, then join order; hp mode puts the weakest living first and the down last', () => {
  const rows = [mate(1, { hp: 90 }), mate(2, { me: true }), mate(3, { hp: 20 }), mate(4, { alive: false }), mate(5, { hp: 50 }), mate(6, { hp: undefined })];
  assert.deepEqual(sortRows(rows, 'order').map((r) => r.order), [2, 1, 3, 4, 5, 6]);
  assert.deepEqual(sortRows(rows, 'hp').map((r) => r.order), [2, 3, 5, 1, 6, 4]);
  assert.equal(rows[0].order, 1, 'the input is not reordered');
});

test('next lowest: cycles the living teammates by hp, never me, null when none', () => {
  const rows = [mate(1, { hp: 90 }), mate(2, { me: true, hp: 5 }), mate(3, { hp: 20 }), mate(4, { alive: false, hp: 0 }), mate(5, { hp: 50 })];
  assert.equal(nextLowest(rows, null), 'p3');
  assert.equal(nextLowest(rows, 'p3'), 'p5');
  assert.equal(nextLowest(rows, 'p5'), 'p1');
  assert.equal(nextLowest(rows, 'p1'), 'p3');
  assert.equal(nextLowest(rows, 'p2'), 'p3');
  assert.equal(nextLowest([mate(2, { me: true })], null), null);
});

test('row highlight follows the aim and the fight', () => {
  assert.equal(rowTarget('p1', 'p1', 'p2'), 'aim');
  assert.equal(rowTarget('p2', 'p1', 'p2'), 'fight');
  assert.equal(rowTarget('p1', 'p1', 'p1'), 'fight');
  assert.equal(rowTarget('p3', 'p1', 'p2'), null);
});

test('options: on by default, saved and loaded', () => {
  assert.deepEqual(normalizePrefs(undefined), { on: true, collapsed: null, sort: 'order' });
  assert.equal(normalizePrefs({ sort: 'bogus' }).sort, 'order');
  const store = new Map();
  const ls = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  savePrefs(ls, { on: false, collapsed: true, sort: 'hp' });
  assert.deepEqual(loadPrefs(ls), { on: false, collapsed: true, sort: 'hp' });
});

test('the heal-next key is bindable and unique', () => {
  const cmd = COMMANDS.find((c) => c.id === 'healNext');
  assert.ok(cmd);
  assert.equal(COMMANDS.filter((c) => c.def.includes(cmd.def[0])).length, 1);
});
