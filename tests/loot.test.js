// Loot sources: kill drops, supply crates and budget bands, against a stub match.inventory
// that follows the P1.3 contract (newItem, spawnCrate, removeCrate, crates, equipped).

import test from 'node:test';
import assert from 'node:assert/strict';
import aim from '../shared/game/systems/aim.js';
import guard from '../shared/game/systems/guard.js';
import { Match } from '../shared/game/match.js';
import loot, { bandFor, supplySitePairs } from '../shared/game/systems/loot.js';
import { BANDS, MAX_KILL_CHANCE, SUPPLY_SITES, SUPPLY_NOTE } from '../shared/game/loot-data.js';
import { validateItem, makeItem, itemEffects } from '../shared/game/items.js';
import { SEA_LEVEL } from '../shared/constants.js';

/** A system that sets match.settings before the others are built (P1.5 adds the constructor option). */
const settingsSys = (settings) => (m) => { m.settings = settings; return { id: 'settings' }; };

/** Stub inventory per the P1.3 contract. equip(p, items) sets what equipped(p) returns. */
const stubInventory = () => (m) => {
  let nItem = 0, nCrate = 0;
  const crates = new Map();
  const gear = new Map();
  m.inventory = {
    crates,
    newItem({ base, tier, traits }, { found = true } = {}) { return { uid: `itm_${++nItem}`, base, tier, traits, found }; },
    spawnCrate({ x, z, items, kind = 'crate', ttl = null }) {
      const id = ++nCrate;
      crates.set(id, { id, kind, x, y: m.terrain.heightAt(x, z), z, items, until: ttl == null ? null : m.time + ttl });
      return id;
    },
    removeCrate(id) { crates.delete(id); },
    equipped: (p) => gear.get(p.id) || [],
    equip: (p, items) => gear.set(p.id, items),
  };
  return { id: 'inventory' };
};

function setup({ seed = 7, settings = {}, inventory = true } = {}) {
  const systems = [settingsSys(settings), ...(inventory ? [stubInventory()] : []), loot];
  const m = new Match({ seed, soldiers: 1, systems });
  const notes = [];
  const c = m.addClient((msg) => { if (msg.t === 'note') notes.push(msg.m); });
  c.player = { id: -1, team: 0 };
  return { m, sys: m.systems.find((s) => s.id === 'loot'), inv: m.inventory, notes };
}

const fake = (id, team, x = 10, z = 20) => ({ id, team, pos: { x, y: 0, z } });
const cratesOf = (inv, kind) => [...inv.crates.values()].filter((c) => c.kind === kind);

/** Advance the loot system to time t without running the rest of the match. */
function advance(m, sys, t, step = 1) {
  while (m.time < t) { m.time = Math.min(t, m.time + step); sys.tick(step); }
}

/** Kills `n` times with crates cleared after each, so caps never bite; returns the drop rate. */
function dropRate({ m, sys, inv }, n, killer = fake(1, 0)) {
  let drops = 0;
  for (let i = 0; i < n; i++) {
    sys.onKill(fake(100 + i, 1), killer, 'rifle', null);
    const k = cratesOf(inv, 'kill');
    drops += k.length;
    for (const c of k) inv.removeCrate(c.id);
  }
  return drops / n;
}

test('bandFor maps gear budgets to bands; missing budget is Skirmish', () => {
  assert.equal(bandFor(0).id, 'fresh');
  assert.equal(bandFor(4).id, 'skirmish');
  assert.equal(bandFor(8).id, 'skirmish');
  assert.equal(bandFor(24).id, 'veteran');
  assert.equal(bandFor(Infinity).id, 'unlimited');
  assert.equal(bandFor(undefined).id, 'skirmish');
  assert.equal(bandFor(NaN).id, 'skirmish');
  for (const b of BANDS) assert.equal(b.kill.tierWeights.length, 5);
});

test('loot is deterministic for a seed and differs between seeds', () => {
  const run = (seed) => {
    const s = setup({ seed });
    advance(s.m, s.sys, 100);
    for (let i = 0; i < 60; i++) s.sys.onKill(fake(100 + i, i % 2, i, -i), fake(1, 1 - (i % 2)), 'rifle', null);
    advance(s.m, s.sys, 700);
    return JSON.stringify([...s.inv.crates.values()]);
  };
  const a = run(7);
  assert.equal(a, run(7));
  assert.notEqual(a, run(11));
});

test('kill drops only on enemy kills, at roughly the band rate, with valid found items', () => {
  const s = setup({ settings: { gearBudget: 8 } });
  const v = fake(10, 1);
  s.sys.onKill(v, fake(11, 1), 'rifle', null);    // teamkill
  s.sys.onKill(v, v, 'grenade', null);             // suicide
  s.sys.onKill(v, null, null, { team: 0 });        // turret / strike, no soldier killer
  for (let i = 0; i < 200; i++) s.sys.onKill(fake(200 + i, 0), fake(201 + i, 0), 'rifle', null);
  assert.equal(s.inv.crates.size, 0);

  const rate = dropRate(s, 4000);
  assert.ok(Math.abs(rate - bandFor(8).kill.chance) < 0.03, `rate ${rate}`);

  s.sys.onKill(fake(1, 1, 33, 44), fake(2, 0), 'rifle', null);
  for (let i = 0; i < 50 && !cratesOf(s.inv, 'kill').length; i++) s.sys.onKill(fake(1, 1, 33, 44), fake(2, 0), 'rifle', null);
  const [c] = cratesOf(s.inv, 'kill');
  assert.ok(c, 'a kill crate dropped');
  assert.equal(c.x, 33);
  assert.equal(c.z, 44);
  assert.equal(c.items.length, bandFor(8).kill.items);
  for (const it of c.items) {
    assert.ok(validateItem(it), JSON.stringify(it));
    assert.equal(it.found, true);
    assert.ok(it.uid);
  }
});

test("the killer's lootChance raises the drop rate", () => {
  const base = dropRate(setup({ settings: { gearBudget: 8 } }), 3000);
  const s = setup({ settings: { gearBudget: 8 } });
  const killer = fake(1, 0);
  const chip = makeItem('implant.scavenger', 1, []);
  s.inv.equip(killer, [chip]);
  const bonus = itemEffects([chip]).lootChance;
  assert.ok(bonus > 0);
  const boosted = dropRate(s, 3000, killer);
  const expect = Math.min(MAX_KILL_CHANCE, bandFor(8).kill.chance + bonus);
  assert.ok(boosted > base + bonus / 2, `${base} → ${boosted}`);
  assert.ok(Math.abs(boosted - expect) < 0.035, `boosted ${boosted}, expected ${expect}`);
});

test('kill crates respect the live cap and expire after their ttl', () => {
  const s = setup({ settings: { gearBudget: 0 } });
  const cap = bandFor(0).kill.cap;
  for (let i = 0; i < 500; i++) s.sys.onKill(fake(100 + i, 1), fake(1, 0), 'rifle', null);
  assert.equal(cratesOf(s.inv, 'kill').length, cap);
  advance(s.m, s.sys, bandFor(0).kill.ttl + 1);
  assert.equal(cratesOf(s.inv, 'kill').length, 0);
  assert.equal(s.m.loot.liveKill.length, 0);
});

test('supply crates land on schedule as mirrored pairs at fair sites, with a note', () => {
  for (const seed of [7, 11, 99]) {
    const s = setup({ seed, settings: { gearBudget: 8 } });
    const sb = bandFor(8).supply;
    assert.equal(s.m.loot.nextSupplyAt, sb.firstAt);
    advance(s.m, s.sys, sb.firstAt - 1);
    assert.equal(cratesOf(s.inv, 'supply').length, 0);
    advance(s.m, s.sys, sb.firstAt);
    const crates = cratesOf(s.inv, 'supply');
    assert.equal(crates.length, 2);
    assert.deepEqual(s.notes, [SUPPLY_NOTE]);
    assert.equal(s.m.loot.nextSupplyAt, sb.firstAt + sb.interval);
    const [a, b] = crates;
    // Point symmetry through the map centre: equal distance from each base.
    assert.ok(Math.abs(a.x + b.x) < 1e-6 && Math.abs(a.z + b.z) < 1e-6, `${seed}: not mirrored`);
    const [b0, b1] = s.m.map.bases;
    const d = (p, q) => Math.hypot(p.x - q.x, p.z - q.z);
    assert.ok(Math.abs(d(a, b0) - d(b, b1)) < 1e-6);
    for (const c of crates) {
      assert.ok(c.items.length >= sb.items[0] && c.items.length <= sb.items[1]);
      assert.ok(c.items.every(validateItem));
      assert.ok(s.m.terrain.heightAt(c.x, c.z) > SEA_LEVEL, 'not in the sea');
      assert.ok(!s.m.colliders.pointBlocked(c.x, c.y + 0.3, c.z), 'not inside a structure');
      assert.ok(Math.hypot(c.x, c.z) < s.m.map.radius * 0.5, 'in the contested middle');
    }
    assert.equal(s.m.loot.supplySites.length, SUPPLY_SITES.length * 2);
  }
});

test('supply drops respect the live-crate cap and continue once crates are taken', () => {
  const s = setup({ settings: { gearBudget: 24 } });
  const sb = bandFor(24).supply;
  let peak = 0;
  for (let t = 0; t < sb.firstAt + sb.interval * 6; t += 5) {
    advance(s.m, s.sys, t + 5, 5);
    peak = Math.max(peak, cratesOf(s.inv, 'supply').length);
  }
  assert.ok(peak <= sb.cap);
  assert.equal(peak, sb.cap);
  // Taking the crates lets the next drop land.
  for (const c of cratesOf(s.inv, 'supply')) s.inv.removeCrate(c.id);
  advance(s.m, s.sys, s.m.loot.nextSupplyAt);
  assert.equal(cratesOf(s.inv, 'supply').length, 2);
});

test('budget bands change the tables: Fresh drops more, Unlimited drops better', () => {
  const tiers = (budget) => {
    const s = setup({ settings: { gearBudget: budget } });
    const items = [];
    for (let i = 0; i < 3000; i++) {
      s.sys.onKill(fake(100 + i, 1), fake(1, 0), 'rifle', null);
      for (const c of cratesOf(s.inv, 'kill')) { items.push(...c.items); s.inv.removeCrate(c.id); }
    }
    return { n: items.length, mean: items.reduce((a, it) => a + it.tier, 0) / items.length };
  };
  const fresh = tiers(0), unlimited = tiers(Infinity);
  assert.ok(fresh.n > unlimited.n, `fresh ${fresh.n} vs unlimited ${unlimited.n}`);
  assert.ok(unlimited.mean > fresh.mean + 0.4, `tier ${fresh.mean} vs ${unlimited.mean}`);
  assert.notEqual(setup({ settings: { gearBudget: 0 } }).m.loot.nextSupplyAt, setup({ settings: { gearBudget: Infinity } }).m.loot.nextSupplyAt);
  // Supply crates are better than kill drops within a band.
  for (const b of BANDS) {
    const mean = (w) => w.reduce((a, x, i) => a + x * (i + 1), 0) / w.reduce((a, x) => a + x, 0);
    assert.ok(mean(b.supply.tierWeights) > mean(b.kill.tierWeights), b.id);
  }
});

test('maxItems caps the loot a match produces', () => {
  const s = setup({ settings: { gearBudget: Infinity } });
  const max = bandFor(Infinity).maxItems;
  let total = 0;
  for (let i = 0; i < 5000; i++) {
    s.sys.onKill(fake(100 + i, 1), fake(1, 0), 'rifle', null);
    for (const c of cratesOf(s.inv, 'kill')) { total += c.items.length; s.inv.removeCrate(c.id); }
  }
  assert.equal(total, max);
  assert.equal(s.m.loot.dropped, max);
});

test('without an inventory system, loot does nothing and never throws', () => {
  const s = setup({ inventory: false });
  assert.equal(s.m.inventory, undefined);
  for (let i = 0; i < 100; i++) s.sys.onKill(fake(100 + i, 1), fake(1, 0), 'rifle', null);
  advance(s.m, s.sys, 1000);
  assert.equal(s.notes.length, 0);
  assert.equal(s.m.loot.dropped, 0);
});

test('supply sites are valid ground and mirrored for every seed tried', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { m } = setup({ seed });
    for (const [a, b] of supplySitePairs(m)) {
      for (const p of [a, b]) assert.ok(m.terrain.heightAt(p.x, p.z) > SEA_LEVEL, `seed ${seed}`);
      const da = Math.hypot(a.x - m.map.bases[0].x, a.z - m.map.bases[0].z);
      const db = Math.hypot(b.x - m.map.bases[1].x, b.z - m.map.bases[1].z);
      assert.ok(Math.abs(da - db) < 2 * 32 + 1e-6, `seed ${seed}: unfair pair`);
    }
  }
});

test('in a real match with the stub inventory, soldiers dying make kill crates', () => {
  const m = new Match({ seed: 7, soldiers: 3, systems: [settingsSys({ gearBudget: 0 }), stubInventory(), loot, aim, guard] });
  let kills = 0;
  m.systems.push({ id: 'count', onKill: () => kills++ });
  for (let i = 0; i < 20 * 400 && !m.over; i++) m.tick(0.05);
  assert.ok(kills > 0);
  assert.ok(m.loot.dropped > 0);
  assert.ok([...m.inventory.crates.values()].every((c) => c.items.every(validateItem)));
});
