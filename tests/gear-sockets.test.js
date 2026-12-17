import test from 'node:test';
import assert from 'node:assert/strict';

import { ARMOR_FAMILIES, ARMOR_PIECES } from '../shared/game/items-data.js';
import { Q_ARMOUR } from '../client/src/q-character-data.js';
import {
  PIECE_PARTS, GEAR_FAMILIES, TIER_VISUALS, fullSetWorn,
} from '../client/src/gear-data.js';
import {
  specsForPiece, helmIsOpen, tierMaterial,
} from '../client/src/gear-sockets.js';
import { Match } from '../shared/game/match.js';

test('GEAR_FAMILIES covers all 8 ARMOR_FAMILIES and PIECE_PARTS covers all 6 ARMOR_PIECES', () => {
  for (const fam of Object.keys(ARMOR_FAMILIES)) {
    assert.ok(GEAR_FAMILIES[fam], `missing GEAR_FAMILIES.${fam}`);
  }
  const qIds = new Set(Q_ARMOUR.map((p) => p.id));
  for (const piece of ARMOR_PIECES) {
    assert.ok(Array.isArray(PIECE_PARTS[piece]) && PIECE_PARTS[piece].length > 0, `missing PIECE_PARTS.${piece}`);
    for (const id of PIECE_PARTS[piece]) assert.ok(qIds.has(id), `unknown Q_ARMOUR id ${id}`);
  }
});

test('TIER_VISUALS progresses monotonically across tiers 1..5', () => {
  for (let t = 1; t <= 5; t++) assert.ok(TIER_VISUALS[t], `missing tier ${t}`);
  for (let t = 2; t <= 5; t++) {
    assert.ok(TIER_VISUALS[t].glowScale > TIER_VISUALS[t - 1].glowScale);
    assert.ok(TIER_VISUALS[t].trimEmissive >= TIER_VISUALS[t - 1].trimEmissive);
  }
  const t1 = tierMaterial('aurex', 'glow', 1);
  const t5 = tierMaterial('aurex', 'glow', 5);
  assert.ok(t5.emissiveIntensity > t1.emissiveIntensity);
  assert.equal(tierMaterial('aurex', 'plate', 1), tierMaterial('aurex', 'plate', 5));
});

test('specsForPiece gives each family distinct parts on its body sockets', () => {
  const kestrelHands = specsForPiece('hands', 'kestrel').specs.map((s) => s.kind);
  assert.ok(kestrelHands.includes('fin'), 'kestrel hands should have blade fins');

  const gravenHands = specsForPiece('hands', 'graven').specs.map((s) => s.kind);
  assert.ok(gravenHands.includes('gauntlet'), 'graven hands should have gauntlets');

  const lumenChest = specsForPiece('chest', 'lumen').specs.map((s) => s.kind);
  assert.ok(lumenChest.includes('spire'), 'lumen chest should have spire');

  const aegisShoulders = specsForPiece('shoulders', 'aegis').specs.map((s) => s.kind);
  assert.ok(aegisShoulders.includes('gorget'), 'aegis shoulders should have gorget');

  const rigLegs = specsForPiece('legs', 'rig');
  assert.equal(rigLegs.patches, true, 'rig legs should have salvage patches');

  assert.equal(helmIsOpen('weave', { open: false }), false);
  assert.equal(helmIsOpen('weave', { open: true }), true);
  assert.equal(helmIsOpen('aegis', { open: true }), false);
  assert.equal(Object.keys(fullSetWorn('kestrel', 3)).length, 6);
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
