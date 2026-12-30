import test from 'node:test';
import assert from 'node:assert/strict';
import { stick, curved, buttonsDown, soldierAction, keyOf, nextZoom, nextInDirection, loadPadPrefs, savePadPrefs } from '../client/src/gamepad-logic.js';
import { BUTTONS, SOLDIER, CHORDS, HELP } from '../client/src/gamepad-data.js';
import { COMMAND, defaultBindings, setBinding } from '../client/src/keybinds.js';
import { SLOT_NAMES } from '../client/src/controls-data.js';

test('a stick has a dead zone and reaches 1', () => {
  assert.equal(stick(0.1, 0.05).len, 0);
  assert.equal(stick(1, 0).x, 1);
  assert.ok(Math.abs(stick(1, 1).len - 1) < 1e-9);
  assert.ok(curved(stick(0.5, 0)).x < stick(0.5, 0).x);
});

test('triggers count past the press threshold', () => {
  const buttons = BUTTONS.map(() => ({ pressed: false, value: 0 }));
  buttons[7].value = 0.6; buttons[6].value = 0.1;
  const d = buttonsDown({ buttons });
  assert.equal(d.RT, true);
  assert.equal(d.LT, false);
});

test('every command a button or chord names exists, and every action slot has a chord', () => {
  const own = new Set(['fire', 'sprint', 'zoom', 'pointer', 'menu', 'scores']);
  for (const a of [...Object.values(SOLDIER), ...CHORDS.LB, ...CHORDS.RB]) assert.ok(own.has(a) || COMMAND[a], a);
  const all = [...CHORDS.LB, ...CHORDS.RB];
  for (const n of SLOT_NAMES) assert.ok(all.includes(`slot.${n}`), n);
  assert.ok(Object.keys(HELP).length === 3);
});

test('LB and RB turn the face buttons into action slots', () => {
  assert.equal(soldierAction('A', {}), 'jump');
  assert.equal(soldierAction('A', { LB: true }), 'slot.1');
  assert.equal(soldierAction('A', { RB: true }), 'slot.9');
  assert.equal(soldierAction('RT', { LB: true }), 'fire');
  assert.equal(soldierAction('LB', { LB: true }), null);
});

test('a command presses whatever key the player bound to it', () => {
  const b = defaultBindings();
  assert.deepEqual(keyOf(b, 'healNext'), { code: 'KeyH', ctrlKey: false, shiftKey: false, altKey: true });
  setBinding(b, 'interact', 0, 'KeyU');
  assert.equal(keyOf(b, 'interact').code, 'KeyU');
  setBinding(b, 'interact', 0, null);
  assert.equal(keyOf(b, 'interact'), null);
});

test('R3 steps the camera out and back', () => {
  assert.equal(nextZoom(0), 3.5);
  assert.equal(nextZoom(3.5), 7);
  assert.equal(nextZoom(7), 0);
});

test('the d-pad jumps to the nearest button that way', () => {
  const list = [{ x: 100, y: 10 }, { x: 10, y: 100 }, { x: 300, y: 12 }];
  const from = { x: 10, y: 10 };
  assert.equal(nextInDirection(from, list, 'Right'), 0);
  assert.equal(nextInDirection(from, list, 'Down'), 1);
  assert.equal(nextInDirection(from, list, 'Up'), -1);
});

test('controller options are saved and kept in range', () => {
  const m = new Map(), store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  assert.deepEqual(loadPadPrefs(store), { sensitivity: 1, invertY: false });
  savePadPrefs({ sensitivity: 9, invertY: true }, store);
  assert.deepEqual(loadPadPrefs(store), { sensitivity: 2, invertY: true });
});
