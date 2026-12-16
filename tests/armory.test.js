import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUDGETS, budgetValue, soloSettings, emptyLoadout, sanitizeLoadout, loadoutRatings, withinBudget,
  gearMessage, presets, parseSaved, serializeState, withTier, basesForSlot, baseFitsSlot, budgetText,
} from '../client/src/armory.js';
import { SLOTS, MODULE_SLOTS, validateItem, makeItem, loadoutRating } from '../shared/game/items.js';
import { fits } from '../shared/game/systems/inventory.js';

test('budgets follow DESIGN §5', () => {
  assert.deepEqual(BUDGETS.map((b) => [b.id, b.value]), [['fresh', 0], ['skirmish', 8], ['veteran', 24], ['unlimited', Infinity]]);
  assert.equal(budgetValue('unlimited'), Infinity);
  assert.equal(budgetValue('nonsense'), 8, 'unknown ids fall back to Skirmish');
  assert.deepEqual(soloSettings('veteran'), { sandbox: true, gearBudget: 24 });
  assert.equal(budgetText(3, Infinity), '3 / ∞');
});

test('empty loadout has every slot and sends no gear', () => {
  const lo = emptyLoadout();
  for (const [slot, n] of Object.entries(SLOTS)) assert.deepEqual(lo.eq[slot], Array(n).fill(null));
  assert.deepEqual(Object.keys(lo.mods), MODULE_SLOTS);
  assert.deepEqual(loadoutRatings(lo), { soldier: 0, modules: 0 });
  assert.equal(gearMessage(lo), null);
  assert.ok(withinBudget(lo, 0));
});

test('ratings count soldier gear and modules separately against the budget', () => {
  const lo = emptyLoadout();
  lo.eq.chest[0] = makeItem('armor.aegis.chest', 3, ['hardened', 'max_hp']); // (4 + 2) * 0.3 = 1.8
  lo.eq.spine[0] = makeItem('implant.reflex', 1, []); // 1
  lo.mods.doctrine = makeItem('module.prefab', 2, ['cmd_build_time']); // 2 + 1
  assert.deepEqual(loadoutRatings(lo), { soldier: 2.8, modules: 3 });
  assert.ok(withinBudget(lo, 8));
  assert.ok(!withinBudget(lo, 2.5));
  lo.mods.uplink = makeItem('module.xenoscope', 5, []); // +9
  assert.ok(!withinBudget(lo, 8), 'modules over budget on their own');
  assert.ok(withinBudget(lo, Infinity));
});

test('drawback traits add no rating', () => {
  const lo = emptyLoadout();
  lo.eq.chest[0] = makeItem('armor.graven.chest', 1, ['glass_cannon']);
  assert.equal(loadoutRatings(lo).soldier, 0.3);
});

test('gear message has the join contract shape and every item validates and fits', () => {
  for (const p of presets()) {
    const g = gearMessage(p.loadout);
    assert.ok(g, p.id);
    assert.deepEqual(Object.keys(g).sort(), ['eq', 'mods']);
    for (const [slot, n] of Object.entries(SLOTS)) {
      assert.ok(Array.isArray(g.eq[slot]) && g.eq[slot].length === n, `${p.id} ${slot}`);
      for (const it of g.eq[slot]) if (it) { assert.ok(validateItem(it), `${p.id} ${it.base}`); assert.ok(fits(it, slot)); }
    }
    for (const slot of MODULE_SLOTS) {
      const it = g.mods[slot];
      if (it) { assert.ok(validateItem(it), `${p.id} ${it.base}`); assert.ok(fits(it, slot)); }
    }
    // Plain JSON, survives the wire.
    assert.deepEqual(JSON.parse(JSON.stringify(g)), g);
  }
});

test('presets fit their own budgets', () => {
  const list = presets();
  assert.ok(list.length >= 3);
  for (const name of ['Assault Veteran', 'Breacher', 'Scout']) assert.ok(list.some((p) => p.name === name), name);
  for (const p of list) {
    const budget = budgetValue(p.budget);
    const items = Object.values(p.loadout.eq).flat().filter(Boolean);
    assert.ok(loadoutRating(items) <= budget, `${p.id} soldier gear`);
    assert.ok(loadoutRating(Object.values(p.loadout.mods).filter(Boolean)) <= budget, `${p.id} modules`);
    assert.ok(withinBudget(p.loadout, budget));
  }
});

test('presets are fresh copies', () => {
  const a = presets()[0], b = presets()[0];
  a.loadout.eq.chest[0] = null;
  assert.ok(b.loadout.eq.chest[0]);
});

test('sanitizeLoadout drops invalid, misplaced and malformed items', () => {
  const lo = sanitizeLoadout({
    eq: {
      chest: [{ base: 'implant.reflex', tier: 1, traits: [] }], // wrong slot
      spine: [{ base: 'implant.reflex', tier: 2, traits: [{ id: 'fleet', roll: 0.3, junk: 1 }] }],
      cortex: [{ base: 'implant.reflex', tier: 2, traits: [] }], // spine implant in cortex
      optic: [{ base: 'implant.optic', tier: 9, traits: [] }], // bad tier
      mod: 'nope',
    },
    mods: { doctrine: { base: 'module.prefab', tier: 1, traits: [{ id: 'cmd_income', roll: 2 }] }, uplink: { base: 'module.xenoscope', tier: 1, traits: [] } },
  });
  assert.deepEqual(lo.eq.chest, [null]);
  assert.deepEqual(lo.eq.spine, [{ base: 'implant.reflex', tier: 2, traits: [{ id: 'fleet', roll: 0.3 }] }]);
  assert.deepEqual(lo.eq.cortex, [null]);
  assert.deepEqual(lo.eq.optic, [null]);
  assert.deepEqual(lo.eq.mod, [null, null]);
  assert.equal(lo.mods.doctrine, null, 'roll out of range');
  assert.deepEqual(lo.mods.uplink, { base: 'module.xenoscope', tier: 1, traits: [] });
  assert.deepEqual(sanitizeLoadout(null), emptyLoadout());
});

test('saved state round-trips and stores Unlimited by name', () => {
  const p = presets().find((x) => x.budget === 'unlimited');
  const json = serializeState({ budget: 'unlimited', loadout: p.loadout });
  assert.ok(!json.includes('Infinity'));
  assert.equal(JSON.parse(json).budget, 'unlimited');
  const back = parseSaved(json);
  assert.equal(back.budget, 'unlimited');
  assert.deepEqual(back.loadout, p.loadout);
  assert.deepEqual(parseSaved('{garbage'), { budget: 'skirmish', loadout: emptyLoadout() });
  assert.deepEqual(parseSaved(null), { budget: 'skirmish', loadout: emptyLoadout() });
  assert.equal(parseSaved('{"budget":"huge"}').budget, 'skirmish');
});

test('withTier drops traits beyond the new tier slots', () => {
  const it = makeItem('implant.reflex', 5, ['fleet', 'fire_rate', 'quick_reload']);
  const t3 = withTier(it, 3);
  assert.equal(t3.traits.length, 2);
  assert.ok(validateItem(t3));
  assert.ok(validateItem(withTier(it, 1)));
});

test('every slot has catalog bases and they fit', () => {
  for (const slot of [...Object.keys(SLOTS), ...MODULE_SLOTS]) {
    const list = basesForSlot(slot);
    assert.ok(list.length > 0, slot);
    for (const b of list) assert.ok(baseFitsSlot(b.id, slot) && fits({ base: b.id }, slot));
  }
});
