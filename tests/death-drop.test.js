// The death drop rule (DESIGN §4, D.1): one found item from the inner quartile range, never an attuned one.

import test from 'node:test';
import assert from 'node:assert/strict';
import { pickDeathDrop, rankCandidates, dropPool, attuneTime, isAttuned } from '../shared/game/systems/death-drop.js';
import { DEATH_DROP } from '../shared/game/death-drop-data.js';
import { mulberry32 } from '../shared/terrain.js';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { makeItem, gearRating } from '../shared/game/items.js';

// tier n implants without traits: rating rises with the tier
const mk = (uid, tier, extra = {}) => ({ item: { ...makeItem('implant.optic', tier), uid: `i${uid}`, found: true }, carried: 0, pickedAt: uid, ...extra });
const ratings = (cs) => cs.map((c) => gearRating(c.item));
const all = (n) => Array.from({ length: n }, (_, k) => mk(k + 1, 1 + (k % 5)));
const rng0 = () => 0, rng1 = () => 0.999999;

test('DEATH_DROP numbers', () => {
  assert.deepEqual(DEATH_DROP.band, [0.25, 0.75]);
  assert.equal(DEATH_DROP.count, 1);
  assert.deepEqual(DEATH_DROP.attuneSeconds, [120, 240, 360, 480, 600]);
});

test('no candidates: nothing drops; one candidate always drops', () => {
  assert.deepEqual(pickDeathDrop([], rng0), []);
  const one = [mk(1, 3)];
  assert.equal(pickDeathDrop(one, rng0)[0], one[0]);
  assert.equal(pickDeathDrop(one, rng1)[0], one[0]);
});

test('2 or 3 candidates: the highest rated is excluded', () => {
  const two = [mk(1, 2), mk(2, 4)];
  for (const r of [rng0, rng1]) assert.equal(pickDeathDrop(two, r)[0].item.uid, 'i1');
  const three = [mk(1, 4), mk(2, 1), mk(3, 3)];
  const seen = new Set();
  for (const r of [rng0, rng1]) seen.add(pickDeathDrop(three, r)[0].item.uid);
  assert.deepEqual([...seen].sort(), ['i2', 'i3']); // never the tier-4 item i1
});

test('4 and more: the pool is the middle half by rank', () => {
  const sizes = { 4: [1, 2], 5: [1, 3], 6: [2, 3], 7: [2, 4], 8: [2, 5] };
  for (const [n, [lo, hi]] of Object.entries(sizes)) {
    const cs = Array.from({ length: Number(n) }, (_, k) => mk(k + 1, 1, { pickedAt: k })); // equal rating: rank by age
    const ranked = rankCandidates(cs);
    const pool = dropPool(ranked);
    assert.deepEqual(pool.map((c) => ranked.indexOf(c)), Array.from({ length: hi - lo + 1 }, (_, k) => lo + k), `n=${n}`);
  }
  // 8 candidates with distinct ratings: neither the 2 worst nor the 2 best ever drop.
  const cs = [1, 1, 2, 2, 3, 4, 5, 5].map((t, k) => mk(k + 1, t, { pickedAt: k }));
  const worst = new Set([cs[0], cs[1]].map((c) => c.item.uid)), best = new Set([cs[6], cs[7]].map((c) => c.item.uid));
  const rng = mulberry32(5);
  const got = new Set();
  for (let i = 0; i < 300; i++) got.add(pickDeathDrop(cs, rng)[0].item.uid);
  for (const u of got) assert.ok(!worst.has(u) && !best.has(u));
  assert.equal(got.size, 4); // every middle item is reachable
});

test('ties in rating break by pickup time, older first (lower rank)', () => {
  const a = mk(1, 2, { pickedAt: 50 }), b = mk(2, 2, { pickedAt: 10 });
  assert.deepEqual(rankCandidates([a, b]).map((c) => c.item.uid), ['i2', 'i1']);
  assert.equal(pickDeathDrop([a, b], rng1)[0].item.uid, 'i2'); // the newer ranks higher and is excluded
});

test('attunement boundary per tier: exactly the tier time is attuned', () => {
  DEATH_DROP.attuneSeconds.forEach((sec, k) => {
    const tier = k + 1;
    assert.equal(attuneTime({ tier }), sec);
    const just = mk(1, tier, { carried: sec - 0.01 }), exact = mk(2, tier, { carried: sec }), over = mk(3, tier, { carried: sec + 5 });
    assert.deepEqual(rankCandidates([just, exact, over]).map((c) => c.item.uid), ['i1'], `tier ${tier}`);
    assert.deepEqual(pickDeathDrop([exact, over], rng0), []);
  });
  assert.ok(!isAttuned({ tier: 1 }, 119.9) && isAttuned({ tier: 1 }, 120) && !isAttuned({ tier: 5 }, 599) && isAttuned({ tier: 5 }, 600));
});

test('mixed pools: a long-carried tier 1 is attuned while a tier 5 carried as long is not', () => {
  const t1 = mk(1, 1, { carried: 130 }), t5 = mk(2, 5, { carried: 130 }), t3 = mk(3, 3, { carried: 130 });
  // t1 attuned (130 >= 120); t5 and t3 remain: 2 candidates, the best (t5) is excluded.
  assert.deepEqual(rankCandidates([t1, t5, t3]).map((c) => c.item.uid), ['i3', 'i2']);
  assert.equal(pickDeathDrop([t1, t5, t3], rng1)[0].item.uid, 'i3');
});

test('a pool of only an unattuned top-tier item drops it; unattuned top tier among attuned basics', () => {
  const basics = [1, 2, 3].map((k) => mk(k, 1, { carried: 500 }));
  const relic = mk(9, 5, { carried: 599 });
  assert.equal(pickDeathDrop([...basics, relic], rng0)[0], relic);
  assert.deepEqual(pickDeathDrop([...basics, { ...relic, carried: 600 }], rng0), []);
});

test('count above 1 draws distinct items from the pool', () => {
  const D = { ...DEATH_DROP, count: 2 };
  const out = pickDeathDrop(all(8), mulberry32(2), D);
  assert.equal(out.length, 2);
  assert.notEqual(out[0], out[1]);
  assert.equal(pickDeathDrop([mk(1, 1)], rng0, D).length, 1);
});

test('deterministic with a seeded stream', () => {
  const run = (seed) => { const r = mulberry32(seed); return Array.from({ length: 20 }, () => pickDeathDrop(all(8), r)[0].item.uid); };
  assert.deepEqual(run(7), run(7));
  assert.notDeepEqual(run(7), run(8));
});

// ---- in a match

function setup(seed = 3) {
  const m = new Match({ seed, soldiers: 1 });
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'T', race: 'terran', team: 0, role: 'soldier' });
  const p = c.player;
  for (let i = 0; i < (MATCH.firstSpawnTime + 0.5) * 20; i++) m.tick(0.05);
  return { m, p, got, inv: m.inventory };
}
const item = (inv, base, tier, found) => inv.newItem({ base, tier, traits: [] }, { found });

test('a death drops one unattuned found item, equipped or in the pack; brought gear never drops', () => {
  const { m, p, got, inv } = setup();
  const brought = item(inv, 'armor.weave.chest', 2, false);
  inv.give(p, brought, { equip: true });
  const foundEq = [1, 2, 3].map((t) => item(inv, 'implant.optic', t, true));
  for (const it of foundEq) inv.give(p, it, { equip: true });
  const v = inv.invOf(p);
  assert.ok(v.eq.optic.some((i) => i?.found), 'found implants are equipped');
  m.kill(p, null, 'pistol');
  const crate = got.filter((g) => g.t === 'loot' && g.kind === 'backpack').at(-1);
  assert.equal(crate.items.length, 1);
  assert.equal(inv.invOf(p).eq.chest[0].uid, brought.uid);
  assert.notEqual(crate.items[0].uid, brought.uid);
});

test('carry time resets when an item leaves and comes back, and survives a pack/equip swap', () => {
  const { m, p, got, inv } = setup();
  const a = item(inv, 'implant.optic', 1, true), b = item(inv, 'implant.reflex', 1, true);
  inv.give(p, a); inv.give(p, b);
  for (let i = 0; i < 130 * 20; i++) m.tick(0.05);
  inv.equip(p, a.uid, 'implant', 0); // moving within the carrier keeps the timer
  for (let i = 0; i < 10 * 20; i++) m.tick(0.05);
  assert.ok(got.filter((g) => g.t === 'inv').at(-1).att.includes(a.uid), 'a (tier 1) attuned');
  assert.equal(inv.drop(p, b.uid), null);
  const crate = [...inv.crates.values()].at(-1);
  m.tick(0.05);
  assert.equal(inv.pickup(p, crate.id, b.uid), null);
  assert.ok(!got.filter((g) => g.t === 'inv').at(-1).att.includes(b.uid), 'a re-picked item starts again');
});

test('the same seed gives the same drops', () => {
  const dropOf = () => {
    const { m, p, got, inv } = setup(11);
    for (let t = 1; t <= 6; t++) inv.give(p, item(inv, 'implant.optic', 1 + (t % 4), true));
    m.kill(p, null, 'pistol');
    return got.filter((g) => g.t === 'loot' && g.kind === 'backpack').at(-1).items[0].uid;
  };
  assert.equal(dropOf(), dropOf());
});
