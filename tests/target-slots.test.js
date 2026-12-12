// Aim target vs fighting target on the client (DESIGN §16.8, client/src/target-slots.js): the aim follows the fighting
// target until Tab or a click breaks the link, a manual aim stays until cleared, the Q state table, double-click, which
// target an action is sent with, and the migration of the old combat options and key.

import test from 'node:test';
import assert from 'node:assert/strict';
import { TargetSlots, qIntent, classifyClick, actionTarget } from '../client/src/target-slots.js';
import { loadCombatOptions, saveCombatOptions } from '../client/src/systems/auto-attack.js';
import { loadBindings, keysKey, defaultBindings } from '../client/src/keybinds.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };

test('with no manual aim, the aim follows the fighting target', () => {
  const s = new TargetSlots();
  assert.equal(s.aim, null);
  assert.ok(s.linked);
  s.setEngaged('p3');
  assert.equal(s.aim, 'p3');
  s.setEngaged('a12'); // chain combat moved on
  assert.equal(s.aim, 'a12');
  s.setEngaged(null);
  assert.equal(s.aim, null);
});

test('Tab or a click breaks the link; the manual aim stays across fights and time until cleared', () => {
  const s = new TargetSlots();
  s.setEngaged('p3');
  s.select('p4'); // Tab
  assert.equal(s.aim, 'p4');
  assert.ok(!s.linked);
  s.setEngaged('p5'); // the fight changes (chain): the aim does not
  assert.equal(s.aim, 'p4');
  s.setEngaged(null);
  assert.equal(s.aim, 'p4', 'no timeout, no reset when combat ends');
  // Cleared by a click on empty ground (or Esc): the aim follows the fight again.
  s.setEngaged('p5');
  s.clearAim();
  assert.equal(s.aim, 'p5');
  assert.ok(s.linked);
});

test('a manual aim whose target dies or becomes invalid is cleared; a valid one is kept', () => {
  const s = new TargetSlots();
  s.setEngaged('p3');
  s.select('p4');
  assert.equal(s.validate(() => true), false);
  assert.equal(s.aim, 'p4');
  assert.equal(s.validate((id) => id !== 'p4'), true, 'p4 died');
  assert.equal(s.aim, 'p3', 'back to the fighting target');
  assert.equal(s.validate(() => false), false, 'the fighting target itself is the match\'s business');
  s.select(''); s.select(null);
  assert.ok(s.linked);
});

test('Q state table', () => {
  const closest = () => 'p9';
  const none = () => null;
  // Not in combat.
  assert.deepEqual(qIntent({ engaged: null, aim: 'p4', closest }), { on: 1, id: 'p4' }, 'an aim: engage it');
  assert.deepEqual(qIntent({ engaged: null, aim: null, closest }), { on: 1, id: 'p9' }, 'no aim: the closest valid enemy');
  assert.equal(qIntent({ engaged: null, aim: null, closest: none }), null, 'nothing in sight');
  assert.deepEqual(qIntent({ engaged: null, aim: 'p1', self: 'p1', closest }), { on: 1, id: 'p9' }, 'yourself is no aim to fight');
  // In combat.
  assert.deepEqual(qIntent({ engaged: 'p3', aim: 'p4', closest }), { on: 1, id: 'p4' }, 'the aim differs: switch and stay in combat');
  assert.deepEqual(qIntent({ engaged: 'p3', aim: 'p3', closest }), { on: 0 }, 'the aim is the fight: leave');
  assert.deepEqual(qIntent({ engaged: 'p3', aim: null, closest }), { on: 0 }, 'no aim: leave');
  assert.deepEqual(qIntent({ engaged: 'p3', aim: 'p1', self: 'p1', closest }), { on: 0 }, 'self aim counts as none');
});

test('Q with the slots: engage the closest, Tab to another, Q switches, Q again leaves', () => {
  const s = new TargetSlots();
  const closest = () => 'p9';
  let q = qIntent({ engaged: s.engaged, aim: s.aim, closest });
  assert.deepEqual(q, { on: 1, id: 'p9' });
  s.setEngaged(q.id);
  assert.equal(s.aim, 'p9', 'the aim follows');
  s.select('p4'); // Tab
  q = qIntent({ engaged: s.engaged, aim: s.aim, closest });
  assert.deepEqual(q, { on: 1, id: 'p4' });
  s.setEngaged(q.id);
  assert.equal(s.aim, 'p4');
  q = qIntent({ engaged: s.engaged, aim: s.aim, closest });
  assert.deepEqual(q, { on: 0 });
  s.setEngaged(null);
  assert.equal(s.aim, 'p4', 'leaving combat keeps the manual aim');
});

test('clicks: one selects, a second on the same target within the window engages, empty ground clears', () => {
  let last = { id: null, t: 0 };
  let c = classifyClick(last, 'p4', 10, 0.4);
  assert.equal(c.kind, 'select');
  last = c.last;
  c = classifyClick(last, 'p4', 10.3, 0.4);
  assert.equal(c.kind, 'engage', 'double-click');
  last = c.last;
  c = classifyClick(last, 'p4', 10.5, 0.4);
  assert.equal(c.kind, 'select', 'a third click starts over');
  last = c.last;
  c = classifyClick(last, 'p4', 11.5, 0.4);
  assert.equal(c.kind, 'select', 'too slow');
  last = c.last;
  c = classifyClick(last, 'p5', 11.6, 0.4);
  assert.equal(c.kind, 'select', 'another target');
  c = classifyClick(c.last, null, 11.7, 0.4);
  assert.equal(c.kind, 'clear');
});

test('actions: hostile ones use the aim, else the fighting target; friendly ones an aimed friend, else a friendly fight, else yourself', () => {
  const hostile = (id) => ({ p2: true, p3: true, p5: false, p1: false }[id] ?? null);
  const at = (o) => ({ self: 'p1', hostile, ...o });
  assert.equal(actionTarget('enemy', at({ aim: 'p2', engaged: 'p3' })), 'p2');
  assert.equal(actionTarget('enemy', at({ aim: 'p5', engaged: 'p3' })), 'p3', 'a friend aimed: the fight');
  assert.equal(actionTarget('enemy', at({ aim: null, engaged: 'p3' })), 'p3');
  assert.equal(actionTarget('enemy', at({ aim: 'p1', engaged: null })), null, 'yourself is no enemy');
  assert.equal(actionTarget('enemy', at({ aim: 'p99', engaged: null })), null, 'unknown here: refused locally');
  assert.equal(actionTarget('friendly', at({ aim: 'p5', engaged: 'p3' })), 'p5');
  assert.equal(actionTarget('friendly', at({ aim: 'p2', engaged: 'p5' })), 'p5', 'a Mender fight');
  assert.equal(actionTarget('friendly', at({ aim: 'p2', engaged: 'p3' })), 'p1', 'else yourself');
  assert.equal(actionTarget('self', at({ aim: 'p2' })), 'p1');
  assert.equal(actionTarget('ground', at({ aim: 'p2' })), null);
  assert.equal(actionTarget('any', at({ aim: null, engaged: 'p3' })), 'p3');
  assert.equal(actionTarget('any', at({ aim: 'p5', engaged: 'p3' })), 'p5');
});

test('settings migration: old persist or auto on means chain on; a saved choice wins', () => {
  const s = memory();
  assert.deepEqual(loadCombatOptions(s), { chain: false });
  s.setItem('starfall.autoAttack', JSON.stringify({ persist: true, auto: false }));
  assert.deepEqual(loadCombatOptions(s), { chain: true });
  s.setItem('starfall.autoAttack', JSON.stringify({ persist: false, auto: true }));
  assert.deepEqual(loadCombatOptions(s), { chain: true });
  s.setItem('starfall.autoAttack', JSON.stringify({ persist: false, auto: false }));
  assert.deepEqual(loadCombatOptions(s), { chain: false });
  s.setItem('starfall.autoAttack', JSON.stringify({ persist: true, auto: true }));
  saveCombatOptions({ chain: false }, s);
  assert.deepEqual(loadCombatOptions(s), { chain: false }, 'the new setting is not overwritten by the old one');
  s.setItem('starfall.combat', '{bad');
  assert.deepEqual(loadCombatOptions(s), { chain: true }, 'a corrupt save falls back to the migration');
});

test('key migration: a rebound auto-target key becomes the chain key; the old persist key is dropped', () => {
  const s = memory();
  s.setItem(keysKey('Ana'), JSON.stringify({ autoTarget: ['Semicolon', null], persistAttack: ['KeyJ', null] }));
  const b = loadBindings('Ana', s);
  assert.deepEqual(b.chain, ['Semicolon', null]);
  assert.equal(b.persistAttack, undefined);
  assert.equal(b.attack[0], 'KeyQ');
  assert.deepEqual(loadBindings('Bo', s).chain, defaultBindings().chain);
});

test('dying clears the manual aim and the fighting target', () => {
  const s = new TargetSlots();
  s.select('p3'); s.setEngaged('p4');
  s.onDeath();
  assert.equal(s.manual, null);
  assert.equal(s.engaged, null);
  assert.equal(s.aim, null);
});
