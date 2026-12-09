// Field bonuses, Bulwark, dominance and bounties (P3.4, DESIGN §8.4-§8.6): the type bonuses with diminishing returns through their hooks,
// the majority perk card, Bulwark stages and the stronghold hp, dominance points and supply caches, the flip bounty, wire data.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES } from '../shared/game/data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import dominance from '../shared/game/systems/dominance.js';
import { BONUSES as B, BULWARK as BW, DOMINANCE as D, WINDOWS as W } from '../shared/game/fields-data.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };

/** Two human commanders (the AI stays out), no bots; a match with `count` fields. */
function setup({ seed = 7, count = 5, settings = {} } = {}) {
  const m = new Match({ seed, soldiers: 0, settings: { fields: count, ...settings } });
  const got = [];
  for (const team of [0, 1]) {
    const c = m.addClient((msg) => { if (team === 0) got.push(msg); });
    m.message(c, { t: 'join', name: `C${team}`, team, role: 'commander' });
  }
  run(m, 1);
  return { m, got };
}
const byType = (m, type) => m.fields.list().filter((f) => f.type === type);
const take = (m, team, ns) => { for (const n of ns) { m.fields.capture(n, team); run(m, 0.1); } };

test('the data: diminishing returns 100, 100, 80, 60, 50 %; the bonuses of DESIGN §8.4; the system is registered', () => {
  assert.deepEqual(B.returns, [1, 1, 0.8, 0.6, 0.5]);
  assert.equal(B.flux.perSecond, 1.2);
  assert.equal(B.forward.respawn, -2);
  assert.equal(B.salvage.lootChance, 0.15);
  assert.equal(B.hive.alienXp, 0.4);
  assert.equal(B.uplink.reveal, 50);
  assert.equal(B.uplink.powerCooldown, -0.15);
  assert.equal(BW.reduction, 0.3);
  assert.equal(D.every, 10);
  assert.equal(D.cacheEvery, 30);
  assert.equal(D.bounty.creditsMul, 0.5);
  assert.equal(D.bounty.alienXp, 200);
  assert.ok(SYSTEMS.includes(dominance));
});

test('weights follow the order fields were taken: the one held longest counts fully, later ones less', () => {
  const { m } = setup();
  const ns = m.fields.list().map((f) => f.n);
  assert.equal(ns.length, 5);
  take(m, 0, ns);
  run(m, 0.5);
  const w = m.dominance.fx(0);
  const sum = Object.values(w).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - B.returns.reduce((a, b) => a + b, 0)) < 1e-9, `weights ${JSON.stringify(w)} sum to 4.4`);
  assert.deepEqual(m.dominance.held(0), ns);
  assert.deepEqual(m.dominance.fx(1), {});
});

test('Flux: +1.2 flux per second per field at its weight', () => {
  const { m } = setup();
  const f = byType(m, 'flux')[0];
  if (!f) return;
  const before = m.teams[0].flux;
  const other = m.teams[1].flux;
  take(m, 0, [f.n]);
  run(m, 10);
  const gained = m.dominance.stats.flux[0];
  assert.ok(Math.abs(gained - B.flux.perSecond * 10) < 0.6, `gained ${gained}`);
  assert.ok(m.teams[0].flux > before + gained * 0.9);
  assert.equal(m.dominance.stats.flux[1], 0);
  assert.ok(m.teams[1].flux < other + 60, 'the other team only has its own income');
});

test('Forward: respawn 2 s shorter, never below 1 s; Hive: alien XP x1.4; Salvage: kill-drop chance x1.15; Uplink: cooldowns -15% and sight', () => {
  const { m } = setup();
  const base = (t) => ({ team: t });
  const f = Object.fromEntries(['forward', 'hive', 'salvage', 'uplink'].map((t) => [t, byType(m, t)[0]]));
  for (const type of ['forward', 'hive', 'salvage', 'uplink']) {
    if (!f[type]) continue;
    const before = {
      respawn: m.reduce('respawnDelay', MATCH.respawnTime, base(0)),
      xp: m.reduce('alienXp', 100, {}, 0),
      loot: m.reduce('lootChance', 0.1, base(0), base(1)),
      cd: m.reduce('powerCast', { kind: 'strike', cooldown: 100 }, 0).cooldown,
      vis: m.reduce('visionSources', [], 0).length,
    };
    take(m, 0, [f[type].n]);
    run(m, 0.5);
    const after = {
      respawn: m.reduce('respawnDelay', MATCH.respawnTime, base(0)),
      xp: m.reduce('alienXp', 100, {}, 0),
      loot: m.reduce('lootChance', 0.1, base(0), base(1)),
      cd: m.reduce('powerCast', { kind: 'strike', cooldown: 100 }, 0).cooldown,
      vis: m.reduce('visionSources', [], 0).length,
    };
    const w = m.dominance.fx(0)[type];
    assert.ok(w > 0, type);
    if (type === 'forward') assert.ok(Math.abs(after.respawn - (before.respawn - 2 * w)) < 1e-9, 'respawn');
    else assert.equal(after.respawn, before.respawn);
    if (type === 'hive') assert.ok(Math.abs(after.xp - 100 * (1 + 0.4 * w)) < 1e-9, 'xp');
    else assert.ok(after.xp <= 100 * (1 + 0.4 * (m.dominance.fx(0).hive ?? 0)) + 1e-9);
    if (type === 'salvage') assert.ok(Math.abs(after.loot - 0.1 * (1 + 0.15 * w)) < 1e-9, 'loot');
    if (type === 'uplink') {
      assert.ok(Math.abs(after.cd - 100 * (1 + B.uplink.powerCooldown * w)) < 1e-9, 'cooldown');
      assert.ok(after.vis > before.vis, 'sees around held fields');
    }
  }
  // The other team has none of it.
  assert.equal(m.reduce('respawnDelay', MATCH.respawnTime, base(1)), MATCH.respawnTime);
  assert.equal(m.reduce('alienXp', 100, {}, 1), 100);
  assert.equal(m.reduce('visionSources', [], 1).length, 0);
});

test('Uplink sight: an enemy soldier within 50 m of a held Uplink field is seen by the holder', () => {
  const { m } = setup({ settings: { vision: true } });
  const f = byType(m, 'uplink')[0];
  if (!f || !m.vision?.on) return;
  const enemy = { id: 99, team: 1, alive: true, role: 'soldier', pos: { x: f.x + 30, y: 0, z: f.z } };
  assert.equal(m.vision.visibleTo(0, enemy.pos.x, enemy.pos.z), false, 'unseen before');
  take(m, 0, [f.n]);
  run(m, 0.5);
  assert.equal(m.vision.visibleTo(0, enemy.pos.x, enemy.pos.z), true, 'seen after the capture');
  assert.equal(m.vision.visibleTo(1, enemy.pos.x, enemy.pos.z + 200), false);
});

test('a majority (3 of 5, 2 of 3) gives the commander one more perk card', () => {
  const { m } = setup();
  const ns = m.fields.list().map((f) => f.n);
  assert.equal(m.dominance.extraCard(0), 0);
  take(m, 0, ns.slice(0, 2));
  assert.equal(m.dominance.majority(0), false);
  take(m, 0, ns.slice(2, 3));
  assert.equal(m.dominance.majority(0), true);
  assert.equal(m.dominance.extraCard(0), 1);
  m.perks.grant(0, 'hunter.xp'); // any card; the offer size is read when a level-up comes
  const before = m.perks.level(1);
  m.perks.addXp(0, 1e6);
  const offer = m.perks.offer(0);
  assert.ok(offer, 'an offer is open');
  assert.equal(offer.length, 4, 'three cards plus one');
  assert.equal(m.perks.level(1), before);
  const { m: m3 } = setup({ count: 3 });
  take(m3, 0, [0, 1]);
  assert.equal(m3.dominance.majority(0), true);
});

test('Bulwark: strongholds take 30% less damage and have their hp scaled; a majority halves it, every field strips it', () => {
  const { m } = setup();
  const s0 = m.teams[0].stronghold, s1 = m.teams[1].stronghold;
  assert.equal(s0.maxHp, Math.round(STRUCTURES.stronghold.hp * BW.hpMul));
  assert.equal(s0.hp, s0.maxHp);
  const dmg = (s, n) => m.reduce('modifyStructureDamage', n, s, null);
  assert.ok(Math.abs(dmg(s1, 1000) - 700) < 1e-6, 'default Bulwark');
  assert.equal(dmg({ type: 'sentry', team: 1 }, 1000), 1000, 'only strongholds');
  const ns = m.fields.list().map((f) => f.n);
  take(m, 0, ns.slice(0, 2));
  run(m, 0.5);
  assert.ok(Math.abs(dmg(s1, 1000) - 700) < 1e-6, 'two of five: not a majority');
  take(m, 0, ns.slice(2, 3));
  run(m, 0.5);
  assert.ok(Math.abs(dmg(s1, 1000) - 850) < 1e-6, 'a majority halves the reduction');
  assert.ok(Math.abs(dmg(s0, 1000) - 700) < 1e-6, 'your own Bulwark stays');
  take(m, 0, ns.slice(3));
  run(m, 0.5);
  assert.equal(dmg(s1, 1000), 1000, 'every field strips it');
  assert.ok(Math.abs(dmg(s0, 1000) - 700) < 1e-6);
  assert.ok(m.dominance.stats.bulwarkBlocked[0] > 0);
  assert.ok(m.dominance.stats.strippedSeconds[1] > 0);
  // Losing a field brings it back.
  m.fields.capture(ns[0], 1);
  run(m, 0.5);
  assert.ok(dmg(s1, 1000) < 1000);
  assert.ok(m.dominance.bulwark(1) > 0);
  // A real hit on the stronghold goes through the hook.
  const before = s1.hp;
  m.damageStructure(s1, 1000, null);
  assert.ok(before - s1.hp > 700 && before - s1.hp < 1000);
});

test('Bulwark and the hp rebalance do not exist when the match has no fields', () => {
  const { m } = setup({ count: false });
  assert.equal(m.teams[0].stronghold.maxHp, STRUCTURES.stronghold.hp);
  assert.equal(m.reduce('modifyStructureDamage', 1000, m.teams[1].stronghold, null), 1000);
  assert.deepEqual(m.dominance.stats.flux, [0, 0]);
});

test('dominance: one point per held field every 10 s; a supply cache every 30 points on a held field (a crate anyone can take)', () => {
  const { m, got } = setup();
  const ns = m.fields.list().map((f) => f.n);
  take(m, 0, ns.slice(0, 2));
  run(m, 60);
  assert.ok(Math.abs(m.dominance.dominance(0) - 12) < 0.6, `dominance ${m.dominance.dominance(0)}`);
  assert.equal(m.dominance.dominance(1), 0);
  assert.ok(m.dominance.ahead(0));
  assert.equal(m.dominance.stats.caches[0], 0);
  const crates = () => [...m.inventory.crates.values()].filter((c) => c.kind === 'supply');
  const base = crates().length;
  run(m, 160);
  assert.equal(m.dominance.stats.caches[0], 1, 'a cache at 30 points');
  const mine = crates().filter((c) => ns.slice(0, 2).some((n) => Math.hypot(c.x - m.fields.get(n).x, c.z - m.fields.get(n).z) <= 10));
  assert.ok(crates().length > base);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].items.length, D.cache.items);
  assert.ok(mine[0].items.every((it) => it.tier >= 1 && it.tier <= 3), 'Tier 1-3');
  assert.ok(got.some((g) => g.t === 'alert' && /supply cache/.test(g.m)));
});

test('a Salvage capture drops a Tier 2-3 cache on the field', () => {
  const { m } = setup();
  const f = byType(m, 'salvage')[0];
  if (!f) return;
  const n = [...m.inventory.crates.values()].length;
  take(m, 0, [f.n]);
  const fresh = [...m.inventory.crates.values()].filter((c) => Math.hypot(c.x - f.x, c.z - f.z) <= 10);
  assert.equal(fresh.length, 1);
  assert.ok(fresh[0].items.every((it) => it.tier >= 2 && it.tier <= 3), 'Tier 2-3');
  assert.equal(m.dominance.stats.salvageCaches[0], 1);
  assert.ok([...m.inventory.crates.values()].length > n);
});

test('bounty: flipping a field held by the team ahead pays its capturers +50% capture credits and the team +200 alien XP', () => {
  const { m, got } = setup();
  const ns = m.fields.list().map((f) => f.n);
  take(m, 0, ns.slice(0, 2));
  run(m, 30);
  assert.ok(m.dominance.ahead(0));
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', deploy: true, name: 'S1', team: 1, role: 'soldier', loadout: { primary: 'pistol', mender: false, grenades: false } });
  run(m, MATCH.firstSpawnTime + 1);
  const q = c.player;
  q.credits = 0;
  const total = () => { let x = m.perks.xp(1); for (let l = 1; l < m.perks.level(1); l++) x += m.perks.next(1) ? 0 : 0; return [m.perks.level(1), x]; };
  const [lv0, xp0] = total();
  m.fields.capture(ns[0], 1, [q]);
  assert.equal(q.credits, W.captureCredits + Math.round(W.captureCredits * D.bounty.creditsMul), 'captured a field of the team ahead');
  const [lv1, xp1] = total();
  assert.ok(lv1 > lv0 || xp1 >= xp0 + D.bounty.alienXp, `alien XP went up (${lv0}/${xp0} -> ${lv1}/${xp1})`);
  assert.equal(m.dominance.stats.bounties, 1);
  // The team behind in dominance holds nothing worth a bounty: taking a neutral or a trailing team's field pays the plain credits.
  q.credits = 0;
  m.fields.capture(ns[4], 1, [q]);
  assert.equal(q.credits, W.captureCredits);
  q.credits = 0;
  m.fields.capture(ns[0], 0, [q]);
  assert.equal(q.credits, 0, 'only members of the new owner are paid');
  assert.equal(m.dominance.stats.bounties, 1);
  assert.ok(got.some((g) => g.t === 'dom'));
});

test('wire: welcome.sys.fields.dom and dom messages on a flip and on every whole dominance point', () => {
  const { m, got } = setup();
  const ns = m.fields.list().map((f) => f.n);
  got.length = 0;
  take(m, 0, ns.slice(0, 1));
  const d1 = got.filter((g) => g.t === 'dom');
  assert.ok(d1.length >= 1);
  const last = d1.at(-1);
  assert.deepEqual(Object.keys(last).sort(), ['bw', 'cd', 'd', 'fx', 'mj', 't']);
  assert.equal(last.bw[1], BW.reduction);
  got.length = 0;
  run(m, 25);
  const ticks = got.filter((g) => g.t === 'dom');
  assert.ok(ticks.length >= 2 && ticks.length <= 4, `a message per dominance point (${ticks.length})`);
  const w = m.systems.find((s) => s.id === 'fields').welcome().dom;
  assert.deepEqual(w.mj, [0, 0]);
  assert.equal(w.d[0], Math.floor(m.dominance.dominance(0)));
});
