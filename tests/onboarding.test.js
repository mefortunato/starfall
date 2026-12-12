// First-run tips (client/src/onboarding-data.js): live key labels, the tip lists, once-only storage, the step cursor.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  keyOf, keysOf, slotKeys, soldierTips, commanderTips, tipsFor, howToPlay, seenTips, shouldShowTips, markTipsSeen, resetTips,
  tipCursor, TIPS_KEY,
} from '../client/src/onboarding-data.js';
import { defaultBindings, setBinding } from '../client/src/keybinds.js';
import { versionLabel } from '../client/src/version.js';

const memStore = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
};

test('key labels read the live bindings', () => {
  const k = defaultBindings();
  assert.equal(keyOf(k, 'attack'), 'Q');
  assert.equal(keysOf(k, ['forward', 'turnLeft', 'back', 'turnRight']), 'W A S D');
  assert.equal(keyOf(k, 'targetNext'), 'Tab');
  assert.equal(keyOf(k, 'jump'), 'Space');
  setBinding(k, 'attack', 0, 'KeyJ');
  setBinding(k, 'forward', 0, 'KeyI');
  assert.equal(keyOf(k, 'attack'), 'J');
  assert.match(soldierTips(k).find((t) => t.id === 'fight').text, /Press J /);
  assert.match(soldierTips(k).find((t) => t.id === 'move').text, /^Move with I A S D/);
});

test('an unbound command falls back to its second key, or a question mark', () => {
  const k = defaultBindings();
  setBinding(k, 'forward', 0, null);
  assert.equal(keyOf(k, 'forward'), 'Up'); // the secondary default
  setBinding(k, 'forward', 1, null);
  assert.equal(keyOf(k, 'forward'), '?');
});

test('action bar keys collapse to a range while the digits are stock', () => {
  const k = defaultBindings();
  assert.equal(slotKeys(k), '1-9 R F V B G');
  setBinding(k, 'slot.3', 0, 'KeyJ');
  assert.equal(slotKeys(k), '1 2 J 4 5 6 7 8 9 R F V B G'); // any rebound digit lists every digit
});

test('soldier tips: six short steps with the topics the first match needs', () => {
  const tips = soldierTips(defaultBindings());
  assert.equal(tips.length, 6);
  assert.deepEqual(tips.map((t) => t.id), ['move', 'target', 'fight', 'actions', 'services', 'goal']);
  const all = tips.map((t) => t.text).join(' ');
  for (const word of ['WASD'.split('').join(' '), 'Tab', 'Q', 'E', 'M', 'O', 'stronghold']) assert.ok(all.includes(word), word);
  for (const t of tips) { assert.ok(t.title && t.text); assert.ok(t.text.length < 260, `${t.id} is too long`); assert.ok(!t.text.includes('undefined')); }
});

test('touch wording differs for the keyboard-only steps', () => {
  const k = defaultBindings();
  const kb = soldierTips(k, false), touch = soldierTips(k, true);
  assert.notEqual(kb[0].text, touch[0].text);
  assert.notEqual(kb[1].text, touch[1].text);
  assert.equal(kb[2].text, touch[2].text);
  assert.ok(!touch[1].text.includes('Tab'));
});

test('commander tips: four steps; tipsFor and howToPlay pick by seat', () => {
  assert.equal(commanderTips().length, 4);
  assert.deepEqual(commanderTips().map((t) => t.id), ['build', 'flux', 'orders', 'view']);
  assert.equal(tipsFor('commander', defaultBindings()).length, 4);
  assert.equal(tipsFor('soldier', defaultBindings()).length, 6);
  const sections = howToPlay(defaultBindings());
  assert.equal(sections.length, 3);
  assert.equal(sections[1].tips.length, 6);
  assert.equal(sections[2].tips.length, 4);
});

test('tips show once per seat and come back after a reset', () => {
  const s = memStore();
  assert.ok(shouldShowTips(s, 'soldier'));
  assert.ok(shouldShowTips(s, 'commander'));
  markTipsSeen(s, 'soldier');
  assert.ok(!shouldShowTips(s, 'soldier'));
  assert.ok(shouldShowTips(s, 'commander'), 'the commander set is separate');
  assert.deepEqual(seenTips(s), { soldier: 1 });
  markTipsSeen(s, 'commander');
  assert.ok(!shouldShowTips(s, 'commander'));
  resetTips(s);
  assert.ok(shouldShowTips(s, 'soldier') && shouldShowTips(s, 'commander'));
  assert.ok(!shouldShowTips(s, 'dead'), 'only real seats get tips');
});

test('damaged or missing storage never throws and counts as unseen', () => {
  const s = memStore();
  s.setItem(TIPS_KEY, '{not json');
  assert.deepEqual(seenTips(s), {});
  assert.ok(shouldShowTips(s, 'soldier'));
  assert.ok(shouldShowTips(null, 'soldier'));
  assert.doesNotThrow(() => markTipsSeen(null, 'soldier'));
  const full = { getItem: () => null, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('x'); } };
  assert.doesNotThrow(() => { markTipsSeen(full, 'soldier'); resetTips(full); });
});

test('the step cursor walks forward and back and finishes after the last step', () => {
  const c = tipCursor(3);
  assert.equal(c.index, 0);
  c.back(); assert.equal(c.index, 0);
  c.next(); c.next();
  assert.ok(c.last && !c.done);
  c.back(); assert.equal(c.index, 1);
  c.next(); c.next();
  assert.ok(c.done);
  const s = tipCursor(4); s.skip();
  assert.ok(s.done);
  assert.ok(tipCursor(0).done);
});

test('version label names the release and the package version', () => {
  assert.equal(versionLabel('0.1.0'), 'Release 0 · v0.1.0');
});
