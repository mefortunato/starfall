// Worn armour: what tiers and pieces look like, and how the match tells everyone what a soldier wears.
import test from 'node:test';
import assert from 'node:assert/strict';

import { ARMOR_FAMILIES, ARMOR_PIECES } from '../shared/game/items-data.js';
import { RACE_IDS } from '../shared/races.js';
import { TIER_VISUALS, RACE_DEFAULT_FAMILY, fullSetWorn } from '../client/src/gear-data.js';
import { Match } from '../shared/game/match.js';

test('TIER_VISUALS progresses monotonically across tiers 1..5, and preview sets exist', () => {
  for (let t = 1; t <= 5; t++) assert.ok(TIER_VISUALS[t], `missing tier ${t}`);
  for (let t = 2; t <= 5; t++) {
    assert.ok(TIER_VISUALS[t].glowScale > TIER_VISUALS[t - 1].glowScale);
    assert.ok(TIER_VISUALS[t].trimEmissive >= TIER_VISUALS[t - 1].trimEmissive);
  }
  for (const id of RACE_IDS) assert.ok(ARMOR_FAMILIES[RACE_DEFAULT_FAMILY[id]], id);
  assert.deepEqual(Object.keys(fullSetWorn('kestrel', 3)).sort(), [...ARMOR_PIECES].sort());
});

test('inventory broadcasts gear event on equip/unequip and welcome includes worn', () => {
  const m = new Match({ seed: 42, soldiers: 2, opening: false });
  const sent = [];
  const client = { send: (msg) => sent.push(msg), close: () => {} };
  m.clients.add(client);
  const p = m.join(client, { name: 'Tester', race: 'terran', team: 0 });
  const welcome = sent.find((x) => x.t === 'welcome');
  assert.ok(welcome, 'welcome sent');
  assert.ok(welcome.sys.inventory.worn && typeof welcome.sys.inventory.worn === 'object', 'welcome includes worn');

  sent.length = 0;
  const chest = m.inventory.newItem({ base: 'armor.aegis.chest', tier: 3, traits: [] });
  assert.equal(m.inventory.give(p, chest, { equip: true }), true);
  const gearAdd = sent.find((x) => x.t === 'gear' && x.id === p.id);
  assert.deepEqual(gearAdd?.worn, { chest: { f: 'aegis', t: 3 } });

  // Equipping a non-armor item should not emit a redundant gear event.
  sent.length = 0;
  const imp = m.inventory.newItem({ base: 'implant.optic', tier: 2, traits: [] });
  assert.equal(m.inventory.give(p, imp, { equip: true }), true);
  assert.equal(sent.some((x) => x.t === 'gear' && x.id === p.id), false);

  // Unequipping the chest piece emits gear with empty worn.
  sent.length = 0;
  assert.equal(m.inventory.equip(p, chest.uid, null), null);
  const gearRm = sent.find((x) => x.t === 'gear' && x.id === p.id);
  assert.deepEqual(gearRm?.worn, {});
});
