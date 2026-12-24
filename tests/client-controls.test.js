// Client controls that don't need a browser: key bindings and their saving, action-bar slot defaults,
// target cycling order (client/src/keybinds.js, targeting.js).

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COMMANDS, keysKey, defaultBindings, loadBindings, saveBindings, setBinding, comboOf, comboLabel, commandFor, isDown, matches,
  loadLayout, saveLayout, fillDefaults, kindOf, styleOf,
} from '../client/src/keybinds.js';
import { rankCandidates, nextInCycle, firstPick, threatColor } from '../client/src/targeting.js';
import { SLOT_NAMES } from '../client/src/controls-data.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };
const key = (code, mods = {}) => ({ code, ctrlKey: !!mods.ctrl, shiftKey: !!mods.shift, altKey: !!mods.alt });

test('defaults have no duplicate combos and cover every command', () => {
  const b = defaultBindings(), seen = new Map();
  for (const c of COMMANDS) assert.ok(b[c.id], c.id);
  for (const [cmd, list] of Object.entries(b)) for (const combo of list) {
    if (!combo) continue;
    assert.ok(!seen.has(combo), `${combo} is bound to both ${seen.get(combo)} and ${cmd}`);
    seen.set(combo, cmd);
  }
  assert.equal(SLOT_NAMES.length, 14);
  for (const n of SLOT_NAMES) assert.ok(b[`slot.${n}`], n);
});

test('the control scheme defaults (DESIGN 16.1)', () => {
  const b = defaultBindings();
  assert.deepEqual(b.targetNext, ['Tab', null]);
  assert.equal(b.targetPrev[0], 'Shift+Tab');
  assert.equal(b.friendNext[0], 'Ctrl+Tab');
  assert.equal(b.targetSelf[0], 'F1');
  assert.deepEqual([1, 2, 3, 4, 5].map((i) => b[`squad${i}`][0]), ['F2', 'F3', 'F4', 'F5', 'F6']);
  assert.equal(b.interact[0], 'KeyE');
  assert.deepEqual([b.strafeLeft, b.strafeRight], [['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']], 'the mouse turns, A and D step sideways');
  for (const gone of ['attack', 'chain', 'aimMode', 'turnLeft', 'turnRight']) assert.equal(b[gone], undefined, gone);
  assert.equal(b.sprint[0], 'ShiftLeft');
  assert.equal(b.autorun[0], 'KeyY');
  assert.equal(b.resetCamera[0], 'KeyH');
  assert.ok(b.clearTarget.includes('Escape') && b.clearTarget.length === 2 && b.clearTarget[1], 'a second clear key');
  assert.equal(b['slot.1'][0], 'Digit1');
  assert.equal(b['slot.R'][0], 'KeyR');
});

test('key events map to commands, with modifiers', () => {
  const b = defaultBindings();
  assert.equal(commandFor(b, key('Tab')), 'targetNext');
  assert.equal(commandFor(b, key('Tab', { shift: true })), 'targetPrev');
  assert.equal(commandFor(b, key('Tab', { ctrl: true })), 'friendNext');
  assert.equal(commandFor(b, key('Digit5')), 'slot.5');
  assert.equal(commandFor(b, key('KeyB')), 'slot.B');
  assert.equal(commandFor(b, key('KeyP')), null);
  assert.ok(matches(b, 'sprint', key('ShiftLeft', { shift: true })));
  assert.equal(comboOf(key('ShiftLeft', { shift: true })), 'ShiftLeft');
  assert.equal(comboOf(key('KeyQ', { ctrl: true, alt: true })), 'Ctrl+Alt+KeyQ');
});

test('held commands match by key down, ignoring modifiers', () => {
  const b = defaultBindings();
  assert.ok(isDown(b, 'forward', new Set(['KeyW'])));
  assert.ok(isDown(b, 'forward', new Set(['ArrowUp'])));
  assert.ok(!isDown(b, 'forward', new Set(['KeyS'])));
});

test('rebinding takes the combo from its old owner and refuses bad ones', () => {
  const b = defaultBindings();
  const r = setBinding(b, 'slot.2', 0, 'KeyY');
  assert.ok(r.ok);
  assert.deepEqual(r.stolen, [{ cmd: 'autorun', idx: 0 }]);
  assert.equal(b.autorun[0], null);
  assert.equal(b['slot.2'][0], 'KeyY');
  assert.ok(!setBinding(b, 'forward', 0, 'Shift+KeyW').ok, 'movement cannot take a modifier combo');
  assert.ok(!setBinding(b, 'slot.1', 0, 'Escape').ok, 'Esc is reserved for clearing');
  assert.ok(setBinding(b, 'slot.1', 1, null).ok);
  assert.equal(b['slot.1'][1], null);
  assert.equal(comboLabel('Shift+Tab'), 'Shift+Tab');
  assert.equal(comboLabel('KeyW'), 'W');
  assert.equal(comboLabel('Digit7'), '7');
  assert.equal(comboLabel('Backquote'), '`');
});

test('bindings save per player and load over the defaults', () => {
  const store = memory();
  const b = loadBindings('Ana', store);
  setBinding(b, 'jump', 0, 'KeyJ');
  saveBindings('Ana', b, store);
  assert.equal(loadBindings('Ana', store).jump[0], 'KeyJ');
  assert.equal(loadBindings('Ana', store).autorun[0], 'KeyY', 'unchanged commands keep their defaults');
  assert.equal(loadBindings('Bo', store).jump[0], 'Space', 'another player is unaffected');
  store.setItem('starfall.keys.ana', '{"jump": 5, "nonsense": ["x"], "autorun": ["KeyO"]}');
  const odd = loadBindings('Ana', store);
  assert.equal(odd.jump[0], 'Space', 'malformed entries are ignored');
  assert.equal(odd.autorun[0], 'KeyO');
  assert.equal(loadBindings('Ana', { getItem: () => '{bad json' }).jump[0], 'Space');
});

test('bindings saved while A and D still turned: those keys step sideways now, commands that are gone are dropped', () => {
  const store = memory();
  store.setItem(keysKey('Ana'), JSON.stringify({ turnLeft: ['KeyJ', null], turnRight: ['KeyL', null], strafeLeft: ['KeyZ', null], strafeRight: ['KeyC', null], attack: ['KeyQ', null], jump: ['KeyN', null] }));
  const b = loadBindings('Ana', store);
  assert.deepEqual([b.strafeLeft[0], b.strafeRight[0], b.jump[0]], ['KeyJ', 'KeyL', 'KeyN']);
  for (const gone of ['attack', 'turnLeft', 'turnRight']) assert.equal(b[gone], undefined, gone);
});

test('Tab marks the enemy you look at first, then goes round the others', () => {
  const near = 0.35, list = [{ id: 'p1', d: 5, off: 1.5 }, { id: 'p2', d: 30, off: 0.05 }, { id: 'p3', d: 12, off: 0.2 }];
  assert.equal(firstPick(list, null, near), 'p2', 'the one nearest the crosshair, not the nearest one');
  assert.equal(firstPick(list, 'p2', near), 'p3', 'it is marked already: the next one near the crosshair');
  assert.equal(firstPick([{ ...list[1], off: 2 }, { ...list[2], off: 1 }], null, near), 'p2', 'nobody near the crosshair: the first of the list (the nearest)');
  assert.equal(firstPick([list[0]], 'p1', near), 'p1', 'the only one stays marked');
  assert.equal(firstPick([], null, near), null);
});

test('slot layouts save per player and profession', () => {
  const store = memory();
  saveLayout('Ana', 'ravager', { 1: 'carbine.burst', 2: null }, store);
  assert.deepEqual(loadLayout('Ana', 'ravager', store), { 1: 'carbine.burst', 2: null });
  assert.deepEqual(loadLayout('Ana', 'deadeye', store), {});
  assert.deepEqual(loadLayout('Bo', 'ravager', store), {});
  assert.equal(styleOf({ primary: 'scatter' }), 'scatter');
  assert.equal(styleOf({ primary: null }), 'sidearm');
});

test('default slots fill from the available actions without touching the player\'s choices', () => {
  const avail = ['carbine.burst', 'carbine.suppress', 'program.blink', 'utility.stim', 'perk.breacher.charge', 'basic.reload', 'grenade.throw', 'weapon.pistol', 'weapon.carbine'];
  const l = fillDefaults({}, avail);
  assert.equal(l['1'], 'carbine.burst');
  assert.equal(l['2'], 'carbine.suppress');
  assert.equal(l['4'], 'program.blink');
  assert.equal(l['5'], 'utility.stim');
  assert.equal(l['6'], 'perk.breacher.charge');
  assert.equal(l.R, 'basic.reload');
  assert.equal(l.G, 'grenade.throw');
  const placed = Object.values(l);
  assert.equal(new Set(placed).size, placed.length, 'no action twice');
  for (const id of avail) assert.ok(placed.includes(id), `${id} ended up on the bar`);
  // The player cleared slot 1 and moved the burst to B: both stay.
  const mine = fillDefaults({ 1: null, B: 'carbine.burst' }, avail);
  assert.equal(mine['1'], null);
  assert.equal(mine.B, 'carbine.burst');
  assert.equal(Object.values(mine).filter((v) => v === 'carbine.burst').length, 1);
  // Filling again changes nothing.
  assert.deepEqual(fillDefaults(l, avail), l);
  assert.equal(kindOf('program.blink'), 'program');
  assert.equal(kindOf('weapon.rail'), 'select');
  assert.equal(kindOf('carbine.burst'), 'weapon');
  assert.equal(kindOf('x.y', { 'x.y': { kind: 'gear' } }), 'gear');
});

test('Tab cycles nearest first, all around by default (a narrow cone can be set), wrapping both ways', () => {
  const list = [
    { id: 'a1', x: 0, y: 0, z: -30, h: 1.8, radius: 0.5 },
    { id: 'p2', x: 2, y: 0, z: -10, h: 1.8, radius: 0.5 },
    { id: 'p3', x: 0, y: 0, z: 10, h: 1.8, radius: 0.5 },   // behind
    { id: 'p4', x: -3, y: 0, z: -20, h: 1.8, radius: 0.5 },
    { id: 'p5', x: 0, y: 0, z: -400, h: 1.8, radius: 0.5 }, // out of range
  ];
  const all = rankCandidates(list, { eye: [0, 1.7, 0], fwd: [0, 0, -1], maxRange: 130 });
  assert.deepEqual(all.map((e) => e.id), ['p3', 'p2', 'p4', 'a1'], 'nearest first, an enemy right behind you comes before ones far ahead');
  assert.ok(all.some((e) => e.id === 'p3'), 'by default Tab also reaches an enemy behind you (owner: tab works all around)');
  const behindWall = rankCandidates(list, { eye: [0, 1.7, 0], fwd: [0, 0, -1], maxRange: 130, visible: (e) => e.id !== 'p3' });
  assert.ok(!behindWall.some((e) => e.id === 'p3'), 'behind you and behind a wall is still skipped (line of sight)');
  const ranked = rankCandidates(list, { eye: [0, 1.7, 0], fwd: [0, 0, -1], maxRange: 130, cone: 0.3 });
  assert.deepEqual(ranked.map((e) => e.id), ['p2', 'p4', 'a1']);
  assert.equal(nextInCycle(ranked, null, 1), 'p2');
  assert.equal(nextInCycle(ranked, null, -1), 'a1');
  assert.equal(nextInCycle(ranked, 'p2', 1), 'p4');
  assert.equal(nextInCycle(ranked, 'a1', 1), 'p2');
  assert.equal(nextInCycle(ranked, 'p2', -1), 'a1');
  assert.equal(nextInCycle(ranked, 'gone', 1), 'p2', 'a target no longer in view starts over at the nearest');
  assert.equal(nextInCycle([], 'x', 1), null);
  const seen = rankCandidates(list, { eye: [0, 1.7, 0], fwd: [0, 0, -1], cone: 0.3, visible: (e) => e.id !== 'p2' });
  assert.deepEqual(seen.map((e) => e.id), ['p4', 'a1'], 'targets behind walls are skipped');
});

test('threat colour scales with the target\'s health against yours', () => {
  assert.equal(threatColor(30, 100).label, 'trivial');
  assert.equal(threatColor(100, 100).label, 'even');
  assert.equal(threatColor(250, 100).label, 'tough');
  assert.equal(threatColor(4500, 100).label, 'deadly');
});

test('default key bindings never need a numpad or navigation keys (Home, End, Page Up/Down, Insert, Delete, NumLock)', () => {
  const bad = /^(Numpad|NumLock|Home|End|PageUp|PageDown|Insert|Delete|Pause|ScrollLock|PrintScreen|ContextMenu)/;
  for (const [id, keys] of Object.entries(defaultBindings())) {
    for (const k of keys) if (k) assert.ok(!bad.test(k.split('+').pop()), `${id} defaults to ${k}`);
  }
});

test('saved bindings that still hold an old numpad/Home default move to the new default; custom ones are kept', () => {
  const store = { d: {}, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; } };
  store.setItem(keysKey('Ann'), JSON.stringify({ autorun: ['NumLock', null], resetCamera: ['KeyM', null] }));
  const b = loadBindings('Ann', store);
  assert.equal(b.autorun[0], 'KeyY');
  assert.equal(b.resetCamera[0], 'KeyM', 'a key the player chose stays');
});
