import test from 'node:test';
import assert from 'node:assert/strict';

import { ARMOR_PIECES, IMPLANT_SOCKETS, makeItem } from '../shared/game/items.js';
import { compareItems, kindSlotLabel, itemCardSpec } from '../client/src/item-card-logic.js';
import { PAPER_DOLL_ARMOR, PAPER_DOLL_IMPLANTS, RACE_SILHOUETTES } from '../client/src/gear-window-data.js';
import { raceSilhouette, weaponModModel, gearSummary } from '../client/src/gear-window-logic.js';

test('item-card-logic: compareItems covers empty, upgrade, downgrade, sidegrade, same, and multi-slot', () => {
  const t1 = { uid: 'a', ...makeItem('armor.kestrel.legs', 1) };
  const t3 = { uid: 'b', ...makeItem('armor.kestrel.legs', 3) };
  const t3Alt = { uid: 'c', ...makeItem('armor.weave.legs', 3) };

  assert.equal(compareItems(t1, null).status, 'empty');
  assert.equal(compareItems(t3, t1).status, 'upgrade');
  assert.match(compareItems(t3, t1).label, /^Upgrade \(\+/);
  assert.equal(compareItems(t1, t3).status, 'downgrade');
  assert.match(compareItems(t1, t3).label, /^Downgrade \(-/);
  assert.equal(compareItems(t3Alt, t3).status, 'sidegrade');
  assert.equal(compareItems(t3, t3).status, 'same');
  assert.equal(compareItems(t3, t3).label, 'Equipped');

  const mod1 = { uid: 'm1', ...makeItem('mod.burst', 1) };
  const mod2 = { uid: 'm2', ...makeItem('mod.drum', 2) };
  const mod3 = { uid: 'm3', ...makeItem('mod.slug', 3) };
  assert.equal(compareItems(mod3, [mod1, null]).status, 'empty');
  assert.equal(compareItems(mod3, [mod1, mod2]).status, 'upgrade');
});

test('item-card-logic: kindSlotLabel and itemCardSpec include icon metadata, weapon fits, and traits', () => {
  const armor = makeItem('armor.graven.chest', 2, ['max_hp']);
  const specA = itemCardSpec(armor, { worn: null });
  assert.equal(specA.kindSlot, 'Armor · Chest');
  assert.equal(specA.tier, 2);
  assert.equal(specA.compare.status, 'empty');
  assert.equal(specA.traitLines.length, 1);

  const mod = makeItem('mod.burst', 2);
  const specM = itemCardSpec(mod, { compact: true });
  assert.equal(specM.kindSlot, 'Weapon mod');
  assert.equal(specM.faction, 'aurex');
  assert.equal(specM.factionName, 'Aurex Consortium');
  assert.equal(specM.fits, 'carbine');
  assert.ok(specM.fitsName);
  assert.equal(specM.compact, true);
  assert.equal(specM.maxLines, 2);

  assert.equal(kindSlotLabel(null, { kind: 'implant', slot: 'optic' }), 'Implant · Optic');
  assert.equal(kindSlotLabel(null, { kind: 'module', slot: 'doctrine' }), 'Module · Doctrine');
});

test('gear-window-data: paper doll covers all 6 armor pieces, 3 implant sockets, and 4 race silhouettes', () => {
  assert.deepEqual(PAPER_DOLL_ARMOR.map((p) => p.slot).sort(), [...ARMOR_PIECES].sort());
  assert.deepEqual(PAPER_DOLL_IMPLANTS.map((p) => p.slot).sort(), [...IMPLANT_SOCKETS].sort());
  for (const race of ['terran', 'graven', 'lumen', 'kestrel']) {
    assert.ok(RACE_SILHOUETTES[race]?.image?.endsWith('.webp'));
    assert.equal(raceSilhouette(race).name, RACE_SILHOUETTES[race].name);
  }
  assert.equal(raceSilhouette('unknown').name, 'Terran');
});

test('gear-window-logic: weaponModModel maps mods to matching weapons and gearSummary counts sets', () => {
  const burst = makeItem('mod.burst', 2);
  const slug = makeItem('mod.slug', 1);
  const wm = weaponModModel(['carbine', 'pistol', 'scatter'], 'carbine', [burst, slug]);
  assert.equal(wm.weapons.length, 3);
  assert.equal(wm.weapons[0].active, true);
  assert.equal(wm.weapons[0].mods.length, 1);
  assert.equal(wm.weapons[1].mods.length, 0);
  assert.equal(wm.weapons[2].mods.length, 1);

  const inv = {
    eq: {
      head: [makeItem('armor.kestrel.head', 2)],
      shoulders: [makeItem('armor.kestrel.shoulders', 2)],
      chest: [makeItem('armor.weave.chest', 1)],
      hands: [null],
      legs: [null],
      feet: [null],
      cortex: [null],
      optic: [null],
      spine: [null],
      mod: [burst, null],
      program: [null],
      utility: [null],
    },
    pack: [slug, null, null, null, null, null],
    mods: { doctrine: null, logistics: null, ordnance: null, uplink: null },
  };
  const sum = gearSummary(inv);
  assert.equal(sum.equippedCount, 4);
  assert.equal(sum.totalCount, 5);
  assert.ok(sum.rating > 0);
  assert.equal(sum.sets[0].family, 'kestrel');
  assert.equal(sum.sets[0].count, 2);
});
