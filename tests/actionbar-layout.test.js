// H.1: the hotbar layout is remembered per (player, profession), not per weapon: it survives deaths and loadout changes,
// never moves or refills what the player placed, and migrates old per-style saves. Plus the permanent combat toggles.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hotbarKey, legacySlotsKey, loadLayout, saveLayout, fillDefaults, sanitizeLayout, styleOf, PERMANENT_ACTIONS,
  loadRememberedLoadout, saveRememberedLoadout, loadoutKey, defaultBindings, commandFor, COMMANDS,
} from '../client/src/keybinds.js';
import { COMBAT_TOGGLES, toggleForCommand } from '../client/src/combat-toggles.js';
import { SLOT_NAMES } from '../client/src/controls-data.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };
const key = (code) => ({ code, ctrlKey: false, shiftKey: false, altKey: false });

const A1 = ['weapon.carbine', 'weapon.pistol', 'basic.reload', 'grenade.throw', 'prof.ravager.execute', 'prof.ravager.frenzy'];
const A2 = [...A1, 'weapon.scatter', 'weapon.rail', 'perk.vanguard.charge']; // more actions after a loadout change

/** What the action bar does on load, on every new availability, and on a change by the player. */
function session(store, player, profession, hint) {
  let layout = loadLayout(player, profession, store, hint);
  return {
    get layout() { return layout; },
    avail(list) {
      const before = JSON.stringify(layout);
      layout = fillDefaults(layout, list, {}, profession);
      if (JSON.stringify(layout) !== before) saveLayout(player, profession, layout, store);
    },
    set(slot, v) { layout = { ...layout, [slot]: v }; saveLayout(player, profession, layout, store); },
  };
}

test('the layout key is the player and profession, never the weapon', () => {
  assert.notEqual(hotbarKey('Ana', 'aegis'), hotbarKey('Ana', 'deadeye'));
  assert.notEqual(hotbarKey('Ana', 'aegis'), hotbarKey('Bo', 'aegis'));
  assert.ok(!hotbarKey('Ana', 'aegis').includes('carbine'));
  assert.equal(styleOf({ primary: 'rail' }), 'rail', 'the weapon style is only a migration hint now');
});

test('die, change weapon, re-open the loadout: the player\'s hand-made layout is unchanged', () => {
  const store = memory();
  let s = session(store, 'Ana', 'ravager');
  s.avail(A1);
  // The player reorders: frenzy on 1, slot 2 cleared on purpose, reload moved to slot 9.
  s.set('1', 'prof.ravager.frenzy');
  s.set('2', null);
  s.set('9', 'basic.reload');
  const mine = { ...s.layout };
  // Death and respawn: a brand new bar session (page state gone), a different primary weapon, more actions available.
  s = session(store, 'Ana', 'ravager', 'rail');
  assert.deepEqual(s.layout, mine, 'loaded as saved, whatever the weapon');
  s.avail(A2);
  for (const [slot, id] of Object.entries(mine)) assert.equal(s.layout[slot], id, `slot ${slot} kept`);
  assert.equal(s.layout['2'], null, 'a deliberately emptied slot stays empty');
  // And again with yet another availability list (a loadout without the carbine).
  s = session(store, 'Ana', 'ravager', 'sidearm');
  s.avail(['weapon.pistol', 'basic.reload']);
  for (const [slot, id] of Object.entries(mine)) assert.equal(s.layout[slot], id);
});

test('new actions only ever fill never-touched slots; nothing is reordered', () => {
  const store = memory();
  const s = session(store, 'Ana', 'ravager');
  s.avail(A1);
  const before = { ...s.layout };
  s.avail(A2);
  for (const [slot, id] of Object.entries(before)) assert.equal(s.layout[slot], id, `slot ${slot}`);
  for (const n of Object.keys(s.layout)) assert.ok(SLOT_NAMES.includes(n));
  const placed = Object.values(s.layout).filter(Boolean);
  assert.equal(new Set(placed).size, placed.length, 'every action is on the bar once');
});

test('two professions and two players keep separate bars', () => {
  const store = memory();
  const a = session(store, 'Ana', 'ravager'), b = session(store, 'Ana', 'aegis'), c = session(store, 'Bo', 'ravager');
  a.avail(A1);
  a.set('1', 'basic.reload');
  assert.deepEqual(b.layout, {});
  assert.deepEqual(c.layout, {});
  assert.equal(session(store, 'Ana', 'ravager').layout['1'], 'basic.reload');
});

test('old per-style saves migrate into the profession layout; the permanent buttons are dropped, other slots stay put', () => {
  const store = memory();
  const old = { 1: 'weapon.carbine', 2: 'basic.persist', 3: 'prof.ravager.execute', 4: 'basic.autotarget', 5: null, R: 'basic.reload', F: 'basic.attack' };
  store.setItem(legacySlotsKey('Ana', 'carbine'), JSON.stringify(old));
  store.setItem(legacySlotsKey('Ana', 'sidearm'), JSON.stringify({ 1: 'weapon.pistol' }));
  const got = loadLayout('Ana', 'ravager', store, 'carbine');
  assert.deepEqual(got, { 1: 'weapon.carbine', 3: 'prof.ravager.execute', 5: null, R: 'basic.reload', F: 'basic.attack' });
  for (const id of PERMANENT_ACTIONS) assert.ok(!Object.values(got).includes(id));
  assert.ok(store.getItem(hotbarKey('Ana', 'ravager')), 'saved under the new key');
  // Once migrated, the old saves are not read again.
  store.setItem(legacySlotsKey('Ana', 'carbine'), JSON.stringify({ 1: 'weapon.rail' }));
  assert.equal(loadLayout('Ana', 'ravager', store, 'carbine')['1'], 'weapon.carbine');
  // Without a hint the fullest old save is taken.
  const s2 = memory();
  s2.setItem(legacySlotsKey('Bo', 'sidearm'), JSON.stringify({ 1: 'weapon.pistol' }));
  s2.setItem(legacySlotsKey('Bo', 'rail'), JSON.stringify({ 1: 'weapon.rail', 2: 'basic.reload', 3: 'basic.persist' }));
  assert.deepEqual(loadLayout('Bo', 'deadeye', s2), { 1: 'weapon.rail', 2: 'basic.reload' });
  // The removed slots were never the player's own empty choice: a new default may take them, the cleared slot 5 stays empty.
  const filled = fillDefaults(got, [...A1, 'weapon.rail']);
  assert.equal(filled['5'], null);
  assert.ok(filled['2'], 'slot 2 (was persist) can take a new action');
  assert.equal(filled['3'], 'prof.ravager.execute');
});

test('a saved layout that still holds the old option actions is cleaned on load too', () => {
  const store = memory();
  store.setItem(hotbarKey('Ana', 'ravager'), JSON.stringify({ 1: 'basic.persist', 2: 'weapon.carbine' }));
  assert.deepEqual(loadLayout('Ana', 'ravager', store), { 2: 'weapon.carbine' });
  assert.deepEqual(sanitizeLayout({ 1: 'x', bogus: 'y', 2: 7, 3: null }), { 1: 'x', 3: null });
});

test('the remembered loadout is per player and profession', () => {
  const store = memory();
  assert.equal(loadRememberedLoadout('Ana', 'aegis', store), null);
  const mine = { unit: 3, primary: 'carbine', mender: false, grenades: true };
  saveRememberedLoadout('Ana', 'aegis', mine, store);
  assert.deepEqual(loadRememberedLoadout('Ana', 'aegis', store), mine);
  // Saved before units: a bought melee weapon becomes the unit that carries it.
  saveRememberedLoadout('Ana', 'zealot', { primary: 'arcblade', mender: false, grenades: true }, store);
  assert.deepEqual(loadRememberedLoadout('Ana', 'zealot', store), { unit: 2, primary: null, mender: false, grenades: true });
  assert.equal(loadRememberedLoadout('Ana', 'ravager', store), null);
  assert.equal(loadRememberedLoadout('Bo', 'aegis', store), null);
  store.setItem(loadoutKey('Ana', 'herald'), '{bad');
  assert.equal(loadRememberedLoadout('Ana', 'herald', store), null);
});

test('the two permanent buttons (Combat, Chain) read and write the one source of truth; keys flip them', () => {
  const g = {
    engaged: null,
    targeting: { engageKey() { g.engaged = g.engaged ? null : 'p7'; }, describe: (id) => (id === 'p7' ? { name: 'Vex' } : null) },
    combatOptions: { chain: false, toggle() { this.chain = !this.chain; } },
  };
  assert.deepEqual(COMBAT_TOGGLES.map((t) => t.id), ['combat', 'chain']);
  for (const t of COMBAT_TOGGLES) {
    assert.equal(t.isOn(g), false);
    t.flip(g);
    assert.equal(t.isOn(g), true, t.id);
    t.flip(g);
    assert.equal(t.isOn(g), false, t.id);
  }
  // Combat shows Idle or the fighting target's name; Chain shows ON / OFF.
  const combat = toggleForCommand('attack'), chain = toggleForCommand('chain');
  assert.equal(combat.state(g), 'Idle');
  combat.flip(g);
  assert.equal(combat.state(g), 'Vex');
  assert.equal(chain.state(g), 'OFF');
  chain.flip(g);
  assert.equal(chain.state(g), 'ON');
  // Each has a default key and a command; the key event maps to the toggle that flips it.
  const b = defaultBindings();
  for (const t of COMBAT_TOGGLES) {
    assert.ok(COMMANDS.find((c) => c.id === t.cmd), t.cmd);
    assert.equal(commandFor(b, key(b[t.cmd][0])), t.cmd);
    assert.equal(toggleForCommand(t.cmd), t);
  }
  assert.equal(b.attack[0], 'KeyQ', 'Q is the combat key');
  assert.equal(b.chain[0], 'KeyU', 'U is the chain key');
  assert.ok(!COMMANDS.some((c) => c.id === 'persistAttack' || c.id === 'autoTarget'), 'the old option commands are gone');
  assert.deepEqual(Object.keys(b).filter((c) => b[c].includes('KeyJ')), ['guard'], 'the old J default is gone; the guard has it');
  assert.equal(toggleForCommand('jump'), null);
});

test('own profession actions stay on the bar before the match lists them; another profession\'s are freed', () => {
  const l = { 1: 'prof.ravager.execute', 2: 'prof.aegis.provoke', 3: 'weapon.carbine' };
  const early = fillDefaults(l, ['weapon.pistol'], {}, 'ravager');
  assert.equal(early['1'], 'prof.ravager.execute', 'the action list has not arrived yet: nothing is dropped');
  assert.notEqual(early['2'], 'prof.aegis.provoke', 'a leftover of another profession is freed');
  assert.equal(early['3'], 'weapon.carbine');
  assert.equal(fillDefaults(l, ['weapon.pistol'], {})['2'], 'prof.aegis.provoke', 'no profession given: nothing is freed');
});
