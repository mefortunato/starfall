// The inventory system: slots, pack, crates, pickup/drop/equip rules, stats, the death backpack,
// join gear (Sandbox Armory) and the item effects it implements.

import { SERVICES } from '../shared/game/services-data.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES } from '../shared/game/data.js';
import { makeItem, itemEffects, SLOTS, PACK_SIZE, EFFECTS } from '../shared/game/items.js';
import { INVENTORY } from '../shared/game/inventory-data.js';
import { getRace } from '../shared/races.js';

const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };

/** A match with one human soldier on team 0, spawned. Returns { m, p, got, c, inv }. */
function setup({ seed = 9, race = 'terran', settings, gear, spawn = true } = {}) {
  const m = new Match({ seed, soldiers: 1, settings: { extras: false } });
  if (settings) m.settings = settings;
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'Tester', race, team: 0, role: 'soldier', gear });
  const p = c.player;
  if (spawn) run(m, MATCH.firstSpawnTime + 0.5);
  return { m, p, got, c, inv: m.inventory };
}

/** Moves p to (x, z) on the ground. */
function place(m, p, x, z) {
  p.pos.x = x; p.pos.z = z; p.pos.y = m.terrain.heightAt(x, z);
}

/** A spot between the bases, far from any spawn point. */
function midField(m) {
  const [a, b] = m.map.bases;
  return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
}

/** Turns the stronghold auto-heal (services) off for one test, restoring it afterwards. */
function noAutoHeal(t) {
  const was = SERVICES.heal.perSecond;
  SERVICES.heal.perSecond = 0;
  t.after(() => { SERVICES.heal.perSecond = was; });
}

const last = (got, t) => got.filter((g) => g.t === t).at(-1);
const item = (inv, base, tier = 1, traits = [], found = true) => inv.newItem(makeItem(base, tier, traits), { found });

test('the system is registered, sets match.inventory and sends inventory and crates in welcome', () => {
  const { m, got, inv } = setup({ spawn: false });
  assert.ok(inv && typeof inv.pickup === 'function');
  const w = got.find((g) => g.t === 'welcome').sys.inventory;
  assert.deepEqual(Object.keys(w.inv.eq).sort(), Object.keys(SLOTS).sort());
  assert.equal(w.inv.pack.length, PACK_SIZE);
  assert.deepEqual(w.loot, []);
  assert.equal(w.inv.canEquip, true, 'not yet spawned counts as dead');
  const sh1 = m.teams[1].stronghold;
  const id = inv.spawnCrate({ x: sh1.x + 5, z: sh1.z, items: [item(inv, 'implant.breacher')] });
  const c2 = m.addClient(() => {});
  const got2 = [];
  c2.send = (msg) => got2.push(msg);
  m.message(c2, { t: 'join', deploy: true, name: 'Late', team: 1 });
  const loot = got2.find((g) => g.t === 'welcome').sys.inventory.loot;
  assert.equal(loot.length, 1);
  assert.equal(loot[0].id, id);
  assert.equal(loot[0].items[0].base, 'implant.breacher');
});

test('uids are deterministic and items keep found', () => {
  const a = setup({ spawn: false }).inv, b = setup({ spawn: false }).inv;
  const x = item(a, 'armor.weave.chest'), y = item(b, 'armor.weave.chest');
  assert.equal(x.uid, y.uid);
  assert.match(x.uid, /^i\d+$/);
  assert.equal(x.found, true);
  assert.equal(item(a, 'armor.weave.chest', 1, [], false).found, false);
  assert.throws(() => a.newItem({ base: 'nope', tier: 1, traits: [] }));
});

test('pickup: within range, out of range, full pack; crates update and disappear', () => {
  const { m, p, got, inv } = setup();
  const it1 = item(inv, 'implant.breacher', 1, [], false), it2 = item(inv, 'implant.optic');
  const id = inv.spawnCrate({ x: p.pos.x + 2, z: p.pos.z, items: [it1, it2] });
  assert.ok(got.some((g) => g.t === 'loot' && g.id === id && g.items.length === 2));
  const far = inv.spawnCrate({ x: p.pos.x + 20, z: p.pos.z, items: [item(inv, 'armor.lumen.chest')] });

  m.message(p.client, { t: 'pickup', id: far });
  assert.equal(last(got, 'err').m, 'Too far away');
  assert.equal(inv.crates.get(far).items.length, 1);

  m.message(p.client, { t: 'pickup', id, uid: it2.uid });
  assert.equal(inv.invOf(p).pack[0].uid, it2.uid);
  assert.equal(last(got, 'loot').items.length, 1, 'crate contents re-sent');
  m.message(p.client, { t: 'pickup', id });
  assert.equal(inv.invOf(p).pack[1].uid, it1.uid);
  assert.equal(inv.invOf(p).pack[1].found, true, 'picked-up loot is found');
  assert.ok(!inv.crates.has(id));
  assert.equal(last(got, 'lootdel').id, id);
  assert.equal(last(got, 'inv').pack[1].uid, it1.uid);

  for (let k = 2; k < PACK_SIZE; k++) inv.give(p, item(inv, 'implant.optic'));
  const near = inv.spawnCrate({ x: p.pos.x, z: p.pos.z, items: [item(inv, 'armor.weave.chest')] });
  assert.equal(inv.pickup(p, near), 'Pack full');
  assert.equal(inv.crates.get(near).items.length, 1);

  m.kill(p, null, null, true);
  assert.equal(inv.pickup(p, near), 'Only living soldiers can pick up items');
});

test('pickupRadius (Scavenger Chip) extends pickup range', () => {
  const { p, inv } = setup();
  inv.give(p, item(inv, 'implant.scavenger'), { equip: true });
  const id = inv.spawnCrate({ x: p.pos.x + INVENTORY.pickupRange + 4, z: p.pos.z, items: [item(inv, 'armor.weave.chest')] });
  assert.equal(inv.pickup(p, id), null);
});

test('drop: from pack or equipment into a new crate at the feet', () => {
  const { m, p, got, inv } = setup();
  const a = item(inv, 'implant.optic'), b = item(inv, 'armor.weave.chest');
  inv.give(p, a);
  inv.give(p, b, { equip: true });
  m.message(p.client, { t: 'drop', uid: a.uid });
  const l = last(got, 'loot');
  assert.equal(l.kind, 'crate');
  assert.equal(l.items[0].uid, a.uid);
  assert.ok(Math.abs(l.x - p.pos.x) < 0.01 && Math.abs(l.z - p.pos.z) < 0.01);
  assert.ok(Math.abs(l.until - (m.time + INVENTORY.crateTtl)) < 1e-6);
  assert.equal(inv.invOf(p).pack[0], null);
  assert.equal(inv.drop(p, b.uid), null);
  assert.equal(inv.invOf(p).eq.chest[0], null);
  assert.equal(inv.drop(p, 'nope'), 'No such item');
  // Crates despawn when their time is up (other systems' crates, e.g. supply drops, may exist meanwhile).
  const dropped = [...inv.crates.values()].filter((c) => c.kind === 'crate').map((c) => c.id);
  assert.equal(dropped.length, 2);
  run(m, INVENTORY.crateTtl + 1);
  for (const id of dropped) assert.equal(inv.crates.has(id), false);
});

test('equip: while dead or at a spawn point; refused mid-field; wrong slot refused; swaps', () => {
  const { m, p, got, inv } = setup();
  const optic = item(inv, 'implant.optic'), anchor = item(inv, 'implant.anchor'), weave = item(inv, 'armor.weave.chest');
  inv.give(p, optic); inv.give(p, anchor); inv.give(p, weave);

  // At the stronghold (just spawned there).
  assert.equal(inv.canEquipNow(p), true);
  m.message(p.client, { t: 'equip', uid: optic.uid, slot: 'optic', i: 0 });
  assert.equal(inv.invOf(p).eq.optic[0].uid, optic.uid);
  assert.equal(inv.invOf(p).pack[0], null);

  // Wrong kind/socket for the slot, bad index, unknown slot.
  assert.equal(inv.equip(p, weave.uid, 'optic', 0), 'That item does not fit there');
  assert.equal(inv.equip(p, weave.uid, 'cortex', 0), 'That item does not fit there');
  assert.equal(inv.equip(p, weave.uid, 'doctrine', 0), 'That item does not fit there');
  assert.equal(inv.equip(p, weave.uid, 'chest', 1), 'Bad slot');
  assert.equal(inv.equip(p, weave.uid, 'pocket', 0), 'Bad slot');

  // Swap: anchor from the pack into optic 0; the optic goes back to the anchor's pack slot.
  const k = inv.invOf(p).pack.findIndex((x) => x?.uid === anchor.uid);
  assert.equal(inv.equip(p, anchor.uid, 'optic', 0), null);
  assert.equal(inv.invOf(p).eq.optic[0].uid, anchor.uid);
  assert.equal(inv.invOf(p).pack[k].uid, optic.uid);

  // Mid-field: soldier slots refused, in both directions.
  const mid = midField(m);
  place(m, p, mid.x, mid.z);
  assert.equal(inv.canEquipNow(p), false);
  m.tick(0.05);
  assert.equal(last(got, 'inv').canEquip, false, 'inv re-sent when canEquip changes');
  // Tier 1 and 2 gear changes anywhere (D.1 part 2); tier 3+ is refused away from base, in both directions.
  assert.equal(inv.equip(p, weave.uid, 'chest'), null);
  assert.equal(inv.equip(p, weave.uid, null), null);
  const hi = item(inv, 'armor.weave.chest', 3);
  inv.give(p, hi);
  assert.match(inv.equip(p, hi.uid, 'chest'), /stronghold or an outpost/);
  assert.equal(inv.invOf(p).eq.chest[0], null);
  // Modules any time.
  const mod = item(inv, 'module.prefab');
  inv.give(p, mod);
  assert.equal(inv.equip(p, mod.uid, 'doctrine'), null);
  assert.equal(inv.invOf(p).mods.doctrine.uid, mod.uid);
  assert.equal(inv.equip(p, mod.uid, 'logistics'), 'That item does not fit there');
  assert.equal(inv.equip(p, mod.uid, null), null);
  assert.equal(inv.invOf(p).mods.doctrine, null);

  // Dead: allowed anywhere.
  m.kill(p, null, null, true);
  assert.equal(inv.equip(p, weave.uid, 'chest'), null);
  assert.equal(inv.invOf(p).eq.chest[0].uid, weave.uid);
  // Unequip into the pack.
  assert.equal(inv.equip(p, weave.uid, null), null);
  assert.ok(inv.invOf(p).pack.some((x) => x?.uid === weave.uid));
});

test('equipping changes stats: refreshStats runs, stats message sent, max hp follows', () => {
  const { m, p, got, inv } = setup();
  const hp0 = p.maxHp;
  const before = got.filter((g) => g.t === 'stats').length;
  const armor = item(inv, 'armor.kestrel.chest');
  inv.give(p, armor);
  assert.equal(inv.equip(p, armor.uid, 'chest'), null);
  assert.ok(m.statsOf(p).speed > 1.02, `speed ${m.statsOf(p).speed}`);
  assert.equal(m.statsOf(p).maxHp, -4.5);
  assert.equal(p.maxHp, hp0 - 4.5);
  assert.ok(p.hp <= p.maxHp);
  assert.ok(got.filter((g) => g.t === 'stats').length > before);
  assert.equal(last(got, 'stats').s.maxHp, -4.5);
  // Unequip restores neutral stats.
  inv.equip(p, armor.uid, null);
  assert.equal(m.statsOf(p).speed, 1);
  assert.equal(p.maxHp, hp0);
  // Next spawn uses the gear.
  inv.equip(p, armor.uid, 'chest');
  m.kill(p, null, null, true);
  m.message(p.client, { t: 'deploy' }); // people deploy when they choose
  run(m, MATCH.respawnTime + 0.5);
  assert.ok(p.alive);
  assert.equal(p.maxHp, getRace('terran').hp - 4.5);
});

test('weapon mods count only for the weapon in hand (refreshed on weapon switch)', () => {
  const { m, p, inv } = setup();
  const drum = item(inv, 'mod.drum');
  inv.give(p, drum, { equip: true });
  p.arsenal.items.unshift('carbine');
  p.arsenal.ammo.carbine = 30;
  assert.equal(p.arsenal.cur, 'blade');
  assert.equal(m.statsOf(p).magazine, 1);
  m.message(p.client, { t: 'sel', w: 'carbine' });
  m.tick(0.05);
  assert.ok(m.statsOf(p).magazine > 1.6);
  m.message(p.client, { t: 'sel', w: 'pistol' });
  m.tick(0.05);
  assert.equal(m.statsOf(p).magazine, 1);
});

test('death drops a backpack crate with one found item only; brought items stay', () => {
  const { m, p, got, inv } = setup();
  const brought = item(inv, 'armor.weave.chest', 2, [], false);
  const foundEq = item(inv, 'implant.breacher', 1, [], true);
  const foundPack = item(inv, 'implant.optic', 1, [], true);
  const broughtPack = item(inv, 'implant.reflex', 1, [], false);
  inv.give(p, brought, { equip: true });
  inv.give(p, foundEq, { equip: true });
  inv.give(p, foundPack);
  inv.give(p, broughtPack);
  const { x, z } = p.pos;
  m.kill(p, null, 'pistol');
  const l = last(got, 'loot');
  assert.equal(l.kind, 'backpack');
  // Two candidates: the best is excluded, so exactly one item drops, and it is one of the found items.
  assert.equal(l.items.length, 1);
  assert.ok([foundEq.uid, foundPack.uid].includes(l.items[0].uid));
  assert.ok(Math.abs(l.x - x) < 0.01 && Math.abs(l.z - z) < 0.01);
  assert.ok(Math.abs(l.until - (m.time + INVENTORY.backpackTtl)) < 1e-6);
  assert.equal(last(got, 'invdrop').items.length, 1);
  const v = inv.invOf(p);
  assert.equal(v.eq.chest[0].uid, brought.uid);
  const left = [...v.eq.cortex, ...v.pack].filter((i) => i?.found);
  assert.equal(left.length, 1); // the other found item stays
  assert.ok(v.pack.some((i) => i?.uid === broughtPack.uid));
  // Attuned items never drop: after 300 s alive (tier 1 attunes at 120 s) the survivor and nothing else is left, so nothing drops.
  m.message(p.client, { t: 'deploy' });
  run(m, MATCH.respawnTime + 0.5);
  for (let i = 0; i < 301 * 20; i++) { p.hp = p.maxHp; m.tick(0.05); }
  assert.ok(last(got, 'inv').att.includes(left[0].uid));
  const n = inv.crates.size;
  m.kill(p, null, 'pistol');
  assert.equal(inv.crates.size, n);
  assert.ok(inv.invOf(p).eq.cortex.some((i) => i?.uid === left[0].uid) || inv.invOf(p).pack.some((i) => i?.uid === left[0].uid));
});

test('join gear: honoured only in sandbox and within budget, as brought items', () => {
  const gear = {
    eq: { chest: [makeItem('armor.aegis.chest', 3, ['max_hp', 'hardened'])], spine: [makeItem('implant.adrenal', 1, ['regen'])] },
    mods: { doctrine: makeItem('module.prefab', 2) },
  };
  // Not a sandbox match: ignored.
  let r = setup({ gear, spawn: false });
  assert.equal(r.inv.equipped(r.p).length, 0);
  // Sandbox within budget (soldier gear 1.8 + 2 = 3.8, modules 2).
  r = setup({ gear, spawn: false, settings: { sandbox: true, gearBudget: 8 } });
  assert.equal(r.inv.equipped(r.p).length, 2);
  assert.equal(r.inv.invOf(r.p).eq.spine[0].base, 'implant.adrenal');
  assert.equal(r.inv.modulesOf(r.p)[0].base, 'module.prefab');
  assert.ok(r.inv.equipped(r.p).every((i) => i.found === false && /^i\d+$/.test(i.uid)));
  assert.ok(last(r.got, 'inv').eq.chest[0]);
  run(r.m, MATCH.firstSpawnTime + 0.5);
  assert.ok(r.m.statsOf(r.p).dmgTaken < 0.94);
  // Over budget: ignored with an error.
  r = setup({ gear, spawn: false, settings: { sandbox: true, gearBudget: 3.5 } });
  assert.equal(r.inv.equipped(r.p).length, 0);
  assert.match(last(r.got, 'err').m, /budget/);
  // Unlimited.
  r = setup({ gear, spawn: false, settings: { sandbox: true, gearBudget: Infinity } });
  assert.equal(r.inv.equipped(r.p).length, 2);
  // Invalid items or wrong slots: ignored with an error.
  for (const bad of [
    { eq: { chest: [{ base: 'armor.weave.chest', tier: 9, traits: [] }] } },
    { eq: { optic: [makeItem('armor.weave.chest', 1)] } },
    { eq: { optic: [makeItem('implant.optic', 1), makeItem('implant.anchor', 1)] } },
    { mods: { logistics: makeItem('module.prefab', 1) } },
    { eq: 'lots' },
    { eq: { chest: [{ base: 'armor.weave.chest', tier: 1, traits: [{ id: 'max_hp', roll: 7 }] }] } },
    42,
  ]) {
    r = setup({ gear: bad, spawn: false, settings: { sandbox: true, gearBudget: Infinity } });
    assert.equal(r.inv.equipped(r.p).length + r.inv.modulesOf(r.p).length, 0, JSON.stringify(bad));
    assert.ok(last(r.got, 'err'), JSON.stringify(bad));
  }
});

test('messages with garbage fields do not throw', () => {
  const { m, p, inv } = setup();
  inv.give(p, item(inv, 'implant.optic'));
  inv.spawnCrate({ x: p.pos.x, z: p.pos.z, items: [item(inv, 'armor.weave.chest')] });
  const junk = [undefined, null, 0, -1, 1.5, NaN, 'x', '__proto__', 'constructor', {}, [], [1, 2], { uid: 'i1' }, true, Infinity];
  for (const a of junk) {
    for (const b of junk) {
      m.message(p.client, { t: 'pickup', id: a, uid: b });
      m.message(p.client, { t: 'drop', uid: a });
      m.message(p.client, { t: 'equip', uid: a, slot: b, i: a });
      m.message(p.client, { t: 'equip', uid: 'i1', slot: b, i: a });
    }
  }
  m.message(p.client, { t: 'equip' });
  m.message(p.client, { t: 'pickup' });
  m.message(p.client, { t: 'drop' });
  run(m, 1);
  const all = [...inv.invOf(p).pack, ...Object.values(inv.invOf(p).eq).flat(), ...Object.values(inv.invOf(p).mods)];
  assert.ok(all.every((x) => x === null || typeof x.uid === 'string'));
});

test('utilities: charges, extraCharges, useCharge empties the slot', () => {
  const { m, p, got, inv } = setup();
  const stim = item(inv, 'utility.stim');
  inv.give(p, stim, { equip: true });
  assert.equal(inv.utilityOf(p).uid, stim.uid);
  assert.equal(inv.chargesOf(p), 2);
  assert.equal(last(got, 'inv').charges[stim.uid], 2);
  inv.give(p, item(inv, 'armor.rig.chest'), { equip: true }); // +1 charge
  assert.equal(inv.chargesOf(p), 3);
  assert.equal(inv.useCharge(p), true);
  assert.equal(inv.chargesOf(p), 2);
  assert.equal(inv.useCharge(p), true);
  assert.equal(inv.useCharge(p), true);
  assert.equal(inv.utilityOf(p), null, 'used up');
  assert.equal(inv.useCharge(p), false);
  // extraCharges also adds a grenade on spawn.
  m.kill(p, null, null, true);
  m.message(p.client, { t: 'deploy' }); // people deploy when they choose
  p.loadout = { primary: null, mender: false, grenades: true };
  m.teams[0].tech.add('armory');
  p.credits = 999;
  run(m, MATCH.respawnTime + 0.5);
  assert.equal(p.arsenal.ammo.grenade, 3);
});

test('killHeal (Adrenal Gland) heals the killer over its duration', (t) => {
  const { m, p, inv } = setup();
  noAutoHeal(t); // these assert exact hp at the stronghold, so switch the services auto-heal off
  inv.give(p, item(inv, 'implant.adrenal'), { equip: true });
  const amount = itemEffects(inv.equipped(p)).killHeal;
  const foe = [...m.players.values()].find((q) => q.team === 1 && q.role === 'soldier');
  run(m, 3);
  foe.alive = true;
  p.hp = 30;
  p.lastHurt = m.time; // keep racial regen out (terrans have none anyway)
  m.kill(foe, p, 'pistol');
  run(m, EFFECTS.killHeal.params.duration + 0.5);
  assert.ok(Math.abs(p.hp - (30 + amount)) < 1, `hp ${p.hp}, expected ${30 + amount}`);
});

test('lastStand: below the threshold damage is reduced for its duration, then on cooldown', () => {
  const { m, p, inv } = setup();
  inv.give(p, item(inv, 'implant.laststand'), { equip: true });
  const red = itemEffects(inv.equipped(p)).lastStand;
  p.spawnedAt = -99;
  p.hp = 100;
  m.damagePlayer(p, 10, null, 'x');
  assert.equal(p.hp, 90, 'no reduction above the threshold');
  p.hp = 30;
  m.damagePlayer(p, 10, null, 'x');
  assert.ok(Math.abs(p.hp - (30 - 10 * (1 - red))) < 1e-9);
  run(m, EFFECTS.lastStand.params.duration + 0.5);
  const h = p.hp;
  m.damagePlayer(p, 2, null, 'x');
  assert.ok(Math.abs(h - p.hp - 2) < 1e-9, 'cooldown: no reduction');
});

test('pylonGuard reduces damage near an own complete pylon', () => {
  const { m, p, inv } = setup();
  const it = item(inv, 'armor.aegis.chest', 1, [{ id: 'pylon_guard', roll: 1 }]);
  inv.give(p, it, { equip: true });
  p.spawnedAt = -99;
  const base = m.statsOf(p).dmgTaken;
  const hit = () => { p.hp = 100; m.damagePlayer(p, 10, null, 'x'); return 100 - p.hp; };
  assert.ok(Math.abs(hit() - 10 * base) < 1e-9);
  const pylon = m.addStructure(0, 'pylon', p.pos.x + 5, p.pos.z, 0, 1);
  assert.ok(Math.abs(hit() - 10 * base * (1 - itemEffects([it]).pylonGuard)) < 1e-9);
  pylon.team = 1;
  assert.ok(Math.abs(hit() - 10 * base) < 1e-9, 'enemy pylon does nothing');
});

test('structDmgEnemyTerritory: more structure damage while in enemy territory', () => {
  const { m, p, inv } = setup();
  m.settings.bulwark = false; // exact stronghold damage: no Bulwark (P3.4)
  inv.give(p, item(inv, 'implant.breacher'), { equip: true });
  const bonus = itemEffects(inv.equipped(p)).structDmgEnemyTerritory;
  const sh = m.teams[1].stronghold;
  const hit = () => { const h = sh.hp; m.damageStructure(sh, 100, p); return h - sh.hp; };
  assert.ok(Math.abs(hit() - 100) < 1e-6, 'at home: no bonus');
  place(m, p, sh.x + STRUCTURES.stronghold.radius + 10, sh.z);
  assert.ok(Math.abs(hit() - 100 * (1 + bonus)) < 1e-6);
});

test('Lumen Mantle regenerates races without regeneration', (t) => {
  const { m, p, inv } = setup();
  noAutoHeal(t); // these assert exact hp at the stronghold, so switch the services auto-heal off
  inv.give(p, item(inv, 'armor.lumen.chest'), { equip: true });
  p.hp = 50;
  p.lastHurt = -99;
  run(m, 1);
  const want = (m.statsOf(p).regen - 1) * INVENTORY.flatRegen;
  assert.ok(want > 0);
  assert.ok(Math.abs(p.hp - 50 - want) < 0.2, `hp ${p.hp}`);
});
