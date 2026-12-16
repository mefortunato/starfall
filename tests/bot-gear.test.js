// Bot gear: generated loadouts per style and budget, AI commander modules, and bots using gear
// in a match (loot pickups, programs and utilities, cloak and decoys in perception).

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import {
  getBase, getTrait, makeItem, loadoutRating, gearRating, validateItem, SLOTS, MODULE_SLOTS,
} from '../shared/game/items.js';
import {
  BOT_GEAR, BOT_LOOT, BOT_ABILITY, botGearRng, commanderGearRng, effectiveBudget, generateGear, generateModules,
  itemGain, equipPlan, worstPackItem,
} from '../shared/game/bot-gear.js';
import { mulberry32 } from '../shared/terrain.js';

const STYLES = Object.keys(BOT_GEAR.styles);
const BUDGETS = [0, 1, 2, 3, 5, 8, 13, 24, 40, Infinity];
const FACTIONS = [null, 'aurex', 'unbound'];
const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };
const place = (m, p, x, z) => { p.pos.x = x; p.pos.z = z; p.pos.y = m.terrain.heightAt(x, z); };

test('generated gear is deterministic for the same seed and player', () => {
  for (const style of STYLES) {
    for (const budget of [8, 24, Infinity]) {
      const a = generateGear(botGearRng(42, 3), { style, budget, faction: 'aurex' });
      const b = generateGear(botGearRng(42, 3), { style, budget, faction: 'aurex' });
      assert.deepEqual(a, b);
    }
  }
  const one = JSON.stringify(generateGear(botGearRng(42, 3), { style: 'rifleman', budget: 24 }));
  const other = JSON.stringify(generateGear(botGearRng(42, 4), { style: 'rifleman', budget: 24 }));
  assert.notEqual(one, other, 'different players get different gear');
  assert.deepEqual(generateModules(commanderGearRng(5, 1), { budget: 24 }), generateModules(commanderGearRng(5, 1), { budget: 24 }));
});

test('generated gear stays within the budget for every style and band, and fits its slots', () => {
  for (const style of STYLES) {
    const st = BOT_GEAR.styles[style];
    for (const budget of BUDGETS) {
      for (const faction of FACTIONS) {
        for (let seed = 1; seed <= 25; seed++) {
          const items = generateGear(mulberry32(seed * 7919), { style, budget, faction });
          assert.ok(loadoutRating(items) <= effectiveBudget(budget), `${style} ${budget}: ${loadoutRating(items)}`);
          const per = {};
          for (const it of items) {
            assert.ok(validateItem(it), JSON.stringify(it));
            const base = getBase(it.base);
            assert.ok(Object.hasOwn(SLOTS, base.slot), base.id);
            assert.ok(base.faction === null || !faction || base.faction === faction, `${base.id} for ${faction}`);
            if (base.kind === 'mod') assert.ok(st.weapons.includes(base.fits), `${base.id} on a ${style}`);
            per[base.slot] = (per[base.slot] || 0) + 1;
          }
          for (const [slot, n] of Object.entries(per)) assert.ok(n <= SLOTS[slot], `${style}: ${n} ${slot}`);
          if (budget >= 8) assert.ok(items.length >= 3, `${style} ${budget}: only ${items.length} items`);
        }
      }
    }
  }
  // Large budgets are spent well.
  const big = generateGear(mulberry32(1), { style: 'sapper', budget: 24 });
  assert.ok(loadoutRating(big) >= 20, `24 budget spent: ${loadoutRating(big)}`);
});

test('Fresh (budget 0) generates nothing', () => {
  for (const style of STYLES) assert.deepEqual(generateGear(mulberry32(3), { style, budget: 0 }), []);
  assert.deepEqual(generateModules(mulberry32(3), { budget: 0 }), []);
  assert.deepEqual(generateGear(mulberry32(3), { style: 'medic' }), []);
});

test('gear matches the style: top trait family and preferred abilities', () => {
  for (const style of STYLES) {
    const st = BOT_GEAR.styles[style];
    const fam = {};
    let progs = 0, preferred = 0;
    for (let seed = 1; seed <= 60; seed++) {
      for (const it of generateGear(mulberry32(seed), { style, budget: 24, faction: seed % 2 ? 'aurex' : 'unbound' })) {
        for (const t of it.traits) fam[getTrait(t.id).family] = (fam[getTrait(t.id).family] || 0) + 1;
        const base = getBase(it.base);
        if (base.kind === 'program' || base.kind === 'utility') {
          progs++;
          if ([...st.programs, ...st.utilities].includes(base.id)) preferred++;
        }
      }
    }
    // The catalog limits which families a base can roll (scatter mods have no Breach traits),
    // so the most common family must be one of the style's top two.
    const top2 = Object.entries(st.families).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([f]) => f);
    const most = Object.entries(fam).sort((a, b) => b[1] - a[1])[0][0];
    assert.ok(top2.includes(most), `${style}: most common trait family ${most}, expected one of ${top2}`);
    assert.ok(preferred / progs > 0.6, `${style}: ${preferred}/${progs} preferred abilities`);
  }
  // Sappers and breachers lean Breach, medics Support.
  const count = (style, family) => {
    let n = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (const it of generateGear(mulberry32(seed), { style, budget: 24 })) n += it.traits.filter((t) => getTrait(t.id).family === family).length;
    }
    return n;
  };
  assert.ok(count('sapper', 'breach') > count('medic', 'breach') * 2);
  assert.ok(count('medic', 'support') > count('sapper', 'support') * 2);
});

test('generated modules: one per module slot, within the budget', () => {
  for (const budget of BUDGETS) {
    for (const faction of FACTIONS) {
      for (let seed = 1; seed <= 20; seed++) {
        const mods = generateModules(mulberry32(seed), { budget, faction });
        assert.ok(loadoutRating(mods) <= effectiveBudget(budget));
        const slots = mods.map((it) => getBase(it.base).slot);
        assert.equal(new Set(slots).size, slots.length);
        for (const it of mods) {
          assert.ok(validateItem(it));
          assert.equal(getBase(it.base).kind, 'module');
          assert.ok(MODULE_SLOTS.includes(getBase(it.base).slot));
        }
        if (budget >= 8) assert.ok(mods.length >= 2);
      }
    }
  }
});

test('judging loot: gain, the worst pack item, the equip plan', () => {
  const id = (() => { let n = 0; return (it) => ({ uid: `u${++n}`, ...it }); })();
  const eq = Object.fromEntries(Object.entries(SLOTS).map(([s, n]) => [s, Array(n).fill(null)]));
  eq.cortex[0] = id(makeItem('implant.breacher', 1, ['struct_dmg']));
  const inv = { eq, pack: Array(6).fill(null) };
  const w = BOT_GEAR.styles.sapper.weapons;
  const implant = makeItem('implant.reflex', 2); // spine socket (empty)
  assert.equal(itemGain(implant, inv, w), gearRating(implant), 'an empty slot: the whole rating');
  assert.equal(itemGain(makeItem('mod.pierce', 3), inv, w), 0, 'a rail mod is no use to a sapper');
  assert.equal(itemGain(makeItem('module.prefab', 3), inv, w), 0, 'modules are commander gear');
  inv.eq.spine[0] = id(makeItem('implant.adrenal', 1));
  assert.equal(itemGain(makeItem('implant.laststand', 1), inv, w), 0, 'no better than what it has');
  assert.equal(itemGain(makeItem('implant.laststand', 3), inv, w), 4 - 1, 'tier 3 (4) over tier 1 without traits (1)');
  inv.pack[2] = id(makeItem('implant.reflex', 4));
  inv.pack[4] = id(makeItem('mod.pierce', 5));
  assert.equal(worstPackItem(inv, w).uid, inv.pack[4].uid, 'an unusable item goes first');
  const plan = equipPlan(inv, w);
  assert.deepEqual(plan, [{ uid: inv.pack[2].uid, slot: 'spine', i: 0 }], 'the tier 4 spine implant replaces the weakest one');
});

// ---------------------------------------------------------------- in a match

/** An AI-only match after the first spawn. */
function match({ seed = 7, soldiers = 2, budget = 0 } = {}) {
  const m = new Match({ seed, soldiers, settings: { gearBudget: budget } });
  run(m, MATCH.firstSpawnTime + 2.5);
  return m;
}
const botsOf = (m, team) => [...m.players.values()].filter((p) => p.bot && p.team === team);

test('bots join with generated gear up to the budget (brought, not found); Fresh bots have none', () => {
  const m = match({ budget: 8, soldiers: 4 });
  for (const p of m.players.values()) {
    const items = m.inventory.equipped(p);
    assert.ok(items.length > 0, `${p.name} has gear`);
    assert.ok(loadoutRating(items) <= 8);
    assert.ok(items.every((it) => it.found === false));
  }
  const fresh = match({ budget: 0, soldiers: 4 });
  for (const p of fresh.players.values()) assert.equal(fresh.inventory.equipped(p).length, 0);
  // Same seed, same gear.
  const again = match({ budget: 8, soldiers: 4 });
  const gearOf = (mm) => [...mm.players.values()].map((p) => mm.inventory.equipped(p).map((it) => [it.base, it.tier, it.traits]));
  assert.deepEqual(gearOf(m), gearOf(again));
});

test('the AI commander seat holds generated modules within the budget', () => {
  const m = match({ budget: 24 });
  for (const t of m.teams) {
    const mods = t.ai.modules();
    assert.ok(mods.length >= 2, `team ${t.id} modules`);
    assert.ok(loadoutRating(mods) <= 24);
    assert.deepEqual(mods, m.inventory.modulesOf(t.ai.seat));
    assert.ok(![...m.players.values()].includes(t.ai.seat), 'the seat is not a player');
  }
  const fresh = match({ budget: 0 });
  for (const t of fresh.teams) assert.equal(t.ai.modules().length, 0);
});

test('a bot detours to a nearby crate with a better item, picks it up and equips it at its spawn', () => {
  const m = match({ budget: 0, soldiers: 1 });
  const [p] = botsOf(m, 0);
  const base = m.teams[0].stronghold;
  place(m, p, base.x + 14, base.z);
  const loot = m.inventory.newItem(makeItem('armor.sapper.chest', 3), { found: true });
  m.inventory.spawnCrate({ x: base.x + 14 + BOT_LOOT.detour * 0.5, z: base.z, items: [loot], kind: 'kill', ttl: 60 });
  p.bot.lootT = 0;
  let got = false;
  for (let i = 0; i < 20 * 15 && !got; i++) { m.tick(0.05); got = m.inventory.equipped(p).some((it) => it.uid === loot.uid); }
  assert.ok(got, 'the armor is equipped');
  assert.equal([...m.inventory.crates.values()].filter((c) => c.items.some((it) => it.uid === loot.uid)).length, 0);
});

test('a bot ignores a crate with nothing better for it', () => {
  const m = match({ budget: 0, soldiers: 1 });
  const [p] = botsOf(m, 0);
  const base = m.teams[0].stronghold;
  place(m, p, base.x + 14, base.z);
  const mine = m.inventory.newItem(makeItem('armor.sapper.chest', 4), { found: false });
  m.inventory.give(p, mine, { equip: true });
  m.inventory.spawnCrate({ x: base.x + 20, z: base.z, items: [m.inventory.newItem(makeItem('armor.sapper.chest', 1))], kind: 'kill', ttl: 60 });
  p.bot.lootT = 0;
  p.bot.thinkLoot();
  assert.equal(p.bot.loot, null);
});

test('bots use programs and utilities when their triggers hold', () => {
  const m = match({ budget: 0, soldiers: 1 });
  const [p] = botsOf(m, 0);
  const inv = m.inventory, ab = m.abilities;
  // Stim when hurt.
  inv.give(p, inv.newItem(makeItem('utility.stim', 1), { found: false }), { equip: true });
  p.bot.useGear();
  assert.equal(inv.chargesOf(p), 2, 'healthy: no stim');
  p.hp = p.maxHp * (BOT_ABILITY.stimHp - 0.1);
  p.bot.useGear();
  assert.equal(inv.chargesOf(p), 1, 'hurt: stim used');
  // Scan when approaching enemy structures with no enemy in sight (bots use actions: wait out the global cooldown).
  m.time = m.actions.gcdUntil(p);
  inv.give(p, inv.newItem(makeItem('program.scan', 1), { found: false }), { equip: true });
  p.bot.target = null; p.bot.decoy = null;
  p.bot.useGear();
  assert.equal(ab.readyAt(p), 0, 'nothing near: no scan');
  const e = m.teams[1].stronghold;
  place(m, p, e.x + 40, e.z + 40);
  p.bot.useGear();
  assert.ok(ab.readyAt(p) > m.time, 'near the enemy base: scanned');
  // Turret Jack on an enemy turret in range.
  const q = botsOf(m, 1)[0];
  const tm = new Match({ seed: 7, soldiers: 1, settings: { gearBudget: 0 } });
  run(tm, MATCH.firstSpawnTime + 2.5);
  const [b] = botsOf(tm, 0);
  const eb = tm.teams[1].stronghold;
  let turret = null;
  for (let r = 18; r < 60 && !turret; r += 4) {
    for (let a = 0; a < 6.28 && !turret; a += 0.5) {
      const s = tm.build(1, 'sentry', eb.x + Math.sin(a) * r, eb.z + Math.cos(a) * r, 0);
      if (typeof s !== 'string') turret = s;
    }
  }
  if (turret) {
    turret.progress = 1; turret.hp = turret.maxHp;
    tm.inventory.give(b, tm.inventory.newItem(makeItem('program.jack', 1), { found: false }), { equip: true });
    place(tm, b, turret.x + 8, turret.z);
    b.bot.target = null;
    b.bot.useGear();
    assert.ok(tm.abilities.isJacked(turret), 'jacked the turret');
  }
  assert.ok(q);
});

test('bots do not see cloaked enemies unless close, and shoot at enemy decoys', () => {
  const m = match({ budget: 0, soldiers: 1 });
  const [p] = botsOf(m, 0);
  const [q] = botsOf(m, 1);
  const [a, b] = m.map.bases;
  const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
  place(m, p, mx, mz);
  place(m, q, mx + 20, mz);
  p.bot.perceive();
  assert.equal(p.bot.target, q.id, 'sees the enemy');
  m.inventory.give(q, m.inventory.newItem(makeItem('program.cloak', 1), { found: false }), { equip: true });
  assert.equal(m.abilities.use(q, 'program', [1, 0, 0]), null);
  p.bot.perceive();
  assert.equal(p.bot.target, null, 'cloaked: unseen');
  place(m, q, mx + BOT_ABILITY.cloakSeeRange - 1, mz);
  p.bot.perceive();
  assert.equal(p.bot.target, q.id, 'cloaked but close: seen');
  // A decoy closer than any soldier is what it shoots at.
  place(m, q, mx + 70, mz);
  m.inventory.give(q, m.inventory.newItem(makeItem('utility.decoy', 1), { found: false }), { equip: true });
  const before = q.pos.x;
  place(m, q, mx + 12, mz);
  assert.equal(m.abilities.use(q, 'utility', [1, 0, 0]), null);
  place(m, q, before, mz);
  p.bot.perceive();
  assert.ok(p.bot.decoy, 'targets the decoy');
  assert.ok(p.bot.enemy()?.decoy);
});
