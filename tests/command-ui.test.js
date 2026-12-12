// Team command UI (N.10c): phrase parsing, menu choice to a cmd payload, marker expiry, chat filter by kind, log lines.

import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyPress, tapIntent, ownGround, menuSnapshotAt, parsePhrase, cmdPayload, typedId, markerState, recTarget, chatVisible, nextFilter, loadFilter, saveFilter, cmdLine, permText } from '../client/src/command-ui.js';
import { MENU, MENU_KEY, MARKER, PRESS } from '../client/src/command-ui-data.js';
import { COMMANDS } from '../shared/game/comms-data.js';
import { COMMANDS as KEYS } from '../client/src/keybinds.js';

test('slash phrases map to commands; unknown ones stay chat', () => {
  assert.equal(parsePhrase('/attack'), 'attack');
  assert.equal(parsePhrase('  /Rally now please'), 'rally');
  assert.equal(parsePhrase('/help'), 'need');
  assert.equal(parsePhrase('/nest'), 'clearnest');
  for (const s of ['/defend', '/retreat', '/hold', '/follow', '/need']) assert.ok(parsePhrase(s), s);
  assert.equal(parsePhrase('/dance'), null);
  assert.equal(parsePhrase('attack the base'), null);
  assert.equal(parsePhrase('/toString'), null);
  assert.equal(parsePhrase(undefined), null);
});

test('every menu entry is a real server command and has a unique digit', () => {
  for (const m of MENU) assert.ok(Object.hasOwn(COMMANDS, m.k), m.k);
  assert.equal(new Set(MENU.map((m) => m.key)).size, MENU.length);
});

test('the menu key is bound once and collides with no default binding', () => {
  const def = KEYS.find((c) => c.id === 'commandMenu');
  assert.ok(def);
  assert.equal(def.def[0], MENU_KEY);
  const clashes = KEYS.filter((c) => c.id !== 'commandMenu' && c.def.includes(MENU_KEY));
  assert.deepEqual(clashes, []);
});

test('menu choice to cmd payload: ground, aim and no-position commands', () => {
  const ground = [12.34, -56.78];
  assert.deepEqual(cmdPayload('rally', { ground }).msg, { t: 'cmd', k: 'rally', x: 12.3, z: -56.8 });
  assert.deepEqual(cmdPayload('retreat', {}).msg, { t: 'cmd', k: 'retreat' });
  assert.deepEqual(cmdPayload('clearcamp', { ground }).msg, { t: 'cmd', k: 'clearcamp', x: 12.3, z: -56.8 });
  // attack: a hostile aim is sent as a typed id, a friendly one falls back to the ground point
  assert.deepEqual(cmdPayload('attack', { ground, aim: { id: 's12', hostile: true } }).msg, { t: 'cmd', k: 'attack', id: 's12' });
  assert.deepEqual(cmdPayload('attack', { ground, aim: { id: 'p3', hostile: false } }).msg, { t: 'cmd', k: 'attack', x: 12.3, z: -56.8 });
  // defend: a structure by id, a soldier is not a defend target
  assert.deepEqual(cmdPayload('defend', { ground, aim: { id: 's4', hostile: false } }).msg, { t: 'cmd', k: 'defend', id: 's4' });
  assert.deepEqual(cmdPayload('defend', { ground, aim: { id: 'p3', hostile: false } }).msg, { t: 'cmd', k: 'defend', x: 12.3, z: -56.8 });
  // no ground point: ground commands report an error instead of sending nothing sensible
  assert.ok(cmdPayload('rally', { ground: null }).error);
  assert.ok(cmdPayload('attack', {}).error);
  assert.ok(cmdPayload('dance', { ground }).error);
  assert.ok(cmdPayload('rally', { ground: [NaN, 1] }).error);
});

test('typed ids: only p / s / a forms are sent', () => {
  assert.equal(typedId('p3'), 'p3');
  assert.equal(typedId('s12'), 's12');
  assert.equal(typedId('a5'), 'a5');
  assert.equal(typedId('k2'), null);
  assert.equal(typedId(12), null);
  assert.equal(typedId(null), null);
});

test('marker: full while active, fades near the end, gone at expiry', () => {
  const rec = { k: 'rally', since: 100, until: 190 };
  assert.equal(markerState(rec, 100).alpha, 1);
  assert.equal(markerState(rec, 150).alpha, 1);
  const late = markerState(rec, 190 - MARKER.fadeSeconds / 2);
  assert.ok(late.alpha < 1 && late.alpha > MARKER.minAlpha);
  assert.equal(markerState(rec, 189.99).alpha, MARKER.minAlpha);
  assert.equal(markerState(rec, 190), null);
  assert.equal(markerState({ k: null }, 100), null);
  assert.equal(markerState(null, 100), null);
});

test('a marker follows its target: record id and kind give the client target id', () => {
  assert.equal(recTarget({ id: 12, idk: 'structure' }), 's12');
  assert.equal(recTarget({ id: 3, idk: 'player' }), 'p3');
  assert.equal(recTarget({ id: 'a5', idk: 'entity' }), 'a5');
  assert.equal(recTarget({ id: null }), null);
  assert.equal(recTarget({ x: 1, z: 2 }), null);
});

test('chat filter by kind: all, orders only, off; people always show', () => {
  for (const kind of ['callout', 'order', 'ack', undefined]) assert.equal(chatVisible(kind, 'all'), true);
  assert.equal(chatVisible('callout', 'orders'), false);
  assert.equal(chatVisible('order', 'orders'), true);
  assert.equal(chatVisible('ack', 'orders'), true);
  assert.equal(chatVisible(undefined, 'orders'), true);
  for (const kind of ['callout', 'order', 'ack']) assert.equal(chatVisible(kind, 'off'), false);
  assert.equal(chatVisible(undefined, 'off'), true);
});

test('chat filter cycles and is saved', () => {
  assert.equal(nextFilter('all'), 'orders');
  assert.equal(nextFilter('orders'), 'off');
  assert.equal(nextFilter('off'), 'all');
  const store = new Map();
  const ls = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.equal(loadFilter(ls), 'all');
  saveFilter(ls, 'orders');
  assert.equal(loadFilter(ls), 'orders');
  store.set([...store.keys()][0], 'junk');
  assert.equal(loadFilter(ls), 'all');
  assert.equal(loadFilter(null), 'all');
});

test('log lines: own, other, role, direct', () => {
  assert.equal(cmdLine({ k: 'rally', by: 4, name: 'Bee', role: 'player' }, 9), 'Bee: Rally');
  assert.equal(cmdLine({ k: 'rally', by: 9, name: 'Me', role: 'player' }, 9), 'You: Rally');
  assert.equal(cmdLine({ k: 'attack', by: 1, name: 'Boss', role: 'commander' }, 9), 'Boss (Commander): Attack');
  assert.equal(cmdLine({ k: 'clearcamp', by: 1, name: 'Aria', role: 'ai', to: 9 }, 9), 'Aria orders you: Clear camp');
  assert.equal(cmdLine({ k: 'nope', by: 1 }, 9), null);
});

test('permission chip text', () => {
  assert.equal(permText('everyone'), 'Commands: everyone');
  assert.equal(permText('field'), 'Commands: field commanders');
  assert.equal(permText('commander'), 'Commands: commander only');
  assert.equal(permText('???'), 'Commands: everyone');
});

test('K.1 command key: a press shorter than the threshold is a tap, longer opens the menu', () => {
  assert.ok(PRESS.tapSeconds > 0.1 && PRESS.tapSeconds < 0.5);
  assert.equal(classifyPress(0), 'tap');
  assert.equal(classifyPress(PRESS.tapSeconds - 0.01), 'tap');
  assert.equal(classifyPress(PRESS.tapSeconds), 'hold');
  assert.equal(classifyPress(2), 'hold');
});

test('K.1 tap: in combat attack the fighting target, otherwise rally at my own position', () => {
  const pos = { x: 10.26, y: 3, z: -4.04 };
  assert.deepEqual(tapIntent({ attackOn: true, engaged: 'a5', pos }).msg, { t: 'cmd', k: 'attack', id: 'a5' });
  assert.deepEqual(tapIntent({ attackOn: true, engaged: 'p3', pos }).msg, { t: 'cmd', k: 'attack', id: 'p3' });
  assert.deepEqual(tapIntent({ attackOn: false, engaged: null, pos }).msg, { t: 'cmd', k: 'rally', x: 10.3, z: -4 });
  // a remembered target without the combat toggle on is not "in combat"
  assert.equal(tapIntent({ attackOn: false, engaged: 'a5', pos }).msg.k, 'rally');
  // combat on but no usable target id: rally here
  assert.equal(tapIntent({ attackOn: true, engaged: null, pos }).msg.k, 'rally');
  assert.ok(tapIntent({ attackOn: false, pos: null }).error);
});

test('K.1 long press: point commands use the soldier position, target commands keep the aim', () => {
  const pos = { x: 5, z: 7 };
  assert.deepEqual(ownGround(pos), [5, 7]);
  assert.equal(ownGround({ x: NaN, z: 1 }), null);
  const snap = menuSnapshotAt({ ground: [99, 99], aim: { id: 's12', hostile: true } }, pos);
  assert.deepEqual(snap.ground, [5, 7]);
  assert.deepEqual(cmdPayload('rally', snap).msg, { t: 'cmd', k: 'rally', x: 5, z: 7 });
  assert.deepEqual(cmdPayload('clearcamp', snap).msg, { t: 'cmd', k: 'clearcamp', x: 5, z: 7 });
  assert.deepEqual(cmdPayload('attack', snap).msg, { t: 'cmd', k: 'attack', id: 's12' });
  assert.deepEqual(cmdPayload('attack', menuSnapshotAt({ ground: [99, 99], aim: null }, pos)).msg, { t: 'cmd', k: 'attack', x: 5, z: 7 });
  assert.deepEqual(menuSnapshotAt({ ground: [1, 2], aim: null }, null).ground, [1, 2]); // no position: keep the crosshair point
});
