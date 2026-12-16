// Gear swap zones by tier (DESIGN §4, D.1 part 2): tier 1-2 anywhere, tier 3-5 only at the own stronghold or an outpost.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { makeItem } from '../shared/game/items.js';
import { INVENTORY } from '../shared/game/inventory-data.js';
import { SERVICES } from '../shared/game/services-data.js';

function setup() {
  const m = new Match({ seed: 9, soldiers: 1 });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', deploy: true, name: 'T', race: 'terran', team: 0, role: 'soldier' });
  for (let i = 0; i < (MATCH.firstSpawnTime + 0.5) * 20; i++) m.tick(0.05);
  return { m, p: c.player, inv: m.inventory };
}
const away = (m, p) => { const s = m.teams[p.team].stronghold; p.pos.x = s.x + 150; p.pos.z = s.z; p.pos.y = m.terrain.heightAt(p.pos.x, p.pos.z); };
const item = (inv, base, tier) => inv.newItem(makeItem(base, tier, []), { found: true });
const slotOf = (inv, p, it) => ['cortex', 'optic', 'spine'].find((s) => inv.invOf(p).eq[s][0]?.uid === it.uid) ?? null;

test('tier 1-2 gear changes anywhere; tier 3+ is refused away from base', () => {
  const was = SERVICES.heal.perSecond; SERVICES.heal.perSecond = 0;
  try {
    const { m, p, inv } = setup();
    const t1 = item(inv, 'implant.optic', 1), t2 = item(inv, 'implant.reflex', 2), t3 = item(inv, 'implant.breacher', 3), t3b = item(inv, 'implant.adrenal', 3);
    for (const it of [t1, t2, t3, t3b]) inv.give(p, it);
    away(m, p);
    assert.equal(inv.canEquipNow(p), false);
    assert.equal(INVENTORY.freeSwapMaxTier, 2);
    // tier 1 equip and unequip far from base: ok
    assert.equal(inv.equip(p, t1.uid, 'optic', 0), null);
    assert.equal(slotOf(inv, p, t1), 'optic');
    assert.equal(inv.equip(p, t2.uid, 'spine', 0), null);
    assert.equal(inv.equip(p, t1.uid, null), null);
    // tier 3 equip refused
    assert.match(inv.equip(p, t3.uid, 'cortex', 0), /stronghold or an outpost/);
    assert.equal(slotOf(inv, p, t3), null);
    // mixed swap (tier 3 pack item over the equipped tier 2): refused; nothing moved
    assert.ok(inv.equip(p, t3b.uid, 'spine', 0));
    assert.equal(slotOf(inv, p, t2), 'spine');
    // pack-to-pack needs no zone, and neither does equipping tier 2 over tier 1
    const t1s = item(inv, 'implant.laststand', 1);
    inv.give(p, t1s);
    assert.equal(inv.equip(p, t1s.uid, 'spine', 0), null);
    assert.equal(inv.equip(p, t2.uid, 'spine', 0), null);
    // an equipped tier 3 item cannot be unequipped or dropped away from base
    // (put it on at the stronghold first)
    p.pos.x = m.teams[0].stronghold.x; p.pos.z = m.teams[0].stronghold.z + 6;
    assert.equal(inv.canEquipNow(p), true);
    assert.equal(inv.equip(p, t3.uid, 'cortex', 0), null);
    assert.equal(inv.equip(p, t3b.uid, 'spine', 0), null); // mixed swap at the stronghold is fine
    away(m, p);
    assert.ok(inv.equip(p, t3.uid, null));
    assert.ok(inv.drop(p, t3.uid));
  } finally { SERVICES.heal.perSecond = was; }
});

test('an own outpost (a structure on a field pad) counts as base; an enemy one does not', () => {
  const { m, p, inv } = setup();
  const t4 = item(inv, 'implant.breacher', 4);
  inv.give(p, t4);
  away(m, p);
  assert.ok(inv.equip(p, t4.uid, 'cortex', 0));
  const s = { x: p.pos.x + 5, z: p.pos.z, type: 'sentry', progress: 1, team: 0 };
  m.fieldOutposts = { onPads: (team) => (team === 1 ? [] : [{ s }]) };
  assert.equal(inv.canEquipNow(p), true);
  assert.equal(inv.equip(p, t4.uid, 'cortex', 0), null);
  s.progress = 0.5; // unfinished: not a base
  assert.equal(inv.canEquipNow(p), false);
  m.fieldOutposts = { onPads: (team) => (team === 0 ? [] : [{ s }]) }; // only the enemy has one
  s.progress = 1;
  assert.equal(inv.canEquipNow(p), false);
});

test('dead soldiers can change any gear', () => {
  const { m, p, inv } = setup();
  const t5 = inv.newItem(makeItem('implant.breacher', 5, []), { found: false }); // brought gear stays through a death
  inv.give(p, t5);
  away(m, p);
  m.kill(p, null, 'pistol');
  assert.equal(inv.canEquipNow(p), true);
  assert.equal(inv.equip(p, t5.uid, 'cortex', 0), null);
});

test('a bot with tier 1-2 gear in the pack equips it in the field; tier 3+ waits for base', () => {
  const m = new Match({ seed: 9, soldiers: 4 });
  for (let i = 0; i < 60 * 20; i++) m.tick(0.05);
  const bot = [...m.players.values()].find((q) => q.bot && q.alive && q.team === 0);
  assert.ok(bot);
  const inv = m.inventory;
  for (const slot of ['optic', 'cortex']) inv.invOf(bot).eq[slot] = inv.invOf(bot).eq[slot].map(() => null);
  const lo = item(inv, 'implant.optic', 2), hi = item(inv, 'implant.breacher', 5);
  inv.give(bot, lo); inv.give(bot, hi);
  away(m, bot);
  bot.bot.sortGear();
  const worn = [...inv.invOf(bot).eq.optic, ...inv.invOf(bot).eq.cortex];
  assert.ok(worn.some((x) => x?.uid === lo.uid), 'tier 2 equipped in the field');
  assert.ok(!worn.some((x) => x?.uid === hi.uid), 'tier 5 waits for base');
});
