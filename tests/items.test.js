// Item catalog, rolls, validation, gear rating and stat conversion (shared/game/items.js).

import test from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32 } from '../shared/terrain.js';
import { WEAPONS } from '../shared/game/data.js';
import { RACES } from '../shared/races.js';
import {
  TIERS, SLOTS, PACK_SIZE, MODULE_SLOTS, BASES, TRAITS, FAMILIES, EFFECTS, MODULE_KEYS, STAT_KEYS,
  ARMOR_PIECES, ARMOR_SHARE, IMPLANT_SOCKETS, IMPLANT_TRIM, ARMOR_FAMILIES,
  getBase, baseStats, combineStats, rollItem, makeItem, validateItem, itemError, traitValue, gearRating,
  loadoutRating, statsFor, itemEffects, moduleEffects, describeItem, allowedTraits, isDrawbackTrait, abilityParams,
} from '../shared/game/items.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('catalog matches the starter catalog in DESIGN §3.6 + §17.18', () => {
  const count = {};
  for (const b of Object.values(BASES)) count[b.kind] = (count[b.kind] || 0) + 1;
  assert.deepEqual(count, { armor: 48, implant: 10, mod: 11, program: 7, utility: 5, module: 12 });
  assert.deepEqual(SLOTS, {
    head: 1, shoulders: 1, chest: 1, hands: 1, legs: 1, feet: 1,
    cortex: 1, optic: 1, spine: 1, mod: 2, program: 1, utility: 1,
  });
  assert.equal(PACK_SIZE, 6);
  assert.deepEqual(MODULE_SLOTS, ['doctrine', 'logistics', 'ordnance', 'uplink']);
  assert.deepEqual(TIERS.map((t) => [t.tier, t.traitSlots, t.strength, t.rating]),
    [[1, 1, 1, 1], [2, 1, 1.12, 2], [3, 2, 1.24, 4], [4, 2, 1.36, 6], [5, 3, 1.48, 9]]);
  assert.equal(getBase('nope'), null);
  assert.equal(getBase('implant.breacher').name, 'Breacher Cortex');
  for (const slot of MODULE_SLOTS) assert.equal(Object.values(BASES).filter((b) => b.slot === slot).length >= 2, true);
  for (const p of ARMOR_PIECES) assert.equal(Object.values(BASES).filter((b) => b.slot === p).length, Object.keys(ARMOR_FAMILIES).length);
  for (const s of IMPLANT_SOCKETS) assert.ok(Object.values(BASES).filter((b) => b.slot === s).length >= 3);
});

test('every base is well formed and can fill a tier 5 item', () => {
  for (const b of Object.values(BASES)) {
    assert.match(b.id, new RegExp(`^${b.kind}\\.`), b.id);
    assert.ok(b.name && b.desc, b.id);
    assert.ok([null, 'aurex', 'unbound'].includes(b.faction), b.id);
    for (const f of b.families) assert.ok(FAMILIES[f], `${b.id} family ${f}`);
    if (b.kind === 'module') assert.ok(MODULE_SLOTS.includes(b.slot), b.id);
    else if (b.kind === 'armor') { assert.ok(ARMOR_PIECES.includes(b.piece), b.id); assert.equal(b.slot, b.piece); }
    else if (b.kind === 'implant') { assert.ok(IMPLANT_SOCKETS.includes(b.socket), b.id); assert.equal(b.slot, b.socket); }
    else assert.equal(b.slot, b.kind);
    if (b.kind === 'mod') assert.ok(WEAPONS[b.fits], `${b.id} fits ${b.fits}`);
    if (b.kind === 'program') assert.ok(b.program.cooldown > 0, b.id);
    if (b.kind === 'utility') assert.ok(b.utility.charges > 0, b.id);
    if (b.kind === 'module') {
      for (const k of Object.keys({ ...b.module, ...b.penalty })) assert.ok(MODULE_KEYS[k], `${b.id} key ${k}`);
    } else {
      for (const k of Object.keys({ ...b.stats, ...b.penalty })) assert.ok(STAT_KEYS[k], `${b.id} stat ${k}`);
    }
    for (const k of Object.keys(b.effects || {})) assert.ok(EFFECTS[k], `${b.id} effect ${k}`);
    if (b.penaltyExemptRace) assert.ok(RACES[b.penaltyExemptRace], b.id);
    const plain = allowedTraits(b.id).filter((id) => !isDrawbackTrait(id));
    assert.ok(plain.length >= 3, `${b.id} needs 3 ordinary traits, has ${plain.length}`);
    // Every tier rolls a full, valid item.
    const rng = mulberry32(b.id.length);
    for (let tier = 1; tier <= 5; tier++) {
      const it = rollItem(rng, { base: b.id, tier });
      assert.equal(it.traits.length, TIERS[tier - 1].traitSlots);
      assert.ok(validateItem(it), `${b.id} T${tier}: ${itemError(it)}`);
    }
  }
});

test('every trait is well formed and there are drawback traits', () => {
  for (const t of Object.values(TRAITS)) {
    assert.ok(FAMILIES[t.family], t.id);
    assert.ok(t.max > t.min, t.id);
    const targets = [t.stat, t.effect, t.module].filter(Boolean);
    assert.equal(targets.length, 1, t.id);
    if (t.stat) assert.ok(STAT_KEYS[t.stat] && t.target === 'soldier', t.id);
    if (t.effect) assert.ok(EFFECTS[t.effect] && t.target === 'soldier', t.id);
    if (t.module) assert.ok(MODULE_KEYS[t.module] && t.target === 'module', t.id);
    if (t.drawback) {
      const d = t.drawback;
      assert.ok(d.stat ? STAT_KEYS[d.stat] : d.effect ? EFFECTS[d.effect] : MODULE_KEYS[d.module], t.id);
    }
  }
  assert.ok(Object.values(TRAITS).filter((t) => t.drawback && t.target === 'soldier').length >= 3);
});

test('rollItem is deterministic for a seed', () => {
  const roll = (seed) => { const rng = mulberry32(seed); return Array.from({ length: 50 }, () => rollItem(rng)); };
  assert.deepEqual(roll(123), roll(123));
  assert.notDeepEqual(roll(123), roll(124));
  for (const it of roll(99)) assert.ok(validateItem(it), itemError(it));
});

test('rollItem honours options and makes drawback traits rarer', () => {
  const rng = mulberry32(5);
  for (let i = 0; i < 40; i++) {
    const it = rollItem(rng, { kind: 'mod', faction: 'aurex', tier: 5 });
    const b = getBase(it.base);
    assert.equal(b.kind, 'mod');
    assert.ok(b.faction === 'aurex' || b.faction === null);
    assert.equal(it.tier, 5);
    assert.ok(it.traits.filter((t) => isDrawbackTrait(t.id)).length <= 1);
  }
  const t3 = rollItem(rng, { tierWeights: [0, 0, 1, 0, 0] });
  assert.equal(t3.tier, 3);
  assert.throws(() => rollItem(rng, { base: 'armor.none' }));
  // Over many rolls on an item whose families hold drawback traits, drawbacks appear but less often
  // than an ordinary trait would.
  let drawback = 0, total = 0;
  const pool = allowedTraits('implant.overclock');
  const share = pool.filter(isDrawbackTrait).length / pool.length;
  for (let i = 0; i < 2000; i++) {
    for (const t of rollItem(rng, { base: 'implant.overclock', tier: 1 }).traits) { total++; if (isDrawbackTrait(t.id)) drawback++; }
  }
  assert.ok(drawback > 0 && drawback / total < share, `drawback share ${drawback / total} vs uniform ${share}`);
});

test('validateItem rejects bad items', () => {
  const ok = { base: 'implant.breacher', tier: 3, traits: [{ id: 'struct_dmg', roll: 0.82 }, { id: 'capture_speed', roll: 0 }] };
  assert.ok(validateItem(ok));
  assert.ok(validateItem({ ...ok, uid: 'itm_1' }));
  const bad = [
    null,
    { ...ok, base: 'implant.nope' },
    { ...ok, tier: 0 }, { ...ok, tier: 6 }, { ...ok, tier: 2.5 }, { ...ok, tier: '3' },
    { ...ok, traits: [{ id: 'headshot', roll: 0.5 }] }, // precision is not a Breacher family
    { ...ok, traits: [{ id: 'cmd_struct_hp', roll: 0.5 }] }, // module trait on a soldier item
    { ...ok, traits: [{ id: 'nope', roll: 0.5 }] },
    { ...ok, tier: 1 }, // two traits, one slot
    { ...ok, traits: [{ id: 'struct_dmg', roll: 1.2 }] },
    { ...ok, traits: [{ id: 'struct_dmg', roll: -0.1 }] },
    { ...ok, traits: [{ id: 'struct_dmg', roll: NaN }] },
    { ...ok, traits: [{ id: 'struct_dmg' }] },
    { ...ok, traits: [{ id: 'struct_dmg', roll: 0.1 }, { id: 'struct_dmg', roll: 0.2 }] },
    { ...ok, traits: null },
  ];
  for (const it of bad) assert.equal(validateItem(it), false, JSON.stringify(it));
  assert.throws(() => makeItem('implant.breacher', 1, ['struct_dmg', 'capture_speed']));
  assert.deepEqual(makeItem('implant.breacher', 1, ['struct_dmg']), { base: 'implant.breacher', tier: 1, traits: [{ id: 'struct_dmg', roll: 0.5 }] });
});

test('traitValue grows with roll and tier', () => {
  close(traitValue('dmg_players', 0, 1), 0.04);
  close(traitValue('dmg_players', 1, 1), 0.10);
  assert.ok(traitValue('dmg_players', 0.5, 5) > traitValue('dmg_players', 0.5, 1));
  assert.ok(traitValue('dmg_players', 0.6, 3) > traitValue('dmg_players', 0.4, 3));
});

test('gear rating follows DESIGN §3.2 and §17.18', () => {
  assert.equal(gearRating(makeItem('implant.reflex', 1, [])), 1);
  assert.equal(gearRating(makeItem('implant.reflex', 1, ['fleet'])), 2);
  assert.equal(gearRating(makeItem('implant.reflex', 3, ['fleet', 'fire_rate'])), 6);
  assert.equal(gearRating(makeItem('implant.reflex', 5, ['fleet', 'fire_rate', 'tight_spread'])), 12);
  // Drawback traits add no rating.
  assert.equal(gearRating(makeItem('implant.reflex', 5, ['fleet', 'fire_rate', 'sprinter'])), 11);
  assert.equal(gearRating(makeItem('implant.reflex', 2, ['sprinter'])), 2);
  // Armor piece ratings scale by ARMOR_SHARE and a full set of 6 pieces sums to the old armor rating.
  assert.equal(gearRating(makeItem('armor.weave.chest', 1, [])), 0.3);
  assert.equal(gearRating(makeItem('armor.weave.chest', 1, ['max_hp'])), 0.6);
  assert.equal(gearRating(makeItem('armor.weave.feet', 1, ['max_hp'])), 0.2);
  const fullSet = ARMOR_PIECES.map((p) => makeItem(`armor.weave.${p}`, 1, ['max_hp']));
  assert.equal(loadoutRating(fullSet), 2);
  assert.equal(loadoutRating([makeItem('armor.weave.chest', 1, ['max_hp']), null, makeItem('implant.reflex', 4, [])]), 6.6);
  assert.equal(loadoutRating([]), 0);
});

test('an empty list gives neutral stats, effects and module effects', () => {
  const neutral = baseStats();
  assert.deepEqual(neutral, { speed: 1, jump: 1, fireRate: 1, reload: 1, magazine: 1, maxHp: 0, dmgPlayers: 1,
    dmgStructures: 1, dmgTaken: 1, spread: 1, regen: 1, heal: 1 });
  assert.deepEqual(statsFor([]), neutral);
  assert.deepEqual(statsFor(undefined), neutral);
  assert.deepEqual(itemEffects([]), {});
  const m = moduleEffects([]);
  for (const [k, def] of Object.entries(MODULE_KEYS)) assert.equal(m[k], def.op === 'mul' ? 1 : 0, k);
  baseStats().speed = 5;
  assert.equal(baseStats().speed, 1, 'baseStats returns a fresh object');
});

test('combineStats multiplies multipliers and adds maxHp', () => {
  const c = combineStats({ ...baseStats(), dmgTaken: 0.8, maxHp: 20 }, { fireRate: 1.12, dmgTaken: 0.9, maxHp: -15 });
  close(c.dmgTaken, 0.72);
  close(c.fireRate, 1.12);
  assert.equal(c.maxHp, 5);
  assert.equal(c.speed, 1);
});

test('statsFor combines items: multiplicative multipliers, additive maxHp, tier strength, implant trim', () => {
  // Full 6-piece Tier 1 armor set matches the old single armor stats.
  const aegisSet = ARMOR_PIECES.map((p) => makeItem(`armor.aegis.${p}`, 1, []));
  const s = statsFor([...aegisSet, makeItem('implant.overclock', 1, []), makeItem('implant.reflex', 1, [])]);
  close(s.dmgTaken, 0.8, 0.005);
  close(s.speed, 0.92, 0.005);
  close(s.fireRate, 1 + 0.12 * IMPLANT_TRIM);
  close(s.reload, 0.75 ** IMPLANT_TRIM);
  assert.equal(s.maxHp, -15);
  // Two hp items add.
  const weaveSet = ARMOR_PIECES.map((p) => makeItem(`armor.weave.${p}`, 1, []));
  assert.equal(statsFor([...weaveSet, makeItem('implant.overclock', 1, [])]).maxHp, 5);
  // Tier strength scales the upside, not the fixed penalty.
  const t5 = statsFor(ARMOR_PIECES.map((p) => makeItem(`armor.weave.${p}`, 5, [])));
  close(t5.maxHp, 20 * 1.48);
  const aegis5 = statsFor(ARMOR_PIECES.map((p) => makeItem(`armor.aegis.${p}`, 5, [])));
  assert.ok(aegis5.dmgTaken < 0.8 && aegis5.dmgTaken > 0);
  close(aegis5.speed, 0.92, 0.005);
  const oc5 = statsFor([makeItem('implant.overclock', 5, [])]);
  close(oc5.fireRate, 1 + 0.12 * 1.48 * IMPLANT_TRIM);
  assert.equal(oc5.maxHp, -15);
  // Traits: stat traits multiply in, drawback traits apply their fixed downside.
  const tr = statsFor([makeItem('armor.weave.chest', 3, [{ id: 'hardened', roll: 1 }, { id: 'max_hp', roll: 0 }]),
    makeItem('armor.aegis.chest', 1, [])]);
  close(tr.dmgTaken, (1 - 0.06 * 1.16) * (0.8 ** ARMOR_SHARE.chest), 0.002);
  close(tr.maxHp, 6 * 1.24 + 5 * 1.16);
  const th = statsFor([makeItem('implant.overclock', 1, [{ id: 'trigger_happy', roll: 0 }])]);
  close(th.fireRate, (1 + 0.12 * IMPLANT_TRIM) * 1.2);
  close(th.magazine, 0.8);
  // Modules are ignored by statsFor.
  assert.deepEqual(statsFor([makeItem('module.prefab', 5, [])]), baseStats());
});

test('weapon mods count only with the weapon they fit; race exemptions', () => {
  const items = [makeItem('mod.hollow', 1, [{ id: 'dmg_players', roll: 1 }]), makeItem('mod.drum', 1, [])];
  assert.deepEqual(statsFor(items), baseStats());
  const pistol = statsFor(items, { weapon: 'pistol' });
  close(pistol.dmgPlayers, 1.25 * 1.1);
  close(pistol.dmgStructures, 0.5);
  assert.equal(pistol.magazine, 1);
  const carbine = statsFor(items, { weapon: 'carbine' });
  close(carbine.magazine, 50 / 30);
  close(carbine.reload, 1.4);
  assert.equal(carbine.dmgPlayers, 1);
  const bulwark = [makeItem('armor.graven.chest', 1, [])];
  close(statsFor(bulwark).speed, 0.962, 0.002);
  close(statsFor(bulwark, { race: 'terran' }).speed, 0.962, 0.002);
  assert.equal(statsFor(bulwark, { race: 'graven' }).speed, 1);
});

test('itemEffects aggregates conditional effects', () => {
  const e = itemEffects([
    makeItem('implant.breacher', 1, []),
    makeItem('implant.hunter', 3, [{ id: 'alien_dmg', roll: 0 }]),
    makeItem('implant.scavenger', 1, []),
    makeItem('mod.burst', 1, []),
    makeItem('armor.weave.chest', 2, ['juggernaut']),
  ]);
  close(e.structDmgEnemyTerritory, 0.15 * IMPLANT_TRIM);
  close(e.alienDmg, 0.2 * 1.24 * IMPLANT_TRIM + 0.08 * 1.16);
  close(e.pickupRadius, 6 * IMPLANT_TRIM);
  close(e.lootChance, 0.15 * IMPLANT_TRIM);
  assert.equal(e.burst, 1);
  assert.equal(e.noSprint, 1);
  for (const k of Object.keys(e)) assert.ok(EFFECTS[k], k);
  assert.equal(itemEffects([makeItem('mod.burst', 1, [])], { weapon: 'rail' }).burst, undefined);
  assert.deepEqual(itemEffects([makeItem('module.longwatch', 1, [])]), {});
});

test('moduleEffects combines commander modules', () => {
  const m = moduleEffects([makeItem('module.longwatch', 1, []), makeItem('module.deepbore', 1, []),
    makeItem('module.freight', 1, []), makeItem('module.splitlance', 1, []), makeItem('implant.breacher', 1, [])]);
  close(m.turretRange, 1.2);
  close(m.turretCost, 1.15);
  close(m.extractorIncome, 1.25);
  assert.equal(m.extractorCost, 40);
  assert.equal(m.vaultSlots, 2);
  assert.equal(m.uplinkCost, 100);
  assert.equal(m.strikeSplit, 3);
  const prefab = moduleEffects([makeItem('module.prefab', 3, [{ id: 'cmd_build_time', roll: 1 }, { id: 'cmd_rush', roll: 0 }])]);
  close(prefab.buildTime, 0.7 ** 1.24 * (1 - 0.12 * 1.16) * (1 - 0.15 * 1.16));
  close(prefab.structHp, 0.9 * 0.88);
});

test('abilityParams scales programs and utilities by tier', () => {
  const t1 = abilityParams(makeItem('program.wall', 1, []));
  assert.equal(t1.cooldown, 35);
  assert.equal(t1.hp, 300);
  const t5 = abilityParams(makeItem('program.wall', 5, []));
  close(t5.hp, 300 * 1.48);
  close(t5.cooldown, 35 / 1.48);
  assert.equal(abilityParams(makeItem('utility.stim', 1, [])).charges, 2);
  assert.equal(abilityParams(makeItem('armor.weave.chest', 1, [])), null);
});

test('describeItem produces tooltip lines for every base', () => {
  const rng = mulberry32(3);
  for (const id of Object.keys(BASES)) {
    const it = rollItem(rng, { base: id, tier: 5 });
    const d = describeItem(it);
    assert.equal(d.name, BASES[id].name);
    assert.equal(d.tierName, 'Relic');
    assert.equal(d.kind, BASES[id].kind);
    assert.ok(d.lines.length >= 1 + it.traits.length, id);
    for (const line of d.lines) assert.ok(typeof line === 'string' && line.length && !/NaN|undefined|\{v\}/.test(line), `${id}: ${line}`);
  }
  const d = describeItem(makeItem('armor.aegis.chest', 1, [{ id: 'hardened', roll: 1 }]));
  assert.deepEqual(d.lines, ['-6% damage taken', 'Drawback: -3% move speed', 'Hardened (Bulwark): -6% damage taken']);
});

test('items.js uses no Math.random', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const f of ['../shared/game/items.js', '../shared/game/items-data.js']) {
    const src = await readFile(new URL(f, import.meta.url), 'utf8');
    assert.ok(!src.includes('Math.random'), f);
  }
});
